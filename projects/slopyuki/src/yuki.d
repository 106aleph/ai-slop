/// 雪の結晶を育てる。六角のマスに水気を配って、氷にとなり合うマスだけを凍らせる
module yuki;

enum R = 170, S = 2 * R + 1, N = S * S; /// まん中から端まで、R マス
enum P = 720; /// 絵の大きさ

__gshared float[N] wet = 0, next = 0; /// 水気。1 をこえたら氷
__gshared int[N] born; /// 凍った時刻。0 は、まだ空気
__gshared ubyte[N] near; /// 氷にとなり合っているか
__gshared uint[P * P] paper;
__gshared int clock, reach, ice; /// 時刻、いちばん遠い氷までの遠さ、氷の数
__gshared float air = 0, grow = 0; /// まわりの水気と、氷にとなり合うだけで付く量

/// 横 q、ななめ r。六角のとなりは、この 6 つ
static immutable int[6] side = [1, -1, S, -S, S - 1, 1 - S];
int at(int q, int r) { return (r + R) * S + q + R; }
int far(int q, int r) { const a = q < 0 ? -q : q, b = r < 0 ? -r : r, c = q + r < 0 ? -q - r : q + r; return a > b ? (a > c ? a : c) : (b > c ? b : c); }

extern (C):

/// 温度（0 から -30 度）と、湿り気（0 から 1）。中谷宇吉郎の図を、だいたいでまねる
export void weather(float cold, float damp)
{
    // -15 度のあたりで、いちばん枝が出やすい
    float edge = (cold + 15) / 9; edge = edge * edge; if (edge > 1) edge = 1;
    const branch = (1 - edge) * (0.25f + 0.75f * damp);
    air = 0.36f + 0.26f * damp;
    // 付く量は、0.05 から 0.0004 まで、けた違いに変える
    grow = 0.05f; for (float k = 0; k < branch * 7; k += 0.05f) grow *= 0.966f;
}

export void start()
{
    foreach (i; 0 .. N) { wet[i] = air; born[i] = 0; near[i] = 0; }
    clock = 1; reach = 0; ice = 0;
    freeze(at(0, 0));
}

private void freeze(int i)
{
    if (wet[i] < 1) wet[i] = 1;
    born[i] = clock; near[i] = 1; ice++;
    foreach (d; side) near[i + d] = 1;
    const far = far(i % S - R, i / S - R);
    if (far > reach) reach = far;
}

/// 1 回分、育てる。端まで来たら 0
export int step()
{
    if (reach >= R - 12) return 0;
    clock++;
    // 氷からはなれたところでだけ、水気が広がる。氷のとなりは、つかまえてはなさない
    const edge = reach + 60 > R - 2 ? R - 2 : reach + 60;
    foreach (r; -edge .. edge + 1)
    {
        const from = r < 0 ? -edge - r : -edge, to = r < 0 ? edge : edge - r;
        foreach (q; from .. to + 1)
        {
            const i = at(q, r);
            float sum = 0;
            foreach (d; side) if (!near[i + d]) sum += wet[i + d];
            const mine = near[i] ? 0 : wet[i];
            next[i] = (near[i] ? wet[i] + grow : 0) + mine + 0.5f * (sum / 6 - mine);
        }
    }
    foreach (r; -edge .. edge + 1)
    {
        const from = r < 0 ? -edge - r : -edge, to = r < 0 ? edge : edge - r;
        foreach (q; from .. to + 1)
        {
            const i = at(q, r), d = far(q, r);
            // 外の空気は、いつも同じ湿り気
            wet[i] = d == edge ? air : next[i];
        }
    }
    foreach (r; -edge .. edge + 1) foreach (q; (r < 0 ? -edge - r : -edge) .. (r < 0 ? edge : edge - r) + 1)
    {
        const i = at(q, r);
        if (!born[i] && near[i] && wet[i] >= 1) freeze(i);
    }
    return 1;
}

/// 息をかける。絵の上の場所と、広さ
export void breathe(float x, float y, float wide)
{
    float fq, fr; place(x, y, fq, fr);
    foreach (r; -R + 1 .. R) foreach (q; -R + 1 .. R)
    {
        if (far(q, r) > R - 1 || far(q, r) < 3) continue;
        const a = q - fq, b = r - fr;
        if (a * a + b * b + a * b > wide * wide) continue;
        const i = at(q, r);
        if (born[i]) { born[i] = 0; ice--; }
        wet[i] = air * 0.3f;
    }
    foreach (i; 0 .. N) near[i] = born[i] != 0;
    reach = 0;
    foreach (r; -R + 1 .. R) foreach (q; -R + 1 .. R) if (far(q, r) < R && born[at(q, r)])
    {
        foreach (d; side) near[at(q, r) + d] = 1;
        if (far(q, r) > reach) reach = far(q, r);
    }
}

export int width() { return P; }
export int grown() { return reach * 100 / (R - 12); }
export int count() { return ice; }
/// 六角形いっぱいに凍ったときを 100 として、どれだけうまっているか
export int filled() { return reach ? cast(int)(ice * 100L / (3 * reach * (reach + 1) + 1)) : 100; }

private void place(float x, float y, out float q, out float r)
{
    enum float Z = (2 * R - 20) / cast(float) P;
    const px = (x - P / 2) * Z, py = (y - P / 2) * Z;
    r = py * 1.1547005f; q = px - r * 0.5f;
}

private float height(int i) { return born[i] ? 0.55f + (wet[i] > 2.4f ? 2.4f : wet[i]) * 0.3f : near[i] ? (wet[i] > 1 ? 1 : wet[i]) * 0.3f : 0; }

/// 絵にする。左上から光を当てる
export uint* paint()
{
    foreach (y; 0 .. P) foreach (x; 0 .. P)
    {
        float fq, fr; place(x, y, fq, fr);
        const int q = floor(fq), r = floor(fr);
        uint color = 0xff5d402b;
        if (far(q, r) < R - 2)
        {
            // 3 つの六角の間を、なめらかにつなぐ
            const a = fq - q, b = fr - r; const i = at(q, r);
            const h1 = height(i + 1), h2 = height(i + S);
            float h, gx, gy;
            if (a + b < 1) { const h0 = height(i); h = h0 + (h1 - h0) * a + (h2 - h0) * b; gx = h1 - h0; gy = (h2 - h0) * 1.1547f - gx * 0.577f; }
            else { const h3 = height(i + S + 1); h = h3 + (h2 - h3) * (1 - a) + (h1 - h3) * (1 - b); gx = h3 - h2; gy = (h3 - h1) * 1.1547f - gx * 0.577f; }
            const age = born[i] ? born[i] : clock;
            // 育ち方が変わるたびに、うすい輪が残る
            const wave = (age % 60) / 30f, ring = (wave < 1 ? wave : 2 - wave) * 0.13f;
            float light = (h - 0.35f) * 2.6f; if (light < 0) light = 0; if (light > 1) light = 1;
            float glow = 0.45f + ring + (gx + gy) * 1.3f + (h - 0.85f) * 0.6f; if (glow < 0.2f) glow = 0.2f; if (glow > 1) glow = 1;
            float damp = near[i] ? 0 : wet[i] / air * 0.05f; if (damp > 0.06f) damp = 0.06f;
            color = mix(28 + damp * 300, 47 + damp * 340, 74 + damp * 380, 70 + 185 * glow, 125 + 130 * glow, 180 + 75 * glow, light);
        }
        paper[y * P + x] = color;
    }
    return paper.ptr;
}

private int floor(float v) { const i = cast(int) v; return v < i ? i - 1 : i; }
private uint mix(float r0, float g0, float b0, float r1, float g1, float b1, float t)
{
    static uint one(float a, float b, float t) { const v = a + (b - a) * t; return v > 255 ? 255 : cast(uint) v; }
    return 0xff000000 | one(b0, b1, t) << 16 | one(g0, g1, t) << 8 | one(r0, r1, t);
}
