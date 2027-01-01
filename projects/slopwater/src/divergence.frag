#version 300 es
// わき出している量。水は縮まないので、0 でないといけない
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
uniform sampler2D flow;
uniform vec2 cell;
void main() {
  // 右と上の外側は、壁なので 0。川の出口のマスは、押し合いのほうで 0 に決めている
  vec2 here = texture(flow, uv).xy;
  float r = uv.x + cell.x > 1.0 ? 0.0 : texture(flow, uv + vec2(cell.x, 0.0)).x;
  float u = uv.y + cell.y > 1.0 ? 0.0 : texture(flow, uv + vec2(0.0, cell.y)).y;
  color = vec4(r - here.x + u - here.y, 0.0, 0.0, 0.0);
}
