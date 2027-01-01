/// 雪の決まりが、守られているか
module test;

import yuki;
import std.stdio;

private void grow(float cold, float damp, int steps = 20_000) { weather(cold, damp); start(); foreach (k; 0 .. steps) if (!step()) break; }

unittest // 6 つの枝は、同じ形になる。裏返しても同じ
{
    foreach (damp; [0.1f, 0.6f, 1f])
    {
        grow(-15, damp);
        foreach (r; -R + 1 .. R) foreach (q; -R + 1 .. R) if (far(q, r) < R)
        {
            assert(born[at(q, r)] == born[at(-r, q + r)], "60 度回すと、ちがう形");
            assert(born[at(q, r)] == born[at(q + r, -r)], "裏返すと、ちがう形");
        }
    }
}

unittest // -15 度の湿った空では枝に、はなれると板に近づく。乾いた空では、ゆっくり育つ
{
    grow(-15, 1); const branch = filled(), quick = clock;
    grow(-2, 1); assert(filled() > branch + 25);
    grow(-15, 0.1); assert(clock > quick * 2);
}

unittest // 氷は、とけない。息をかけたところだけ、とける
{
    weather(-12, 0.7); start(); int before = count();
    foreach (k; 0 .. 400) { step(); assert(count() >= before); before = count(); }
    breathe(P / 2 + 60, P / 2, 12); assert(count() < before);
    int made; foreach (one; born) made += one != 0; assert(made == count());
    breathe(P / 2, P / 2, 500); assert(count() > 0, "まん中の種は、残る");
    foreach (k; 0 .. 20_000) if (!step()) break; assert(grown() >= 100);
}

unittest // 途中で天気を変えても、水気がおかしな数にならない
{
    weather(-15, 0.9); start();
    foreach (k; 0 .. 3000) { if (k % 50 == 0) weather(-(k / 50 * 7 % 31), (k / 50 * 3 % 10) / 10f); if (!step()) break; }
    foreach (one; wet) assert(one >= 0 && one < 100);
}

void main() { writeln("雪の決まりは、全部守られています"); }
