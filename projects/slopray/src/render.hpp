#pragma once
#include "scene.hpp"
#include <functional>

struct Options {
    int width = 480, height = 320, samples = 64, depth = 12;
    unsigned threads = 0; // 0 なら、あるだけ使う
    std::uint64_t seed = 2687;
};

/// 鏡とガラスをたどって、はじめに見えたふつうのもの。ざらつきを消すときの手がかりにする
struct Sight {
    Vec normal, color{1, 1, 1};
    double far = 0, noise = 0; // 道のりと、明るさのばらつき
};

/// 光の道を 1 本たどって、目に届く明るさを返す。
Vec trace(const Scene& scene, Ray ray, int depth, Dice& dice, Sight* seen = nullptr);
/// 明るさ（上限なし）の絵。行が終わるたびに done を呼ぶ。
std::vector<Vec> render(const Scene& scene, const Options& options, const std::function<void(int)>& done = {}, std::vector<Sight>* sights = nullptr);
/// 形と色の境目を残して、ざらつきを消す。
std::vector<Vec> smooth(const std::vector<Vec>& light, std::vector<Sight> sights, int width, int height);
/// 目を、見る場所のまわりに回す。1 で 1 周。
Scene turned(const Scene& scene, double turn);
/// 明るさを、画面に出せる 0 から 255 の色に直す。
std::vector<std::uint8_t> develop(const std::vector<Vec>& light);
std::vector<std::uint8_t> encode_png(const std::vector<std::uint8_t>& rgb, int width, int height);
/// 動く PNG。1 コマを何ミリ秒見せるかも書く。
std::vector<std::uint8_t> encode_png(const std::vector<std::vector<std::uint8_t>>& frames, int width, int height, int wait);
