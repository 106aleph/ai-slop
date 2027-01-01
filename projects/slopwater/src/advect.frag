#version 300 es
// 流れに乗って、運ばれてくる。少し前にどこにいたかを逆にたどる
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
uniform sampler2D flow, what, wall;
uniform vec2 cell; // 1 マスの大きさ
uniform float dt, keep; // keep: 1 秒後に残る割合
// 速さは、マスの左の辺（横）と、下の辺（縦）で持っている
vec2 speed(vec2 p) { return vec2(texture(flow, p + vec2(0.5 * cell.x, 0.0)).x, texture(flow, p + vec2(0.0, 0.5 * cell.y)).y) * cell; }
void main() {
  if (texture(wall, uv).r > 0.5) { color = vec4(0.0); return; }
  // 途中の流れも見ると、渦がつぶれにくい
  color = texture(what, uv - dt * speed(uv - 0.5 * dt * speed(uv))) * pow(keep, dt);
}
