#pragma once
#include "math.hpp"
#include <array>
#include <istream>
#include <stdexcept>
#include <string>
#include <vector>

struct Material {
    enum Kind { Matte, Metal, Glass, Light } kind = Matte;
    Vec color{0.8, 0.8, 0.8};
    double rough = 0;     // 金属のざらつき
    double bend = 1.5;    // ガラスの屈折率
    bool checker = false; // 市松模様にする
    bool marble = false;  // 大理石の模様にする
    Vec other;
};

struct Hit {
    double t = FAR;
    Vec normal;
    int material = -1;
};

/// 球か、三角形。
struct Shape {
    bool sphere = true;
    std::array<Vec, 3> p; // 球なら p[0] が中心で p[1].x が半径
    int material = 0;
    bool soft = false;      // 三角形の角ごとの向きをなめらかにつないで、丸く見せる
    std::array<Vec, 3> n{};

    Vec low() const;
    Vec high() const;
    /// near より遠く、hit.t より近くで当たれば、hit を書き換えて true
    bool meet(const Ray& ray, double near, Hit& hit) const;
};

/// 箱の木。当たりそうにない箱は、中身ごと飛ばす。
class Tree {
public:
    void build(std::vector<Shape> shapes);
    bool meet(const Ray& ray, double near, Hit& hit) const;
    const std::vector<Shape>& shapes() const { return shapes_; }
private:
    struct Node { Vec low, high; int first = 0, count = 0, right = 0; };
    int split(int first, int count);
    std::vector<Shape> shapes_;
    std::vector<Node> nodes_;
};

struct Scene {
    Vec eye{0, 1, 5}, look{0, 1, 0};
    double view = 40;            // 縦の画角（度）
    double blur = 0, focus = 0;  // レンズの大きさと、ピントの合う距離（0 なら look まで）
    Vec sky{0.6, 0.75, 1}, ground{1, 1, 1};
    Vec sun{0, 1, 0}, sunshine;  // 太陽のある向きと、明るさ
    std::vector<std::string> names{"ふつう"};
    std::vector<Material> materials{Material{}};
    Tree tree;
    std::vector<int> lamps;      // 光る三角形の番号
};

struct SceneError : std::runtime_error { using std::runtime_error::runtime_error; };
Scene read_scene(std::istream& in, const std::string& folder);
/// てきとうな場面を書く。同じ種なら、同じ場面になる。
std::string any_scene(std::uint64_t seed);
