#version 300 es
// 岩を置く、どける
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
uniform sampler2D wall;
uniform vec2 a, b;
uniform float aspect, radius, put;
void main() {
  vec2 p = (uv - a) * vec2(aspect, 1.0), d = (b - a) * vec2(aspect, 1.0);
  vec2 off = p - d * clamp(dot(p, d) / max(dot(d, d), 1e-8), 0.0, 1.0);
  float before = texture(wall, uv).r;
  color = vec4(length(off) < radius ? put : before, 0.0, 0.0, 1.0);
}
