#version 300 es
// 見せるところ。インクは光を吸うので、重なるほど濃くなる
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
uniform sampler2D ink, flow, push, spin, wall;
uniform vec2 dot_size;
uniform int kind;
const vec3 PAPER = vec3(0.985, 0.975, 0.94);
vec3 ramp(float t) { return clamp(vec3(1.5 - abs(4.0 * t - 3.0), 1.5 - abs(4.0 * t - 2.0), 1.5 - abs(4.0 * t - 1.0)), 0.0, 1.0); }
vec3 both(float v) { return v > 0.0 ? mix(PAPER, vec3(0.85, 0.16, 0.16), min(1.0, v)) : mix(PAPER, vec3(0.1, 0.36, 0.78), min(1.0, -v)); }
void main() {
  vec3 seen;
  if (kind == 0) {
    vec4 here = texture(ink, uv);
    // 濃さの坂を、斜めの光で照らす。水に厚みがあるように見える
    float r = dot(texture(ink, uv + vec2(dot_size.x, 0.0)).rgb, vec3(1.0)), l = dot(texture(ink, uv - vec2(dot_size.x, 0.0)).rgb, vec3(1.0));
    float u = dot(texture(ink, uv + vec2(0.0, dot_size.y)).rgb, vec3(1.0)), d = dot(texture(ink, uv - vec2(0.0, dot_size.y)).rgb, vec3(1.0));
    float shade = clamp(1.0 + 0.55 * (l - r + d - u), 0.72, 1.28);
    seen = PAPER * exp(-max(here.rgb, 0.0)) * shade;
  } else if (kind == 1) seen = ramp(clamp(length(texture(flow, uv).xy) / 220.0, 0.0, 1.0));
  else if (kind == 2) seen = both(texture(spin, uv).r / 40.0);
  else seen = both(texture(push, uv).r / 90.0);
  float stone = texture(wall, uv).r;
  if (stone > 0.02) {
    float lit = texture(wall, uv + dot_size * vec2(3.0, -3.0)).r - texture(wall, uv + dot_size * vec2(-3.0, 3.0)).r;
    seen = mix(seen, vec3(0.24, 0.27, 0.34) + 0.22 * lit, smoothstep(0.35, 0.65, stone));
  }
  color = vec4(seen, 1.0);
}
