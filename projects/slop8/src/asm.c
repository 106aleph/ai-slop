/* アセンブラー。2 回読む。1 回目で名札の場所を決めて、2 回目で機械語にする。
 *
 *   名札:            今の場所に名前を付ける
 *   名前 = 12        数に名前を付ける
 *   ld v0, 名前      命令。; から後ろは注釈
 *   db 1, 0b1010     そのままのバイト
 *   gfx ..####..     絵を、点のまま書く。# が光るところ */
#include "slop8.h"
#include <ctype.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define NAMES 1024
#define LONG 64

struct name { char text[LONG]; long value; };
struct work {
    struct name names[NAMES];
    size_t count;
    uint8_t *out;
    size_t at, room;
    int line, pass;
    struct bad *bad;
};

static bool fail(struct work *w, const char *format, ...) {
    va_list args;
    va_start(args, format);
    w->bad->line = w->line;
    vsnprintf(w->bad->why, sizeof w->bad->why, format, args);
    va_end(args);
    return false;
}

static struct name *find(struct work *w, const char *text) {
    for (size_t i = 0; i < w->count; i++) if (!strcmp(w->names[i].text, text)) return &w->names[i];
    return NULL;
}

static bool define(struct work *w, const char *text, long value) {
    if (w->pass == 2) return true;
    if (find(w, text)) return fail(w, "%s は、もう使っています", text);
    if (w->count == NAMES) return fail(w, "名前が多すぎます");
    snprintf(w->names[w->count].text, LONG, "%s", text);
    w->names[w->count++].value = value;
    return true;
}

static bool byte(struct work *w, long value) {
    if (value < -128 || value > 255) return fail(w, "%ld は 1 バイトに入りません", value);
    if (w->at >= w->room) return fail(w, "大きすぎて入りません");
    w->out[w->at++] = (uint8_t)value;
    return true;
}
static bool word(struct work *w, unsigned op) { return byte(w, op >> 8 & 255) && byte(w, op & 255); }

static char *trim(char *s) {
    while (isspace((unsigned char)*s)) s++;
    size_t n = strlen(s);
    while (n && isspace((unsigned char)s[n - 1])) s[--n] = 0;
    return s;
}

/* 数、名前、それを + と - でつないだもの */
static bool value(struct work *w, const char *text, long low, long high, long *out) {
    long total = 0;
    int sign = 1;
    const char *at = text;
    if (!*at) return fail(w, "値がありません");
    for (;;) {
        while (isspace((unsigned char)*at)) at++;
        if (*at == '-') { sign = -sign; at++; continue; }
        char part[LONG];
        const size_t n = strcspn(at, "+- \t");
        if (!n || n >= LONG) return fail(w, "%s は読めません", text);
        memcpy(part, at, n);
        part[n] = 0;
        at += n;
        long one = 0;
        if (isdigit((unsigned char)*part)) {
            char *end;
            const bool binary = part[0] == '0' && (part[1] == 'b' || part[1] == 'B');
            one = binary ? strtol(part + 2, &end, 2) : strtol(part, &end, part[1] == 'x' || part[1] == 'X' ? 16 : 10);
            if (*end || (binary && end == part + 2)) return fail(w, "%s は数ではありません", part);
        } else {
            const struct name *known = find(w, part);
            /* 1 回目では、後ろに出てくる名札をまだ知らない */
            if (!known && w->pass == 2) return fail(w, "%s という名前はありません", part);
            one = known ? known->value : 0;
        }
        total += sign * one;
        while (isspace((unsigned char)*at)) at++;
        if (!*at) break;
        sign = *at++ == '-' ? -1 : 1;
    }
    if (w->pass == 2 && (total < low || total > high)) return fail(w, "%s は %ld から %ld までです（%ld でした）", text, low, high, total);
    *out = total;
    return true;
}

static int reg(const char *s) {
    if ((s[0] != 'v' && s[0] != 'V') || !isxdigit((unsigned char)s[1]) || s[2]) return -1;
    return (int)strtol(s + 1, NULL, 16);
}

static bool instruction(struct work *w, const char *op, char **arg, int count) {
    const int x = count > 0 ? reg(arg[0]) : -1, y = count > 1 ? reg(arg[1]) : -1;
    const unsigned ux = (unsigned)(x < 0 ? 0 : x), uy = (unsigned)(y < 0 ? 0 : y);
    long n = 0;
    #define IS(text, args) (!strcmp(op, text) && count == (args))
    if (IS("cls", 0)) return word(w, 0x00e0);
    if (IS("ret", 0)) return word(w, 0x00ee);
    if (IS("scr", 0)) return word(w, 0x00fb);
    if (IS("scl", 0)) return word(w, 0x00fc);
    if (IS("exit", 0)) return word(w, 0x00fd);
    if (IS("low", 0)) return word(w, 0x00fe);
    if (IS("high", 0)) return word(w, 0x00ff);
    if (IS("scd", 1)) return value(w, arg[0], 0, 15, &n) && word(w, 0x00c0u | (unsigned)n);
    if (IS("jp", 1)) return value(w, arg[0], 0, 0xfff, &n) && word(w, 0x1000u | (unsigned)n);
    if (IS("jp", 2) && x == 0) return value(w, arg[1], 0, 0xfff, &n) && word(w, 0xb000u | (unsigned)n);
    if (IS("call", 1)) return value(w, arg[0], 0, 0xfff, &n) && word(w, 0x2000u | (unsigned)n);
    if ((IS("se", 2) || IS("sne", 2)) && x >= 0) {
        const bool same = op[1] == 'e';
        if (y >= 0) return word(w, (same ? 0x5000u : 0x9000u) | ux << 8 | uy << 4);
        return value(w, arg[1], -128, 255, &n) && word(w, (same ? 0x3000u : 0x4000u) | ux << 8 | ((unsigned)n & 255));
    }
    if (IS("rnd", 2) && x >= 0) return value(w, arg[1], 0, 255, &n) && word(w, 0xc000u | ux << 8 | (unsigned)n);
    if (IS("drw", 3) && x >= 0 && y >= 0) return value(w, arg[2], 0, 15, &n) && word(w, 0xd000u | ux << 8 | uy << 4 | (unsigned)n);
    if (IS("skp", 1) && x >= 0) return word(w, 0xe09eu | ux << 8);
    if (IS("sknp", 1) && x >= 0) return word(w, 0xe0a1u | ux << 8);
    if (IS("ld", 2)) {
        static const struct { const char *a, *b; unsigned op; } SPECIAL[] = {
            {NULL, "dt", 0xf007}, {NULL, "k", 0xf00a}, {"dt", NULL, 0xf015}, {"st", NULL, 0xf018}, {"f", NULL, 0xf029}, {"hf", NULL, 0xf030}, {"r", NULL, 0xf075}, {NULL, "r", 0xf085}, {"b", NULL, 0xf033}, {"[i]", NULL, 0xf055}, {NULL, "[i]", 0xf065},
        };
        if (!strcmp(arg[0], "i")) return value(w, arg[1], 0, 0xfff, &n) && word(w, 0xa000u | (unsigned)n);
        for (size_t k = 0; k < sizeof SPECIAL / sizeof *SPECIAL; k++) {
            if (SPECIAL[k].a && y >= 0 && !strcmp(arg[0], SPECIAL[k].a)) return word(w, SPECIAL[k].op | uy << 8);
            if (SPECIAL[k].b && x >= 0 && !strcmp(arg[1], SPECIAL[k].b)) return word(w, SPECIAL[k].op | ux << 8);
        }
        if (x >= 0 && y < 0) return value(w, arg[1], -128, 255, &n) && word(w, 0x6000u | ux << 8 | ((unsigned)n & 255));
    }
    if (IS("add", 2)) {
        if (!strcmp(arg[0], "i") && y >= 0) return word(w, 0xf01eu | uy << 8);
        if (x >= 0 && y < 0) return value(w, arg[1], -128, 255, &n) && word(w, 0x7000u | ux << 8 | ((unsigned)n & 255));
    }
    static const struct { const char *text; unsigned n; } MATH[] = {{"ld", 0}, {"or", 1}, {"and", 2}, {"xor", 3}, {"add", 4}, {"sub", 5}, {"shr", 6}, {"subn", 7}, {"shl", 14}};
    for (size_t k = 0; k < sizeof MATH / sizeof *MATH; k++) {
        const bool shift = MATH[k].n == 6 || MATH[k].n == 14;
        if (strcmp(op, MATH[k].text) || x < 0) continue;
        if (count == 2 && y >= 0) return word(w, 0x8000u | ux << 8 | uy << 4 | MATH[k].n);
        if (count == 1 && shift) return word(w, 0x8000u | ux << 8 | ux << 4 | MATH[k].n);
    }
    return fail(w, "%s は、その書き方では使えません", op);
}

static bool line(struct work *w, char *text) {
    text[strcspn(text, ";")] = 0;
    text = trim(text);
    char *mark = strchr(text, ':');
    if (mark) {
        *mark = 0;
        char *name = trim(text);
        if (!*name || strpbrk(name, " \t,") || reg(name) >= 0 || strlen(name) >= LONG || isdigit((unsigned char)*name)) return fail(w, "「%s」は名前に使えません", name);
        if (!define(w, name, (long)(START + w->at))) return false;
        text = trim(mark + 1);
    }
    if (!*text) return true;
    char *equal = strchr(text, '=');
    if (equal) {
        *equal = 0;
        long n;
        char *name = trim(text);
        if (!*name || strpbrk(name, " \t,") || reg(name) >= 0 || strlen(name) >= LONG) return fail(w, "「%s」は名前に使えません", name);
        return value(w, trim(equal + 1), -4096, 4095, &n) && define(w, name, n);
    }
    char *rest = text + strcspn(text, " \t");
    if (*rest) *rest++ = 0;
    for (char *c = text; *c; c++) *c = (char)tolower((unsigned char)*c);
    rest = trim(rest);
    if (!strcmp(text, "gfx")) {
        const size_t dots = strspn(rest, "#.");
        if (!dots || dots % 8 || rest[dots]) return fail(w, "gfx の絵は、# と . を 8 の倍数だけ並べます");
        for (size_t i = 0; i < dots; i += 8) {
            long bits = 0;
            for (size_t k = 0; k < 8; k++) bits = bits << 1 | (rest[i + k] == '#');
            if (!byte(w, bits)) return false;
        }
        return true;
    }
    const bool data = !strcmp(text, "db");
    char *arg[3];
    int count = 0;
    while (*rest) {
        char *comma = strchr(rest, ',');
        if (comma) *comma = 0;
        char *one = trim(rest);
        if (data) {
            long n;
            if (!value(w, one, -128, 255, &n) || !byte(w, w->pass == 1 ? 0 : n)) return false;
        } else if (count == 3) return fail(w, "%s に渡すものが多すぎます", text);
        else arg[count] = one;
        count++;
        if (!comma) break;
        rest = comma + 1;
        if (!*trim(rest)) return fail(w, ", の後ろに何もありません");
    }
    if (data) return count ? true : fail(w, "db の後ろに何もありません");
    return instruction(w, text, arg, count);
}

size_t assemble(const char *source, uint8_t *out, size_t room, struct bad *bad) {
    struct work *w = calloc(1, sizeof *w);
    if (!w) return 0;
    *w = (struct work){.out = out, .room = room, .bad = bad};
    bool ok = true;
    for (w->pass = 1; ok && w->pass <= 2; w->pass++) {
        w->at = 0;
        w->line = 0;
        for (const char *at = source; ok && *at;) {
            const size_t n = strcspn(at, "\n");
            char *copy = malloc(n + 1);
            if (!copy) { ok = false; break; }
            memcpy(copy, at, n);
            copy[n] = 0;
            w->line++;
            ok = line(w, copy);
            free(copy);
            at += n + (at[n] == '\n');
        }
    }
    size_t size = ok ? w->at : 0;
    if (ok && !size) fail(w, "命令が 1 つもありません");
    free(w);
    return size;
}
