/// 端末で育てる。1 文字に、上下 2 つの点を詰めこむ
module main;

import yuki;
import std.stdio, std.conv, std.string;

version (unittest) {} else
int main(string[] args)
{
    float cold = -15, damp = 0.8;
    try { if (args.length > 1) cold = args[1].to!float; if (args.length > 2) damp = args[2].to!float / 100; }
    catch (ConvException) { stderr.writeln("使い方: slopyuki [温度。-15 など] [湿り気。0 から 100]"); return 2; }
    weather(cold, damp); start();
    foreach (k; 0 .. 20000) if (!step()) break;
    const seen = paint();
    enum Z = P / 72;
    for (int y = 0; y + Z < P; y += Z * 2)
    {
        string line;
        for (int x = 0; x < P; x += Z)
        {
            const a = seen[y * P + x], b = seen[(y + Z) * P + x];
            line ~= format("\x1b[38;2;%d;%d;%dm\x1b[48;2;%d;%d;%dm▀", a & 255, a >> 8 & 255, a >> 16 & 255, b & 255, b >> 8 & 255, b >> 16 & 255);
        }
        writeln(line, "\x1b[0m");
    }
    writefln("%s 度、湿り気 %d%%。うまりぐあい %d%%", cold, cast(int)(damp * 100), filled());
    return 0;
}
