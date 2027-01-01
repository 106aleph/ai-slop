#include "scene.hpp"
#include <utility>

Vec Shape::low() const { return sphere ? p[0] - Vec{p[1].x, p[1].x, p[1].x} : lowest(p[0], lowest(p[1], p[2])); }
Vec Shape::high() const { return sphere ? p[0] + Vec{p[1].x, p[1].x, p[1].x} : highest(p[0], highest(p[1], p[2])); }

bool Shape::meet(const Ray& ray, double near, Hit& hit) const {
    if (sphere) {
        const Vec gap = p[0] - ray.from;
        const double b = dot(gap, ray.to), r = p[1].x;
        // 大きい球でも桁が落ちないよう、中心からの距離で判定する
        const Vec off = gap - ray.to * b;
        const double d = r * r - dot(off, off);
        if (d < 0) return false;
        const double s = std::sqrt(d);
        for (const double t : {b - s, b + s}) {
            if (t > near && t < hit.t) {
                hit = {t, (ray.at(t) - p[0]) / r, material};
                return true;
            }
        }
        return false;
    }
    const Vec a = p[1] - p[0], b = p[2] - p[0], q = cross(ray.to, b);
    const double det = dot(a, q);
    if (std::abs(det) < 1e-14) return false;
    const Vec s = ray.from - p[0];
    const double u = dot(s, q) / det;
    if (u < 0 || u > 1) return false;
    const Vec r = cross(s, a);
    const double v = dot(ray.to, r) / det, t = dot(b, r) / det;
    if (v < 0 || u + v > 1 || t <= near || t >= hit.t) return false;
    Vec normal = unit(cross(a, b));
    if (soft) {
        const Vec round = unit(n[0] * (1 - u - v) + n[1] * u + n[2] * v);
        // ふちでは、つないだ向きが裏を向くことがある。そのときは、もとの向きを使う
        const Vec flat = dot(normal, round) < 0 ? -normal : normal;
        normal = dot(round, ray.to) * dot(flat, ray.to) > 0 ? round : flat;
    }
    hit = {t, normal, material};
    return true;
}

void Tree::build(std::vector<Shape> shapes) {
    shapes_ = std::move(shapes);
    nodes_.clear();
    if (!shapes_.empty()) split(0, static_cast<int>(shapes_.size()));
}

int Tree::split(int first, int count) {
    const int me = static_cast<int>(nodes_.size());
    Node node{{FAR, FAR, FAR}, {-FAR, -FAR, -FAR}, first, count, 0};
    Vec low = node.low, high = node.high;
    for (int i = first; i < first + count; i++) {
        node.low = lowest(node.low, shapes_[i].low());
        node.high = highest(node.high, shapes_[i].high());
        const Vec middle = (shapes_[i].low() + shapes_[i].high()) / 2;
        low = lowest(low, middle);
        high = highest(high, middle);
    }
    nodes_.push_back(node);
    if (count <= 4) return me;
    // いちばん長い向きで、真ん中の 1 個を境に分ける
    const Vec size = high - low;
    const int axis = size.x > size.y && size.x > size.z ? 0 : size.y > size.z ? 1 : 2;
    const int half = count / 2;
    std::nth_element(shapes_.begin() + first, shapes_.begin() + first + half, shapes_.begin() + first + count, [axis](const Shape& a, const Shape& b) { return (a.low() + a.high())[axis] < (b.low() + b.high())[axis]; });
    nodes_[me].count = 0;
    split(first, half);
    nodes_[me].right = split(first + half, count - half);
    return me;
}

bool Tree::meet(const Ray& ray, double near, Hit& hit) const {
    if (nodes_.empty()) return false;
    const Vec inverse{1 / ray.to.x, 1 / ray.to.y, 1 / ray.to.z};
    // 近いほうの箱から見ると、遠いほうは見ずに済むことが多い
    const auto enter = [&](const Node& node) {
        double from = near, to = hit.t;
        for (int i = 0; i < 3; i++) {
            double a = (node.low[i] - ray.from[i]) * inverse[i], b = (node.high[i] - ray.from[i]) * inverse[i];
            if (a > b) std::swap(a, b);
            // NaN（面の上を平行に進む）なら、狭めない
            if (a > from) from = a;
            if (b < to) to = b;
        }
        return from <= to ? from : FAR;
    };
    bool found = false;
    int waiting[64], top = 0;
    waiting[top++] = 0;
    while (top > 0) {
        const int index = waiting[--top];
        const Node& node = nodes_[index];
        if (enter(node) == FAR) continue;
        if (node.count > 0) {
            for (int i = node.first; i < node.first + node.count; i++) found |= shapes_[i].meet(ray, near, hit);
            continue;
        }
        const int left = index + 1, right = node.right;
        const bool left_first = enter(nodes_[left]) <= enter(nodes_[right]);
        waiting[top++] = left_first ? right : left;
        waiting[top++] = left_first ? left : right;
    }
    return found;
}
