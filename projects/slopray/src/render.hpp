#pragma once
#include "scene.hpp"
#include <functional>

struct Options {
    int width = 480, height = 320, samples = 64, depth = 12;
    unsigned threads = 0; // 0 なら、あるだけ使う
    std::uint64_t seed = 2687;
};

/// 光の道を 1 本たどって、目に届く明るさを返す。
Vec trace(const Scene& scene, Ray ray, int depth, Dice& dice);
/// 明るさ（上限なし）の絵。行が終わるたびに done を呼ぶ。
std::vector<Vec> render(const Scene& scene, const Options& options, const std::function<void(int)>& done = {});
/// 明るさを、画面に出せる 0 から 255 の色に直す。
std::vector<std::uint8_t> develop(const std::vector<Vec>& light);
std::vector<std::uint8_t> encode_png(const std::vector<std::uint8_t>& rgb, int width, int height);
