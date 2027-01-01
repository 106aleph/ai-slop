#include "slop8.h"
#include <string.h>

#define BIG 80 /* 大きい数字の場所 */

static const uint8_t FONT[80] = {
    0xf0, 0x90, 0x90, 0x90, 0xf0, 0x20, 0x60, 0x20, 0x20, 0x70, 0xf0, 0x10, 0xf0, 0x80, 0xf0, 0xf0, 0x10, 0xf0, 0x10, 0xf0,
    0x90, 0x90, 0xf0, 0x10, 0x10, 0xf0, 0x80, 0xf0, 0x10, 0xf0, 0xf0, 0x80, 0xf0, 0x90, 0xf0, 0xf0, 0x10, 0x20, 0x40, 0x40,
    0xf0, 0x90, 0xf0, 0x90, 0xf0, 0xf0, 0x90, 0xf0, 0x10, 0xf0, 0xf0, 0x90, 0xf0, 0x90, 0x90, 0xe0, 0x90, 0xe0, 0x90, 0xe0,
    0xf0, 0x80, 0x80, 0x80, 0xf0, 0xe0, 0x90, 0x90, 0x90, 0xe0, 0xf0, 0x80, 0xf0, 0x80, 0xf0, 0xf0, 0x80, 0xf0, 0x80, 0x80,
};

bool cpu_load(struct cpu *c, const uint8_t *rom, size_t size, uint32_t seed) {
    *c = (struct cpu){.pc = START, .waiting = -1, .held = -1, .dice = seed ? seed : 1, .changed = true};
    memcpy(c->memory, FONT, sizeof FONT);
    /* 大きい数字は、小さい数字を 2 倍にして作る */
    for (unsigned k = 0; k < sizeof FONT; k++) {
        uint8_t wide = 0;
        for (unsigned bit = 0; bit < 4; bit++) if (FONT[k] >> (4 + bit) & 1) wide = (uint8_t)(wide | 3u << bit * 2);
        c->memory[BIG + k * 2] = c->memory[BIG + k * 2 + 1] = wide;
    }
    if (!size || size > MEMORY - START) return false;
    memcpy(c->memory + START, rom, size);
    return true;
}

void cpu_tick(struct cpu *c) {
    if (c->delay) c->delay--;
    if (c->sound) c->sound--;
}

static bool stop(struct cpu *c, const char *why) {
    c->trouble = why;
    return false;
}

static void draw(struct cpu *c, unsigned x, unsigned y, unsigned n) {
    /* 始まりの場所は回り込み、はみ出した分は切れる */
    const unsigned wide = c->big ? WIDE : WIDE / 2, tall = c->big ? TALL : TALL / 2;
    const unsigned left = c->v[x] % wide, top = c->v[y] % tall;
    /* 高さ 0 は、16×16 の絵 */
    const unsigned across = n ? 8 : 16, down = n ? n : 16;
    c->v[15] = 0;
    for (unsigned row = 0; row < down && top + row < tall; row++) {
        const unsigned at = c->i + row * (across / 8);
        const unsigned bits = (unsigned)c->memory[at % MEMORY] << 8 | c->memory[(at + 1) % MEMORY];
        for (unsigned col = 0; col < across && left + col < wide; col++) {
            if (!(bits >> (15 - col) & 1)) continue;
            uint8_t *dot = &c->screen[top + row][left + col];
            c->v[15] |= *dot;
            *dot ^= 1;
        }
    }
    c->changed = true;
}

/* 画面をずらす。空いたところは消える */
static void scroll(struct cpu *c, int right, int down) {
    const int wide = c->big ? WIDE : WIDE / 2, tall = c->big ? TALL : TALL / 2;
    static uint8_t old[TALL][WIDE];
    memcpy(old, c->screen, sizeof old);
    for (int y = 0; y < tall; y++) for (int x = 0; x < wide; x++) {
        const int fx = x - right, fy = y - down;
        c->screen[y][x] = fx >= 0 && fx < wide && fy >= 0 ? old[fy][fx] : 0;
    }
    c->changed = true;
}

static bool calculate(struct cpu *c, unsigned x, unsigned y, unsigned n) {
    const uint8_t a = c->v[x], b = c->v[y];
    uint8_t flag = 0;
    switch (n) {
    case 0: c->v[x] = b; return true;
    /* 昔の機械では、この 3 つのあとで VF が 0 になる */
    case 1: c->v[x] = a | b; break;
    case 2: c->v[x] = a & b; break;
    case 3: c->v[x] = a ^ b; break;
    case 4: c->v[x] = (uint8_t)(a + b); flag = a + b > 255; break;
    case 5: c->v[x] = (uint8_t)(a - b); flag = a >= b; break;
    case 6: c->v[x] = (uint8_t)(b >> 1); flag = b & 1; break;
    case 7: c->v[x] = (uint8_t)(b - a); flag = b >= a; break;
    case 14: c->v[x] = (uint8_t)(b << 1); flag = b >> 7; break;
    default: return stop(c, "知らない計算です");
    }
    /* VF が行き先でも、最後に残るのは旗のほう */
    c->v[15] = flag;
    return true;
}

static bool other(struct cpu *c, unsigned x, unsigned nn) {
    switch (nn) {
    case 0x07: c->v[x] = c->delay; return true;
    case 0x0a: c->waiting = (int)x; c->held = -1; return true;
    case 0x15: c->delay = c->v[x]; return true;
    case 0x18: c->sound = c->v[x]; return true;
    case 0x1e: c->i = (uint16_t)((c->i + c->v[x]) % MEMORY); return true;
    case 0x29: c->i = (uint16_t)((c->v[x] & 15) * 5); return true;
    case 0x30: c->i = (uint16_t)(BIG + (c->v[x] & 15) * 10); return true;
    case 0x75: memcpy(c->kept, c->v, x + 1); return true;
    case 0x85: memcpy(c->v, c->kept, x + 1); return true;
    case 0x33:
        c->memory[c->i % MEMORY] = c->v[x] / 100;
        c->memory[(c->i + 1) % MEMORY] = c->v[x] / 10 % 10;
        c->memory[(c->i + 2) % MEMORY] = c->v[x] % 10;
        return true;
    case 0x55:
    case 0x65:
        for (unsigned k = 0; k <= x; k++, c->i = (uint16_t)((c->i + 1) % MEMORY)) {
            if (nn == 0x55) c->memory[c->i] = c->v[k];
            else c->v[k] = c->memory[c->i];
        }
        return true;
    }
    return stop(c, "知らない命令です");
}

bool cpu_step(struct cpu *c) {
    if (c->waiting >= 0) {
        /* 押して、離したところで進む */
        if (c->held < 0) {
            for (int k = 0; k < 16; k++) if (c->keys >> k & 1) c->held = k;
        } else if (!(c->keys >> c->held & 1)) {
            c->v[c->waiting] = (uint8_t)c->held;
            c->waiting = -1;
        }
        return true;
    }
    if (c->pc + 1 >= MEMORY) return stop(c, "メモリーの外に出ました");
    const unsigned op = (unsigned)c->memory[c->pc] << 8 | c->memory[c->pc + 1];
    const unsigned x = op >> 8 & 15, y = op >> 4 & 15, n = op & 15, nn = op & 255, nnn = op & 0xfff;
    c->pc = (uint16_t)(c->pc + 2);
    bool skip = false;
    switch (op >> 12) {
    case 0:
        if (op == 0x00e0 || op == 0x00fe || op == 0x00ff) {
            if (op != 0x00e0) c->big = op == 0x00ff;
            memset(c->screen, 0, sizeof c->screen);
            c->changed = true;
        } else if (op == 0x00ee) {
            if (!c->sp) return stop(c, "呼ばれていないのに戻ろうとしました");
            c->pc = c->stack[--c->sp];
        } else if (op >> 4 == 0x00c) scroll(c, 0, (int)n);
        else if (op == 0x00fb || op == 0x00fc) scroll(c, op == 0x00fb ? 4 : -4, 0);
        else if (op == 0x00fd) return stop(c, NULL);
        else return stop(c, "知らない命令です");
        break;
    case 1:
        if (nnn == c->pc - 2u) return stop(c, NULL); /* 自分に飛ぶのは「終わり」の合図 */
        c->pc = (uint16_t)nnn;
        break;
    case 2:
        if (c->sp == 16) return stop(c, "呼び出しが深すぎます");
        c->stack[c->sp++] = c->pc;
        c->pc = (uint16_t)nnn;
        break;
    case 3: skip = c->v[x] == nn; break;
    case 4: skip = c->v[x] != nn; break;
    case 5: if (n) return stop(c, "知らない命令です"); skip = c->v[x] == c->v[y]; break;
    case 6: c->v[x] = (uint8_t)nn; break;
    case 7: c->v[x] = (uint8_t)(c->v[x] + nn); break;
    case 8: return calculate(c, x, y, n);
    case 9: if (n) return stop(c, "知らない命令です"); skip = c->v[x] != c->v[y]; break;
    case 10: c->i = (uint16_t)nnn; break;
    case 11: c->pc = (uint16_t)((nnn + c->v[0]) % MEMORY); break;
    case 12:
        c->dice ^= c->dice << 13;
        c->dice ^= c->dice >> 17;
        c->dice ^= c->dice << 5;
        c->v[x] = (uint8_t)(c->dice >> 11 & nn);
        break;
    case 13: draw(c, x, y, n); break;
    case 14:
        if (nn != 0x9e && nn != 0xa1) return stop(c, "知らない命令です");
        skip = (c->keys >> (c->v[x] & 15) & 1) == (nn == 0x9e);
        break;
    default: return other(c, x, nn);
    }
    if (skip) c->pc = (uint16_t)(c->pc + 2);
    return true;
}
