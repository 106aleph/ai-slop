#version 300 es
// 書いた言葉の形に、インクを置く
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
uniform sampler2D what, shape;
uniform vec4 add;
void main() { color = texture(what, uv) + add * texture(shape, vec2(uv.x, 1.0 - uv.y)).a; }
