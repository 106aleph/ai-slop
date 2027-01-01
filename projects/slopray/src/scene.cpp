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

/// .obj の v と f だけを読む。四角より多い面は、三角に切り分ける。
void read_mesh(const std::string& path, double scale, Vec move, int material, std::vector<Shape>& shapes, const Line& line) {
    std::ifstream file(path);
    if (!file) line.fail(path + " を開けません");
    std::vector<Vec> points;
    std::string text;
    for (int number = 1; std::getline(file, text); number++) {
        std::istringstream in(text);
        std::string kind;
        in >> kind;
        if (kind == "v") {
            Vec p;
            if (!(in >> p.x >> p.y >> p.z)) line.fail(path + " の " + std::to_string(number) + " 行目が読めません");
            points.push_back(p * scale + move);
        } else if (kind == "f") {
            std::vector<Vec> corners;
            for (std::string item; in >> item;) {
                long index = 0;
                try { index = std::stol(item); } catch (const std::exception&) { index = 0; }
                if (index < 0) index += static_cast<long>(points.size()) + 1;
                if (index < 1 || index > static_cast<long>(points.size())) line.fail(path + " の " + std::to_string(number) + " 行目に、ない点があります");
                corners.push_back(points[static_cast<std::size_t>(index) - 1]);
            }
            for (std::size_t i = 2; i < corners.size(); i++) shapes.push_back({false, {corners[0], corners[i - 1], corners[i]}, material});
        }
    }
}

void quad(std::vector<Shape>& shapes, Vec a, Vec b, Vec c, Vec d, int material) {
    shapes.push_back({false, {a, b, c}, material});
    shapes.push_back({false, {a, c, d}, material});
}
} // namespace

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
        } else if (kind == "matte" || kind == "metal" || kind == "glass" || kind == "light" || kind == "checker") {
            Material made;
            const auto name = line.word("名前");
            made.color = line.vec("色");
            if (kind == "metal") { made.kind = Material::Metal; if (line.more()) made.rough = line.number("ざらつき"); }
            if (kind == "glass") { made.kind = Material::Glass; if (line.more()) made.bend = line.positive("屈折率"); }
            if (kind == "light") made.kind = Material::Light;
            if (kind == "checker") { made.checker = true; made.other = line.vec("もう 1 つの色"); }
            if (kind != "light" && brightest(highest(made.color, made.other)) > 1) line.fail("色は 1 までです（もらった光より明るく返すことはできません）");
            if (std::min({made.color.x, made.color.y, made.color.z}) < 0) line.fail("色は 0 からです");
            scene.names.push_back(name);
            scene.materials.push_back(made);
        } else if (kind == "sphere") {
            const int m = material();
            const Vec center = line.vec("中心");
            shapes.push_back({true, {center, Vec{line.positive("半径"), 0, 0}, {}}, m});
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
