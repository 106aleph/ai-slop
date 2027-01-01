#version 300 es
// 押し合いの強さ。まわりの平均に近づけるのを、何度もくり返す
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
uniform sampler2D push, leak, wall;
uniform vec2 cell;
uniform float river;
float here;
float at(vec2 p) { return any(lessThan(p, vec2(0.0))) || any(greaterThan(p, vec2(1.0))) || texture(wall, p).r > 0.5 ? here : texture(push, p).r; }
void main() {
  here = texture(push, uv).r;
  vec2 x = vec2(cell.x, 0.0), y = vec2(0.0, cell.y);
  float next = 0.25 * (at(uv - x) + at(uv + x) + at(uv - y) + at(uv + y) - texture(leak, uv).r);
  // 一気に寄せると、市松もように揺れ続ける。8 割だけ寄せる。川の出口は、だれも押し返さない
  color = vec4(river > 0.0 && uv.x + cell.x > 1.0 ? 0.0 : mix(here, next, 0.8), 0.0, 0.0, 0.0);
}
