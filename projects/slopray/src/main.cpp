#include "render.hpp"
#include <chrono>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <mutex>
#include <sys/ioctl.h>
#include <thread>
#include <unistd.h>

namespace {
constexpr const char* USAGE = "使い方: slopray 場面.slop [絵.png | --show] [-w 幅] [-h 高さ] [-s 1 点あたりの光の本数] [-d はね返る回数] [-j 人数] [--seed 種] [--smooth] [--spin コマ数]\n        slopray --slop 種   てきとうな場面を書く\n";

long whole(const char* text, long low, long high) {
    char* end = nullptr;
    const long value = std::strtol(text, &end, 10);
    if (*text == 0 || *end != 0 || value < low || value > high) throw SceneError(std::string(text) + " は使えません（" + std::to_string(low) + " から " + std::to_string(high) + " まで）");
    return value;
}
/// 「▀」の字の色で上の点を、地の色で下の点を塗る
std::string blocks(const std::vector<std::uint8_t>& rgb, int width, int height) {
    std::string out;
    const auto paint = [&](const char* kind, int x, int y) {
        const std::size_t at = (static_cast<std::size_t>(y) * width + x) * 3;
        out += std::string("\x1b[") + kind + ";2;" + std::to_string(rgb[at]) + ";" + std::to_string(rgb[at + 1]) + ";" + std::to_string(rgb[at + 2]) + "m";
    };
    for (int y = 0; y < height; y += 2) {
        for (int x = 0; x < width; x++) {
            paint("38", x, y);
            if (y + 1 < height) paint("48", x, y + 1);
            out += "▀";
        }
        out += "\x1b[0m\n";
    }
    return out;
}
} // namespace

int main(int argc, char** argv) try {
    std::vector<std::string> files;
    Options o;
    bool show = false, sized = false, clean = false;
    int spin = 1;
    for (int i = 1; i < argc; i++) {
        const std::string arg = argv[i];
        if (arg[0] != '-') { files.push_back(arg); continue; }
        if (arg == "--show") { show = true; continue; }
        if (arg == "--smooth") { clean = true; continue; }
        if (i + 1 >= argc) { std::cerr << USAGE; return 2; }
        const char* value = argv[++i];
        sized = sized || arg == "-w" || arg == "-h";
        if (arg == "-w") o.width = static_cast<int>(whole(value, 1, 16384));
        else if (arg == "-h") o.height = static_cast<int>(whole(value, 1, 16384));
        else if (arg == "-s") o.samples = static_cast<int>(whole(value, 1, 1000000));
        else if (arg == "-d") o.depth = static_cast<int>(whole(value, 1, 1000));
        else if (arg == "-j") o.threads = static_cast<unsigned>(whole(value, 1, 1024));
        else if (arg == "--spin") spin = static_cast<int>(whole(value, 2, 1000));
        else if (arg == "--slop" && argc == 3) { std::cout << any_scene(static_cast<std::uint64_t>(whole(value, 0, std::numeric_limits<long>::max()))); return 0; }
        else if (arg == "--seed") o.seed = static_cast<std::uint64_t>(whole(value, 0, std::numeric_limits<long>::max()));
        else { std::cerr << USAGE; return 2; }
    }
    // 端末では、上下 2 つの点を 1 文字にする。大きさを書かなければ、端末に合わせる
    if (show && !sized) {
        winsize size{};
        o.width = ioctl(STDOUT_FILENO, TIOCGWINSZ, &size) == 0 && size.ws_col > 0 ? std::min<int>(size.ws_col, 160) : 80;
        o.height = o.width * 2 / 3;
    }
    if (files.size() != (show ? 1 : 2)) { std::cerr << USAGE; return 2; }
    std::ifstream in(files[0]);
    if (!in) throw SceneError(files[0] + " を開けません");
    const Scene scene = read_scene(in, std::filesystem::path(files[0]).parent_path().string().empty() ? "." : std::filesystem::path(files[0]).parent_path().string());
    std::ofstream out;
    if (!show) out.open(files[1], std::ios::binary);
    if (!out) throw SceneError(files[1] + " に書けません");

    const auto start = std::chrono::steady_clock::now();
    std::mutex mouth;
    int shown = -1;
    const bool watched = isatty(STDERR_FILENO);
    // 1 周を 4 秒で
    const int wait = std::max(20, 4000 / spin);
    std::vector<std::vector<std::uint8_t>> frames;
    for (int i = 0; i < spin; i++) {
        std::vector<Sight> sights;
        auto light = render(spin > 1 ? turned(scene, static_cast<double>(i) / spin) : scene, o, [&](int rows) {
            const std::lock_guard quiet(mouth);
            const int percent = static_cast<int>((static_cast<long>(i) * o.height + rows) * 100 / (static_cast<long>(spin) * o.height));
            if (watched && percent > shown) std::cerr << "\r" << (shown = percent) << "%" << std::flush;
        }, clean ? &sights : nullptr);
        if (clean) light = smooth(light, std::move(sights), o.width, o.height);
        frames.push_back(develop(light));
    }
    const std::chrono::duration<double> took = std::chrono::steady_clock::now() - start;
    if (show) {
        if (watched) std::cerr << "\r    \r";
        // 回るときは、同じところに描き直して 3 周する
        for (int i = 0; i < (spin > 1 ? spin * 3 : 1); i++) {
            if (i) {
                std::this_thread::sleep_for(std::chrono::milliseconds(wait));
                std::cout << "\x1b[" << (o.height + 1) / 2 << "A";
            }
            std::cout << blocks(frames[i % spin], o.width, o.height) << std::flush;
        }
        return 0;
    }
    const auto png = encode_png(frames, o.width, o.height, wait);
    out.write(reinterpret_cast<const char*>(png.data()), static_cast<std::streamsize>(png.size()));
    if (!out.flush()) throw SceneError(files[1] + " に最後まで書けませんでした");
    std::cerr << (watched ? "\r" : "") << files[1] << "（" << o.width << "×" << o.height << "、形 " << scene.tree.shapes().size() << " 個、" << took.count() << " 秒）\n";
} catch (const std::exception& error) {
    std::cerr << error.what() << "\n";
    return 1;
}
