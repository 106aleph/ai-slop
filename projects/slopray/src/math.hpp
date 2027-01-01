#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>

constexpr double PI = 3.14159265358979323846;
constexpr double FAR = std::numeric_limits<double>::infinity();

struct Vec {
    double x = 0, y = 0, z = 0;
    double operator[](int i) const { return i == 0 ? x : i == 1 ? y : z; }
};
inline Vec operator+(Vec a, Vec b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
inline Vec operator-(Vec a, Vec b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
inline Vec operator-(Vec a) { return {-a.x, -a.y, -a.z}; }
inline Vec operator*(Vec a, Vec b) { return {a.x * b.x, a.y * b.y, a.z * b.z}; }
inline Vec operator*(Vec a, double s) { return {a.x * s, a.y * s, a.z * s}; }
inline Vec operator*(double s, Vec a) { return a * s; }
inline Vec operator/(Vec a, double s) { return a * (1 / s); }
inline double dot(Vec a, Vec b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline Vec cross(Vec a, Vec b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
inline double length(Vec a) { return std::sqrt(dot(a, a)); }
inline Vec unit(Vec a) { return a / length(a); }
inline double brightest(Vec a) { return std::max({a.x, a.y, a.z}); }
inline Vec lowest(Vec a, Vec b) { return {std::min(a.x, b.x), std::min(a.y, b.y), std::min(a.z, b.z)}; }
inline Vec highest(Vec a, Vec b) { return {std::max(a.x, b.x), std::max(a.y, b.y), std::max(a.z, b.z)}; }

struct Ray {
    Vec from, to;
    Vec at(double t) const { return from + to * t; }
};

/// 同じ種からは、いつも同じ並びが出る（PCG32）。
class Dice {
public:
    explicit Dice(std::uint64_t seed, std::uint64_t stream = 1) : step_(stream << 1 | 1) { next(); state_ += seed; next(); }
    /// 0 以上 1 未満
    double roll() { return next() * 0x1p-32; }
private:
    std::uint32_t next() {
        const auto old = state_;
        state_ = old * 6364136223846793005ULL + step_;
        const auto mixed = static_cast<std::uint32_t>(((old >> 18) ^ old) >> 27);
        const auto turn = static_cast<std::uint32_t>(old >> 59);
        return mixed >> turn | mixed << (-turn & 31);
    }
    std::uint64_t state_ = 0, step_;
};

/// n を上にして、上向きほど出やすい向きを 1 つ選ぶ。
inline Vec scatter(Vec n, Dice& dice) {
    const double turn = 2 * PI * dice.roll(), r2 = dice.roll(), r = std::sqrt(r2);
    const Vec u = unit(cross(std::abs(n.x) > 0.9 ? Vec{0, 1, 0} : Vec{1, 0, 0}, n)), v = cross(n, u);
    return unit(u * (r * std::cos(turn)) + v * (r * std::sin(turn)) + n * std::sqrt(1 - r2));
}
