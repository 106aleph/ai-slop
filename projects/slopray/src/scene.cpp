#include "scene.hpp"
#include <fstream>
#include <sstream>

namespace {
/// 1 行の中身を、順に取り出す。だめなら、何行目の何がだめかを言う。
class Line {
public:
    Line(const std::string& text, int number) : in_(text), number_(number) {}
    [[noreturn]] void fail(const std::string& why) const { throw SceneError(std::to_string(number_) + " 行目: " + why); }
    std::string word(const char* what) {
        std::string s;
        if (!(in_ >> s)) fail(std::string(what) + "がありません");
        return s;
    }
    double number(const char* what) {
        const auto text = word(what);
        std::size_t used = 0;
        double value = 0;
        try { value = std::stod(text, &used); } catch (const std::exception&) { used = 0; }
        if (used != text.size() || !std::isfinite(value)) fail(text + " は数ではありません");
        return value;
    }
    double positive(const char* what) {
        const double value = number(what);
        if (value <= 0) fail(std::string(what) + "は 0 より大きくしてください");
        return value;
    }
    Vec vec(const char* what) {
        const double x = number(what), y = number(what), z = number(what);
        return {x, y, z};
    }
    bool more() { return static_cast<bool>(in_ >> std::ws) && !in_.eof(); }
private:
    std::istringstream in_;
    int number_;
};

/// .obj の v と vn と f を読む。vn があれば、なめらかにつなぐ。四角より多い面は、三角に切り分ける。
void read_mesh(const std::string& path, double scale, Vec move, int material, std::vector<Shape>& shapes, const Line& line) {
    std::ifstream file(path);
    if (!file) line.fail(path + " を開けません");
    std::vector<Vec> points, ways;
    std::string text;
    for (int number = 1; std::getline(file, text); number++) {
        std::istringstream in(text);
        std::string kind;
        in >> kind;
        if (kind == "v") {
            Vec p;
            if (!(in >> p.x >> p.y >> p.z)) line.fail(path + " の " + std::to_string(number) + " 行目が読めません");
            points.push_back(p * scale + move);
        } else if (kind == "vn") {
            Vec n;
            if (!(in >> n.x >> n.y >> n.z) || length(n) < 1e-9) line.fail(path + " の " + std::to_string(number) + " 行目が読めません");
            ways.push_back(unit(n));
        } else if (kind == "f") {
            std::vector<Vec> corners, round;
            for (std::string item; in >> item;) {
                long index = 0;
                try { index = std::stol(item); } catch (const std::exception&) { index = 0; }
                if (index < 0) index += static_cast<long>(points.size()) + 1;
                if (index < 1 || index > static_cast<long>(points.size())) line.fail(path + " の " + std::to_string(number) + " 行目に、ない点があります");
                corners.push_back(points[static_cast<std::size_t>(index) - 1]);
                // 1//3 か 1/2/3 の、最後が向き
                const auto slash = item.rfind('/');
                if (slash == std::string::npos || slash == item.find('/')) continue;
                try { index = std::stol(item.substr(slash + 1)); } catch (const std::exception&) { index = 0; }
                if (index < 0) index += static_cast<long>(ways.size()) + 1;
                if (index < 1 || index > static_cast<long>(ways.size())) line.fail(path + " の " + std::to_string(number) + " 行目に、ない向きがあります");
                round.push_back(ways[static_cast<std::size_t>(index) - 1]);
            }
            const bool soft = round.size() == corners.size();
            for (std::size_t i = 2; i < corners.size(); i++) {
                Shape made{false, {corners[0], corners[i - 1], corners[i]}, material};
                if (soft) made.soft = true, made.n = {round[0], round[i - 1], round[i]};
                shapes.push_back(made);
            }
        }
    }
}

void quad(std::vector<Shape>& shapes, Vec a, Vec b, Vec c, Vec d, int material) {
    shapes.push_back({false, {a, b, c}, material});
    shapes.push_back({false, {a, c, d}, material});
}

/// 輪。三角形を並べて、向きをなめらかにつなぐ
void ring(std::vector<Shape>& shapes, Vec center, double big, double thin, double tilt, int material) {
    constexpr int AROUND = 96, ACROSS = 32;
    const auto corner = [&](int i, int j) {
        const double a = 2 * PI * i / AROUND, b = 2 * PI * j / ACROSS, t = tilt * PI / 180;
        const auto lean = [&](Vec v) { return Vec{v.x, v.y * std::cos(t) - v.z * std::sin(t), v.y * std::sin(t) + v.z * std::cos(t)}; };
        const Vec n{std::cos(a) * std::cos(b), std::sin(b), std::sin(a) * std::cos(b)};
        return std::pair{center + lean(Vec{std::cos(a), 0, std::sin(a)} * big + n * thin), lean(n)};
    };
    for (int i = 0; i < AROUND; i++) for (int j = 0; j < ACROSS; j++) {
        const auto a = corner(i, j), b = corner(i + 1, j), c = corner(i + 1, j + 1), d = corner(i, j + 1);
        shapes.push_back({false, {a.first, c.first, b.first}, material, true, {a.second, c.second, b.second}});
        shapes.push_back({false, {a.first, d.first, c.first}, material, true, {a.second, d.second, c.second}});
    }
}

/// 床（高さ 0）の上に、てきとうな玉を、ほかのものと重ならないように置く
void litter(Scene& scene, std::vector<Shape>& shapes, int count, double wide, std::uint64_t seed) {
    Dice dice(seed);
    for (int i = 0, tries = 0; i < count && tries < count * 50; tries++) {
        const double r = 0.1 + 0.2 * dice.roll();
        const Vec at{(dice.roll() - 0.5) * 2 * wide, r, (dice.roll() - 0.5) * 2 * wide};
        const bool free = std::none_of(shapes.begin(), shapes.end(), [&](const Shape& s) {
            if (s.sphere) return length(s.p[0] - at) < s.p[1].x + r - 1e-9;
            return length(highest(s.low(), lowest(at, s.high())) - at) < r - 1e-9;
        });
        if (!free) continue;
        Material made;
        const double hue = dice.roll(), kind = dice.roll();
        const auto wave = [&](double shift) { return 0.5 + 0.4 * std::cos(2 * PI * (hue + shift)); };
        made.color = {wave(0), wave(1. / 3), wave(2. / 3)};
        if (kind > 0.85) { made.kind = Material::Glass; made.color = {1, 1, 1}; }
        else if (kind > 0.65) { made.kind = Material::Metal; made.rough = dice.roll() * 0.3; }
        shapes.push_back({true, {at, Vec{r, 0, 0}, {}}, static_cast<int>(scene.materials.size())});
        scene.names.emplace_back();
        scene.materials.push_back(made);
        i++;
    }
}
} // namespace

std::string any_scene(std::uint64_t seed) {
    Dice dice(seed);
    std::ostringstream out;
    out.precision(3);
    const auto between = [&](double low, double high) { return low + (high - low) * dice.roll(); };
    const auto color = [&] { return std::to_string(between(0.1, 0.95)).substr(0, 4) + " " + std::to_string(between(0.1, 0.95)).substr(0, 4) + " " + std::to_string(between(0.1, 0.95)).substr(0, 4); };
    const bool night = dice.roll() < 0.3;
    out << "# てきとうな場面（種 " << seed << "）\n"
        << "camera " << between(-3, 3) << " " << between(1, 3.5) << " 7.5  0 0.9 0  34\nlens " << between(0.01, 0.08) << " 7.3\n"
        << (night ? "sky 0.02 0.03 0.08  0.12 0.08 0.12\nlight ランプ 16 13 10\ntriangle ランプ -2 5 -1  2 5 -1  2 5 2\ntriangle ランプ -2 5 -1  2 5 2  -2 5 2\n" : "sky 0.14 0.26 0.55  0.55 0.55 0.52\n");
    if (!night) out << "sun " << between(-1, 1) << " " << between(0.5, 1.2) << " " << between(0.1, 1) << "  0.95 0.85 0.68\n";
    out << (dice.roll() < 0.5 ? "checker" : "marble") << " 床 " << color() << "  " << color() << "\nbox 床 -12 -1 -12  12 0 12\n"
        << "glass ガラス 1 1 1\nmetal 金属 " << color() << " " << between(0, 0.2) << "\nmatte ふつうの色 " << color() << "\nmarble 石 0.95 0.95 0.92  " << color() << "\n";
    static constexpr const char* KINDS[] = {"ガラス", "金属", "ふつうの色", "石"};
    for (int i = 0; i < 3; i++) {
        const char* const kind = KINDS[static_cast<int>(dice.roll() * 4)];
        const double x = (i - 1) * 2.3;
        if (dice.roll() < 0.3) out << "ring " << kind << " " << x << " 1 0  0.7 0.3  " << between(50, 130) << "\n";
        else out << "sphere " << kind << " " << x << " 1 " << between(-0.8, 0.5) << " 1\n";
    }
    out << "litter " << static_cast<int>(between(10, 50)) << " 4 " << seed % 1000000 << "\n";
    return out.str();
}

Scene read_scene(std::istream& in, const std::string& folder) {
    Scene scene;
    std::vector<Shape> shapes;
    std::string text;
    for (int number = 1; std::getline(in, text); number++) {
        text = text.substr(0, text.find('#'));
        if (text.find_first_not_of(" \t\r") == std::string::npos) continue;
        Line line(text, number);
        const auto kind = line.word("命令");
        const auto material = [&] {
            const auto name = line.word("材質");
            for (std::size_t i = 0; i < scene.names.size(); i++) if (scene.names[i] == name) return static_cast<int>(i);
            line.fail(name + " という材質はありません");
        };
        if (kind == "camera") {
            scene.eye = line.vec("目の位置");
            scene.look = line.vec("見る場所");
            scene.view = line.positive("画角");
            if (scene.view >= 180) line.fail("画角は 180 度より小さくしてください");
            if (length(cross(scene.look - scene.eye, {0, 1, 0})) < 1e-9) line.fail("真上や真下は見られません");
        } else if (kind == "lens") {
            scene.blur = line.positive("レンズの大きさ");
            scene.focus = line.positive("ピントの距離");
        } else if (kind == "sky") {
            scene.sky = line.vec("上の色");
            scene.ground = line.vec("下の色");
        } else if (kind == "sun") {
            scene.sun = line.vec("太陽の向き");
            if (length(scene.sun) < 1e-9) line.fail("太陽の向きがありません");
            scene.sun = unit(scene.sun);
            scene.sunshine = line.vec("太陽の明るさ");
            if (std::min({scene.sunshine.x, scene.sunshine.y, scene.sunshine.z}) < 0) line.fail("明るさは 0 からです");
        } else if (kind == "matte" || kind == "metal" || kind == "glass" || kind == "light" || kind == "checker" || kind == "marble") {
            Material made;
            const auto name = line.word("名前");
            made.color = line.vec("色");
            if (kind == "metal") { made.kind = Material::Metal; if (line.more()) made.rough = line.number("ざらつき"); }
            if (kind == "glass") { made.kind = Material::Glass; if (line.more()) made.bend = line.positive("屈折率"); }
            if (kind == "light") made.kind = Material::Light;
            if (kind == "checker" || kind == "marble") { (kind == "marble" ? made.marble : made.checker) = true; made.other = line.vec("もう 1 つの色"); }
            if (kind != "light" && brightest(highest(made.color, made.other)) > 1) line.fail("色は 1 までです（もらった光より明るく返すことはできません）");
            if (std::min({made.color.x, made.color.y, made.color.z}) < 0) line.fail("色は 0 からです");
            scene.names.push_back(name);
            scene.materials.push_back(made);
        } else if (kind == "sphere") {
            const int m = material();
            const Vec center = line.vec("中心");
            shapes.push_back({true, {center, Vec{line.positive("半径"), 0, 0}, {}}, m});
        } else if (kind == "ring") {
            const int m = material();
            const Vec center = line.vec("中心");
            const double big = line.positive("輪の半径"), thin = line.positive("太さの半径");
            if (thin >= big) line.fail("太さは、輪の半径より小さくしてください");
            ring(shapes, center, big, thin, line.more() ? line.number("傾き") : 0, m);
        } else if (kind == "litter") {
            const double count = line.number("数"), wide = line.positive("広さ"), seed = line.more() ? line.number("種") : 2687;
            if (count < 1 || count > 2000 || count != std::floor(count)) line.fail("数は 1 から 2000 までです");
            if (seed < 0 || seed > 1e9) line.fail("種は 0 から 1000000000 までです");
            litter(scene, shapes, static_cast<int>(count), wide, static_cast<std::uint64_t>(seed));
        } else if (kind == "triangle") {
            const int m = material();
            const Vec a = line.vec("点"), b = line.vec("点"), c = line.vec("点");
            if (length(cross(b - a, c - a)) < 1e-12) line.fail("つぶれた三角形です");
            shapes.push_back({false, {a, b, c}, m});
        } else if (kind == "box") {
            const int m = material();
            const Vec a = line.vec("角"), b = line.vec("角");
            const Vec l = lowest(a, b), h = highest(a, b);
            quad(shapes, {l.x, l.y, h.z}, {h.x, l.y, h.z}, {h.x, h.y, h.z}, {l.x, h.y, h.z}, m);
            quad(shapes, {h.x, l.y, l.z}, {l.x, l.y, l.z}, {l.x, h.y, l.z}, {h.x, h.y, l.z}, m);
            quad(shapes, {h.x, l.y, h.z}, {h.x, l.y, l.z}, {h.x, h.y, l.z}, {h.x, h.y, h.z}, m);
            quad(shapes, {l.x, l.y, l.z}, {l.x, l.y, h.z}, {l.x, h.y, h.z}, {l.x, h.y, l.z}, m);
            quad(shapes, {l.x, h.y, h.z}, {h.x, h.y, h.z}, {h.x, h.y, l.z}, {l.x, h.y, l.z}, m);
            quad(shapes, {l.x, l.y, l.z}, {h.x, l.y, l.z}, {h.x, l.y, h.z}, {l.x, l.y, h.z}, m);
        } else if (kind == "mesh") {
            const int m = material();
            const auto path = line.word("ファイル");
            const double scale = line.more() ? line.positive("大きさ") : 1;
            const Vec move = line.more() ? line.vec("位置") : Vec{};
            read_mesh(path[0] == '/' ? path : folder + "/" + path, scale, move, m, shapes, line);
        } else {
            line.fail(kind + " という命令はありません");
        }
        if (line.more()) line.fail("後ろに余分なものがあります");
    }
    std::erase_if(shapes, [](const Shape& s) { return !s.sphere && length(cross(s.p[1] - s.p[0], s.p[2] - s.p[0])) < 1e-12; });
    scene.tree.build(std::move(shapes));
    const auto& all = scene.tree.shapes();
    for (std::size_t i = 0; i < all.size(); i++) if (!all[i].sphere && scene.materials[all[i].material].kind == Material::Light) scene.lamps.push_back(static_cast<int>(i));
    return scene;
}
