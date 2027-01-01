#version 300 es
// 流れが、流れに乗って運ばれてくる
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
uniform sampler2D flow;
uniform vec2 cell;
uniform float dt, keep;
vec2 speed(vec2 p) { return vec2(texture(flow, p + vec2(0.5 * cell.x, 0.0)).x, texture(flow, p + vec2(0.0, 0.5 * cell.y)).y) * cell; }
vec2 back(vec2 p) { return p - dt * speed(p - 0.5 * dt * speed(p)); }
void main() {
  // 横の速さは左の辺、縦の速さは下の辺にある。たどる始まりも、そこから
  float x = texture(flow, back(uv - vec2(0.5 * cell.x, 0.0)) + vec2(0.5 * cell.x, 0.0)).x;
  float y = texture(flow, back(uv - vec2(0.0, 0.5 * cell.y)) + vec2(0.0, 0.5 * cell.y)).y;
  color = vec4(vec2(x, y) * pow(keep, dt), 0.0, 0.0);
}
