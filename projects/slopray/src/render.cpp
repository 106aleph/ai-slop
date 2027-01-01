#include "render.hpp"
#include <atomic>
#include <thread>

namespace {
constexpr double NEAR = 1e-6;

Vec reflect(Vec d, Vec n) { return d - n * (2 * dot(d, n)); }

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

Vec trace(const Scene& scene, Ray ray, int depth, Dice& dice) {
    Vec light, left{1, 1, 1};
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
        if (m.kind == Material::Light) return counted ? light : light + left * m.color;

        counted = false;
        Vec color = m.color, way;
        if (m.kind == Material::Matte) {
            if (m.checker && (static_cast<long>(std::floor(at.x + 1e-4) + std::floor(at.y + 1e-4) + std::floor(at.z + 1e-4)) & 1)) color = m.other;
            light = light + left * color * direct(scene, at, normal, dice);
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

std::vector<Vec> render(const Scene& scene, const Options& o, const std::function<void(int)>& done) {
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
                for (int s = 0; s < o.samples; s++) {
                    const double u = (x + dice.roll()) / o.width - 0.5, v = 0.5 - (y + dice.roll()) / o.height;
                    const Vec target = scene.eye + front * focus + right * (u * wide) + up * (v * high);
                    const double turn = 2 * PI * dice.roll(), r = scene.blur * std::sqrt(dice.roll());
                    const Vec eye = scene.eye + right * (r * std::cos(turn)) + up * (r * std::sin(turn));
                    sum = sum + trace(scene, {eye, unit(target - eye)}, o.depth, dice);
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
