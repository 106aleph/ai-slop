#version 300 es
// 渦を少し強め、温かいところを持ち上げ、川なら左から押し、壁では止める
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
uniform sampler2D flow, spin, ink, wall;
uniform vec2 cell;
uniform float dt, swirl, lift, river, time;
float around(vec2 p) { return abs(texture(spin, p).r); }
void main() {
  vec2 v = texture(flow, uv).xy, x = vec2(cell.x, 0.0), y = vec2(0.0, cell.y);
  vec2 slope = vec2(around(uv + x) - around(uv - x), around(uv + y) - around(uv - y));
  slope /= length(slope) + 1e-2;
  v += dt * swirl * texture(spin, uv).r * vec2(slope.y, -slope.x);
  v.y += dt * lift * 0.5 * (texture(ink, uv).a + texture(ink, uv - y).a);
  // まっすぐすぎると、渦がいつまでも始まらない
  if (river > 0.0 && uv.x < 2.0 * cell.x) v = vec2(river, river * 0.1 * sin(time * 2.1 + uv.y * 9.0));
  bool stone = texture(wall, uv).r > 0.5;
  if (stone || texture(wall, uv - x).r > 0.5 || (river <= 0.0 && uv.x < cell.x)) v.x = 0.0;
  if (stone || texture(wall, uv - y).r > 0.5 || uv.y < cell.y) v.y = 0.0;
  color = vec4(clamp(v, -900.0, 900.0), 0.0, 0.0);
}
