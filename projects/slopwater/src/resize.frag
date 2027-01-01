#version 300 es
// 細かさを変えて写す。粗くするときは 4 マス分を足すので、times を 4 にする
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
uniform sampler2D what;
uniform float times;
void main() { color = texture(what, uv) * times; }
