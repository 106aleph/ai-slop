// 別館の slopray を、ブラウザーから呼べるようにする口。中身は projects/slopray のものを、そのまま使う
#include "../../../../projects/slopray/src/render.hpp"
#include <emscripten.h>
#include <sstream>

namespace {
Scene scene;
std::string why;
std::vector<Vec> sum;
std::vector<std::uint8_t> picture;
Options options;
int rounds = 0;
}

extern "C" {
/// 場面を読む。だめなら 0
EMSCRIPTEN_KEEPALIVE int ray_start(const char* text, int width, int height) try {
    std::istringstream in(text);
    scene = read_scene(in, "/scenes");
    options = {.width = width, .height = height, .samples = 1, .depth = 12, .threads = 1, .seed = 2687};
    sum.assign(static_cast<std::size_t>(width) * height, Vec{});
    rounds = 0;
    return static_cast<int>(scene.tree.shapes().size());
} catch (const std::exception& error) { why = error.what(); return 0; }

/// 光を 1 点に count 本ずつ足して、いまの絵（RGBA）を返す
EMSCRIPTEN_KEEPALIVE const std::uint8_t* ray_more(int count) {
    options.samples = count;
    options.seed++;
    const auto more = render(scene, options);
    rounds += count;
    std::vector<Vec> now(sum.size());
    for (std::size_t i = 0; i < sum.size(); i++) { sum[i] = sum[i] + more[i] * count; now[i] = sum[i] / rounds; }
    const auto rgb = develop(now);
    picture.assign(sum.size() * 4, 255);
    for (std::size_t i = 0; i < sum.size(); i++) for (int c = 0; c < 3; c++) picture[i * 4 + c] = rgb[i * 3 + c];
    return picture.data();
}
EMSCRIPTEN_KEEPALIVE int ray_rounds() { return rounds; }
EMSCRIPTEN_KEEPALIVE const char* ray_why() { return why.c_str(); }
}
