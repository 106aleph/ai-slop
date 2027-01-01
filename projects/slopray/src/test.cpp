#include "render.hpp"
#include <iostream>
#include <sstream>

namespace {
int failed = 0;
void check(bool ok, const std::string& what) {
    std::cout << (ok ? "ok     " : "だめ   ") << what << "\n";
    failed += !ok;
}
Scene scene(const std::string& text) { std::istringstream in(text); return read_scene(in, "."); }
std::string refused(const std::string& text) { try { scene(text); return ""; } catch (const SceneError& e) { return e.what(); } }
double mean(const Scene& s, Options o) {
    double sum = 0;
    for (const Vec& v : render(s, o)) sum += (v.x + v.y + v.z) / 3;
    return sum / (o.width * o.height);
}
} // namespace

int main() {
    // 木を使っても、1 つずつ全部調べても、同じものに当たる
    {
        Dice dice(1);
        std::vector<Shape> shapes;
        const auto point = [&](double size) { return Vec{dice.roll() - 0.5, dice.roll() - 0.5, dice.roll() - 0.5} * size; };
        for (int i = 0; i < 2000; i++) {
            const Vec p = point(20);
            if (i % 2) shapes.push_back({true, {p, Vec{dice.roll() * 0.5 + 0.01, 0, 0}, {}}, i});
            else shapes.push_back({false, {p, p + point(1), p + point(1)}, i});
        }
        Tree tree;
        tree.build(shapes);
        int same = 0, met = 0;
        for (int i = 0; i < 20000; i++) {
            Vec way = unit(point(1));
            // 軸にぴったり沿った光でも間違えない
            if (i % 10 == 0) way = Vec{double(i % 3 == 0), double(i % 3 == 1), double(i % 3 == 2)};
            const Ray ray{point(30), way};
            Hit a, b;
            tree.meet(ray, 1e-6, a);
            for (const auto& s : shapes) s.meet(ray, 1e-6, b);
            same += a.t == b.t;
            met += b.t < FAR;
        }
        check(same == 20000 && met > 1000, "木を使っても、全部調べても、同じ答え（" + std::to_string(met) + " 回当たった）");
    }
    // 白い空の中の白い玉は、見えなくなる。光が増えても減ってもいない証拠
    for (const auto* kind : {"matte m 1 1 1", "metal m 1 1 1", "glass m 1 1 1 1.5"}) {
        const Scene s = scene(std::string("sky 1 1 1 1 1 1\ncamera 0 0 4 0 0 0 30\n") + kind + "\nsphere m 0 0 0 1\n");
        const double m = mean(s, {.width = 24, .height = 24, .samples = 200, .depth = 200});
        check(std::abs(m - 1) < 0.01, std::string(kind) + " は光を増やさない（" + std::to_string(m) + "）");
    }
    // 四角いランプの下の床の明るさは、計算で出せる
    {
        const Scene s = scene("sky 0 0 0 0 0 0\ncamera 0 0.5 0.01 0 0 0 1\nmatte m 1 1 1\nlight l 10 10 10\n"
                              "triangle m -50 0 -50 50 0 50 50 0 -50\ntriangle m -50 0 -50 -50 0 50 50 0 50\n"
                              "triangle l -0.05 2 -0.05 0.05 2 -0.05 0.05 2 0.05\ntriangle l -0.05 2 -0.05 0.05 2 0.05 -0.05 2 0.05\n");
        const double want = 10 * 0.01 / (4 * PI), got = mean(s, {.width = 8, .height = 8, .samples = 400, .depth = 2});
        check(std::abs(got / want - 1) < 0.02, "ランプの明るさが計算と合う（" + std::to_string(got) + " と " + std::to_string(want) + "）");
    }
    // 光る球と四角いランプの、どちらも数え漏らさない
    {
        const std::string room = "sky 0 0 0 0 0 0\ncamera 0 1 0.01 0 0 0 10\nmatte m 0.5 0.5 0.5\nlight l 5 5 5\nlight k 0.0001 0 0\nsphere m 0 -1000 0 1000\nsphere l 0 3 0 1\n";
        const Options o{.width = 8, .height = 8, .samples = 3000, .depth = 3};
        const double a = mean(scene(room), o), b = mean(scene(room + "triangle k 90 0 0 91 0 0 90 1 0\n"), o);
        check(a > 0.01 && std::abs(a / b - 1) < 0.05, "暗いランプを足しても、光る球の明るさは変わらない（" + std::to_string(a) + " と " + std::to_string(b) + "）");
    }
    {
        const Scene s = scene("camera 0 1 5 0 1 0 40\nglass g 1 1 1\nsphere g 0 1 0 1\nmatte m 0.2 0.5 0.2\nbox m -5 -1 -5 5 0 5\n");
        const auto one = develop(render(s, {.width = 40, .height = 30, .samples = 4, .threads = 1})), many = develop(render(s, {.width = 40, .height = 30, .samples = 4, .threads = 7}));
        check(one == many, "1 人で描いても 7 人で描いても、同じ絵になる");
    }
    // 太陽の下の床は、向きから計算した明るさになる。影の中は真っ暗
    {
        const std::string day = "sky 0 0 0 0 0 0\nsun 0 1 1 2 2 2\nmatte m 0.5 0.5 0.5\nbox m -50 -1 -50 50 0 50\ncamera 0 3 0.01 0 0 0 1\n";
        const Options o{.width = 4, .height = 4, .samples = 4, .depth = 1};
        const double want = 2 * 0.5 * std::sqrt(0.5), got = mean(scene(day), o);
        check(std::abs(got / want - 1) < 1e-6 && mean(scene(day + "sphere m 0 5 5 1\n"), o) == 0, "太陽の明るさと影が、計算と合う（" + std::to_string(got) + "）");
    }
    // なめらかにつないだ輪でも、光は増えも減りもしない
    for (const auto* kind : {"metal m 1 1 1", "marble m 1 1 1 1 1 1"}) {
        const double m = mean(scene(std::string("sky 1 1 1 1 1 1\ncamera 0 0 5 0 0 0 30\n") + kind + "\nring m 0 0 0 1 0.3 60\n"), {.width = 24, .height = 24, .samples = 100, .depth = 200});
        check(std::abs(m - 1) < 0.02, std::string(kind) + " の輪は、光を増やさない（" + std::to_string(m) + "）");
    }
    // ざらつきを消すと、たくさん光をたどった絵に近づく
    {
        const Scene s = scene("camera 0 1.5 5 0 0.8 0 40\nsky 0.1 0.1 0.2 0.2 0.2 0.2\nlight l 9 8 7\nmatte c 0.6 0.5 0.4\nbox c -5 -1 -5 5 0 5\nsphere c 0 1 0 1\nring c 1.6 0.4 1 0.4 0.15\ntriangle l -1 4 -1 1 4 -1 1 4 1\n");
        Options o{.width = 72, .height = 48, .samples = 16};
        std::vector<Sight> sights;
        const auto rough = render(s, o, {}, &sights);
        check(develop(rough) == develop(render(s, o)), "手がかりを集めても、絵は変わらない");
        const auto clean = smooth(rough, sights, o.width, o.height);
        o.samples = 1500;
        o.seed++;
        const auto real = render(s, o);
        const auto wrong = [&](const std::vector<Vec>& v) { double sum = 0; for (std::size_t i = 0; i < v.size(); i++) sum += dot(v[i] - real[i], v[i] - real[i]); return sum; };
        check(wrong(clean) < wrong(rough) * 0.65, "ざらつきを消すと、本当の絵に近づく（" + std::to_string(wrong(rough)) + " → " + std::to_string(wrong(clean)) + "）");
        check(length(turned(s, 1).eye - s.eye) < 1e-9 && length(turned(s, 0.5).eye - Vec{0, 1.5, -5}) < 1e-9, "1 周すると、もとに戻る");
    }
    for (std::uint64_t seed = 0; seed < 300; seed++) {
        const auto text = any_scene(seed);
        if (!refused(text).empty()) { check(false, text + refused(text)); break; }
        if (seed == 299) check(any_scene(5) == any_scene(5) && any_scene(5) != any_scene(6), "てきとうな場面を 300 個、全部読める");
    }
    check(scene("matte m 1 1 1\nlitter 100 2\n").materials.size() > 50, "玉を、重ならないように置く");
    check(refused("matte m 1 1 1\nring m 0 0 0 1 2").find("太さは") != std::string::npos, "つぶれた輪を断る");
    check(refused("sun 0 0 0 1 1 1").find("向きがありません") != std::string::npos, "どこにもない太陽を断る");
    check(refused("litter 2.5 3").find("2000 まで") != std::string::npos, "半分の玉を断る");
    check(refused("sphere ない 0 0 0 1").find("1 行目: ない という材質はありません") == 0, "ない材質を断る");
    check(refused("\nmatte m 2 1 1").find("2 行目") == 0, "明るすぎる色を断る");
    check(refused("matte m 1 1 x").find("x は数ではありません") != std::string::npos, "数でないものを断る");
    check(refused("matte m 1 1 1 9").find("余分") != std::string::npos, "余分なものを断る");
    check(refused("camera 0 5 0 0 0 0 40").find("真上や真下") != std::string::npos, "真下を見るカメラを断る");
    check(refused("# 空\n\n").empty(), "何もない場面は描ける");
    std::cout << (failed ? "だめでした\n" : "全部通りました\n");
    return failed ? 1 : 0;
}
