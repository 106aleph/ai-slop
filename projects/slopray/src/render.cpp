#include "render.hpp"
#include <atomic>
#include <thread>

namespace {
constexpr double NEAR = 1e-6;

Vec reflect(Vec d, Vec n) { return d - n * (2 * dot(d, n)); }

/// 格子の点ごとに決まった、でたらめな数。間はなめらかにつなぐ
double cloud(Vec p) {
    const auto corner = [&](double x, double y, double z) {
        const auto key = static_cast<std::uint64_t>(static_cast<std::int64_t>(x) * 73856093 ^ static_cast<std::int64_t>(y) * 19349663 ^ static_cast<std::int64_t>(z) * 83492791);
        return Dice(key).roll();
    };
    const Vec l{std::floor(p.x), std::floor(p.y), std::floor(p.z)}, f = p - l;
    const auto ease = [](double t) { return t * t * (3 - 2 * t); };
    double sum = 0;
    for (int i = 0; i < 8; i++) {
        const int x = i & 1, y = i >> 1 & 1, z = i >> 2;
        sum += corner(l.x + x, l.y + y, l.z + z) * (x ? ease(f.x) : 1 - ease(f.x)) * (y ? ease(f.y) : 1 - ease(f.y)) * (z ? ease(f.z) : 1 - ease(f.z));
    }
    return sum;
}

Vec paint(const Material& m, Vec at) {
    if (m.checker) return static_cast<long>(std::floor(at.x + 1e-4) + std::floor(at.y + 1e-4) + std::floor(at.z + 1e-4)) & 1 ? m.other : m.color;
    if (!m.marble) return m.color;
    double wave = 0;
    for (double size = 1; size <= 16; size *= 2) wave += std::abs(cloud(at * (2 * size)) - 0.5) / size;
    const double vein = std::pow(std::abs(std::sin(3 * (at.x + at.y * 0.6 + at.z * 0.4) + 7 * wave)), 0.4);
    return m.color * vein + m.other * (1 - vein);
}

/// 太陽から直接届く明るさ
Vec sunlight(const Scene& scene, Vec at, Vec normal) {
    const double facing = dot(scene.sun, normal);
    Hit block;
    if (brightest(scene.sunshine) <= 0 || facing <= 0 || scene.tree.meet({at, scene.sun}, NEAR, block)) return {};
    return scene.sunshine * facing;
}

/// ランプの上の点を 1 つ選んで、そこから直接届く明るさ。
Vec direct(const Scene& scene, Vec at, Vec normal, Dice& dice) {
    if (scene.lamps.empty()) return {};
    const auto pick = std::min(static_cast<std::size_t>(dice.roll() * static_cast<double>(scene.lamps.size())), scene.lamps.size() - 1);
    const Shape& lamp = scene.tree.shapes()[scene.lamps[pick]];
    double u = dice.roll(), v = dice.roll();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const Vec side = cross(lamp.p[1] - lamp.p[0], lamp.p[2] - lamp.p[0]);
    const Vec to = lamp.p[0] + (lamp.p[1] - lamp.p[0]) * u + (lamp.p[2] - lamp.p[0]) * v - at;
    const double far = length(to), area = length(side) / 2;
    if (far < NEAR) return {};
    const Vec way = to / far;
    const double here = dot(way, normal), there = std::abs(dot(way, side / (2 * area)));
    if (here <= 0 || there < 1e-9) return {};
    Hit block;
    block.t = far * (1 - 1e-6);
    if (scene.tree.meet({at, way}, NEAR, block)) return {};
    return scene.materials[lamp.material].color * (here * there * area * static_cast<double>(scene.lamps.size()) / (far * far * PI));
}
} // namespace

Vec trace(const Scene& scene, Ray ray, int depth, Dice& dice, Sight* seen) {
    Vec light, left{1, 1, 1};
    bool first = seen != nullptr;
    // ランプを直接ねらって足したあとは、たまたま当たった分を足さない（2 回数えない）
    bool counted = false;
    for (int bounce = 0; bounce < depth; bounce++) {
        Hit hit;
        if (!scene.tree.meet(ray, NEAR, hit)) {
            const double up = 0.5 * (ray.to.y + 1);
            return light + left * (scene.ground * (1 - up) + scene.sky * up);
        }
        const Material& m = scene.materials[hit.material];
        const Vec at = ray.at(hit.t);
        const bool inside = dot(ray.to, hit.normal) > 0;
        const Vec normal = inside ? -hit.normal : hit.normal;
        if (first) seen->far += hit.t;
        if (m.kind == Material::Light) return counted ? light : light + left * m.color;

        counted = false;
        Vec color = m.color, way;
        if (m.kind == Material::Matte) {
            color = paint(m, at);
            if (first) { seen->normal = normal; seen->color = left * color; first = false; }
            light = light + left * color * (direct(scene, at, normal, dice) + sunlight(scene, at, normal));
            counted = !scene.lamps.empty();
            way = scatter(normal, dice);
            // 光る球は、ねらい撃ちの対象ではないので、当たったら数える
            if (counted) {
                Hit next;
                if (scene.tree.meet({at, way}, NEAR, next) && scene.materials[next.material].kind == Material::Light) {
                    for (const auto& shape : scene.tree.shapes()) {
                        Hit same;
                        if (shape.sphere && shape.material == next.material && shape.meet({at, way}, NEAR, same) && same.t == next.t) counted = false;
                    }
                }
            }
        } else if (m.kind == Material::Metal) {
            way = reflect(ray.to, normal);
            if (first && m.rough > 0.1) { seen->normal = normal; seen->color = left * color; first = false; }
            if (m.rough > 0) way = unit(way + scatter(way, dice) * m.rough);
            if (dot(way, normal) <= 0) return light;
        } else {
            const double ratio = inside ? m.bend : 1 / m.bend;
            const double facing = std::min(-dot(ray.to, normal), 1.0), sine2 = ratio * ratio * (1 - facing * facing);
            double mirror = 1;
            if (sine2 < 1) {
                // 浅い角度ほど、よく映る
                const double base = std::pow((m.bend - 1) / (m.bend + 1), 2), edge = inside ? std::sqrt(1 - sine2) : facing;
                mirror = base + (1 - base) * std::pow(1 - edge, 5);
            }
            way = dice.roll() < mirror ? reflect(ray.to, normal) : unit(ray.to * ratio + normal * (ratio * facing - std::sqrt(1 - sine2)));
        }
        left = left * color;
        // 暗くなった道は、くじで打ち切る。残った分を明るくして、平均は変えない
        if (bounce > 3) {
            const double keep = std::min(brightest(left), 0.95);
            if (dice.roll() >= keep) return light;
            left = left / keep;
        }
        ray = {at, way};
    }
    return light;
}

std::vector<Vec> render(const Scene& scene, const Options& o, const std::function<void(int)>& done, std::vector<Sight>* sights) {
    if (sights) sights->assign(static_cast<std::size_t>(o.width) * o.height, {});
    const Vec front = unit(scene.look - scene.eye), right = unit(cross(front, {0, 1, 0})), up = cross(right, front);
    const double focus = scene.focus > 0 ? scene.focus : length(scene.look - scene.eye);
    const double high = 2 * focus * std::tan(scene.view * PI / 360), wide = high * o.width / o.height;
    std::vector<Vec> image(static_cast<std::size_t>(o.width) * o.height);
    std::atomic<int> next{0}, finished{0};
    const auto work = [&] {
        for (int y = next++; y < o.height; y = next++) {
            for (int x = 0; x < o.width; x++) {
                // 点ごとに別のさいころを使うので、何人で手分けしても同じ絵になる
                Dice dice(o.seed, static_cast<std::uint64_t>(y) * o.width + x);
                Vec sum;
                Sight all{{}, {}, 0, 0};
                double squares = 0;
                for (int s = 0; s < o.samples; s++) {
                    const double u = (x + dice.roll()) / o.width - 0.5, v = 0.5 - (y + dice.roll()) / o.height;
                    const Vec target = scene.eye + front * focus + right * (u * wide) + up * (v * high);
                    const double turn = 2 * PI * dice.roll(), r = scene.blur * std::sqrt(dice.roll());
                    const Vec eye = scene.eye + right * (r * std::cos(turn)) + up * (r * std::sin(turn));
                    Sight one;
                    const Vec got = trace(scene, {eye, unit(target - eye)}, o.depth, dice, sights ? &one : nullptr);
                    sum = sum + got;
                    if (!sights) continue;
                    all.normal = all.normal + one.normal;
                    all.color = all.color + one.color;
                    all.far += one.far;
                    squares += std::pow(dot(got, {1. / 3, 1. / 3, 1. / 3}), 2);
                }
                if (sights) {
                    const double n = o.samples, middle = dot(sum, {1. / 3, 1. / 3, 1. / 3}) / n;
                    (*sights)[static_cast<std::size_t>(y) * o.width + x] = {all.normal / n, all.color / n, all.far / n, n > 1 ? std::max(0., squares / n - middle * middle) / (n - 1) : middle * middle};
                }
                image[static_cast<std::size_t>(y) * o.width + x] = sum / o.samples;
            }
            const int count = ++finished;
            if (done) done(count);
        }
    };
    std::vector<std::jthread> crew;
    const unsigned people = o.threads ? o.threads : std::max(1u, std::thread::hardware_concurrency());
    for (unsigned i = 1; i < people; i++) crew.emplace_back(work);
    work();
    crew.clear();
    return image;
}

std::vector<Vec> smooth(const std::vector<Vec>& light, std::vector<Sight> sights, int width, int height) {
    // 色を割っておくと、模様はぼけず、光の当たり方だけがならされる
    const auto base = [](Vec c) { return highest(c, {0.02, 0.02, 0.02}); };
    const auto grey = [](Vec c) { return (c.x + c.y + c.z) / 3; };
    std::vector<Vec> now(light);
    for (std::size_t i = 0; i < now.size(); i++) {
        const Vec b = base(sights[i].color);
        now[i] = {now[i].x / b.x, now[i].y / b.y, now[i].z / b.z};
        sights[i].noise /= grey(b) * grey(b);
    }
    constexpr double SOFT[3] = {3. / 8, 1. / 4, 1. / 16};
    // 間をあけながら 5 回。狭い計算で、広く見わたせる
    for (int step = 1; step <= 16; step *= 2) {
        const auto old = now;
        const auto before = sights;
        for (int y = 0; y < height; y++) for (int x = 0; x < width; x++) {
            const std::size_t me = static_cast<std::size_t>(y) * width + x;
            // ばらつき自体もざらついているので、まわりとならして使う
            double noise = 0, count = 0;
            for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) if (x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height) noise += before[static_cast<std::size_t>(y + dy) * width + x + dx].noise, count++;
            const double allow = 3 * std::sqrt(noise / count) + 1e-4;
            Vec sum;
            double weights = 0, squares = 0;
            for (int dy = -2; dy <= 2; dy++) for (int dx = -2; dx <= 2; dx++) {
                const int nx = x + dx * step, ny = y + dy * step;
                if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
                const std::size_t you = static_cast<std::size_t>(ny) * width + nx;
                const Vec turn = before[me].normal - before[you].normal, tint = before[me].color - before[you].color;
                const double away = std::abs(before[me].far - before[you].far) / (before[me].far + before[you].far + 1e-9);
                const double far = dot(turn, turn) * 30 + dot(tint, tint) * 60 + away * 40 / step + std::abs(grey(old[me]) - grey(old[you])) / allow;
                const double weight = SOFT[std::abs(dx)] * SOFT[std::abs(dy)] * std::exp(-far);
                sum = sum + old[you] * weight;
                squares += weight * weight * before[you].noise;
                weights += weight;
            }
            now[me] = sum / weights;
            sights[me].noise = squares / (weights * weights);
        }
    }
    for (std::size_t i = 0; i < now.size(); i++) now[i] = now[i] * base(sights[i].color);
    return now;
}

Scene turned(const Scene& scene, double turn) {
    Scene out = scene;
    const double a = 2 * PI * turn;
    const Vec d = scene.eye - scene.look;
    out.eye = scene.look + Vec{d.x * std::cos(a) + d.z * std::sin(a), d.y, d.z * std::cos(a) - d.x * std::sin(a)};
    return out;
}

std::vector<std::uint8_t> develop(const std::vector<Vec>& light) {
    std::vector<std::uint8_t> out;
    out.reserve(light.size() * 3);
    const auto one = [](double v) {
        // 明るすぎるところが白く潰れないように、なだらかに抑える（ACES の近似）
        v = std::clamp(v * (2.51 * v + 0.03) / (v * (2.43 * v + 0.59) + 0.14), 0.0, 1.0);
        v = v <= 0.0031308 ? 12.92 * v : 1.055 * std::pow(v, 1 / 2.4) - 0.055;
        return static_cast<std::uint8_t>(std::lround(v * 255));
    };
    for (const Vec& v : light) for (const double c : {v.x, v.y, v.z}) out.push_back(one(c));
    return out;
}
