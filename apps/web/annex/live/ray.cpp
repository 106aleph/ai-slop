// 別館の slopray を、ブラウザーから呼べるようにする口。中身は projects/slopray のものを、そのまま使う
#include "../../../../projects/slopray/src/render.hpp"
#include <emscripten.h>
#include <sstream>

namespace {
Scene scene;
std::string why;
std::vector<Vec> sum;
std::vector<Sight> seen; // 平均ではなく、足したまま。noise には明るさの 2 乗を足す
std::string any;
std::vector<std::uint8_t> picture;
Options options;
int rounds = 0;
}

extern "C" {
/// 場面を読む。turn は、まわりを何周回った所から見るか。だめなら 0
EMSCRIPTEN_KEEPALIVE int ray_start(const char* text, int width, int height, double turn) try {
    std::istringstream in(text);
    scene = turned(read_scene(in, "/scenes"), turn);
    options = {.width = width, .height = height, .samples = 1, .depth = 12, .threads = 1, .seed = 2687};
    sum.assign(static_cast<std::size_t>(width) * height, Vec{});
    seen.assign(sum.size(), Sight{{}, {}, 0, 0});
    rounds = 0;
    return static_cast<int>(scene.tree.shapes().size());
} catch (const std::exception& error) { why = error.what(); return 0; }

/// 光を 1 点に count 本ずつ足して、いまの絵（RGBA）を返す
/// clean なら、ざらつきを消してから返す
EMSCRIPTEN_KEEPALIVE const std::uint8_t* ray_more(int count, int clean) {
    options.samples = count;
    options.seed++;
    std::vector<Sight> sights;
    const auto more = render(scene, options, {}, &sights);
    rounds += count;
    const auto grey = [](Vec c) { return (c.x + c.y + c.z) / 3; };
    std::vector<Vec> now(sum.size());
    for (std::size_t i = 0; i < sum.size(); i++) {
        sum[i] = sum[i] + more[i] * count;
        now[i] = sum[i] / rounds;
        Sight& all = seen[i];
        all = {all.normal + sights[i].normal * count, all.color + sights[i].color * count, all.far + sights[i].far * count, all.noise + grey(more[i]) * grey(more[i]) * count};
        const double n = rounds, middle = grey(now[i]);
        sights[i] = {all.normal / n, all.color / n, all.far / n, n > 1 ? std::max(0., all.noise / n - middle * middle) / (n - 1) : middle * middle};
    }
    if (clean) now = smooth(now, std::move(sights), options.width, options.height);
    const auto rgb = develop(now);
    picture.assign(sum.size() * 4, 255);
    for (std::size_t i = 0; i < sum.size(); i++) for (int c = 0; c < 3; c++) picture[i * 4 + c] = rgb[i * 3 + c];
    return picture.data();
}
/// てきとうな場面
EMSCRIPTEN_KEEPALIVE const char* ray_any(unsigned seed) { any = any_scene(seed); return any.c_str(); }
EMSCRIPTEN_KEEPALIVE int ray_rounds() { return rounds; }
EMSCRIPTEN_KEEPALIVE const char* ray_why() { return why.c_str(); }
}
