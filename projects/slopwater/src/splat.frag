#version 300 es
// 指の通ったところに足す。前の場所から今の場所まで、線でつなぐ
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
uniform sampler2D what, wall;
uniform vec2 a, b;
uniform float aspect, radius;
uniform vec4 add;
uniform float limit;
void main() {
  vec2 p = (uv - a) * vec2(aspect, 1.0), d = (b - a) * vec2(aspect, 1.0);
  float along = clamp(dot(p, d) / max(dot(d, d), 1e-8), 0.0, 1.0);
  vec2 off = p - d * along;
  float much = exp(-dot(off, off) / (radius * radius)) * (1.0 - step(0.5, texture(wall, uv).r));
  color = clamp(texture(what, uv) + add * much, -limit, limit);
}
