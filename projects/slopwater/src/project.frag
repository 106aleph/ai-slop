#version 300 es
// 押し合いの分だけ流れを直して、縮まない流れにする
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
uniform sampler2D flow, push, wall;
uniform vec2 cell;
uniform float river;
void main() {
  vec2 v = texture(flow, uv).xy, x = vec2(cell.x, 0.0), y = vec2(0.0, cell.y);
  float here = texture(push, uv).r;
  bool stone = texture(wall, uv).r > 0.5;
  if (stone || texture(wall, uv - x).r > 0.5) v.x = 0.0;
  else if (uv.x > cell.x) v.x -= here - texture(push, uv - x).r;
  else if (river <= 0.0) v.x = 0.0;
  if (stone || texture(wall, uv - y).r > 0.5 || uv.y < cell.y) v.y = 0.0;
  else v.y -= here - texture(push, uv - y).r;
  color = vec4(v, 0.0, 0.0);
}
