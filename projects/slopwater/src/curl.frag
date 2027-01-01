#version 300 es
// どれだけ回っているか。マスの左下の角で見る
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
uniform sampler2D flow;
uniform vec2 cell;
void main() {
  vec2 here = texture(flow, uv).xy;
  color = vec4(here.y - texture(flow, uv - vec2(cell.x, 0.0)).y - here.x + texture(flow, uv - vec2(0.0, cell.y)).x, 0.0, 0.0, 0.0);
}
