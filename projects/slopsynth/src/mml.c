/* MML（ドレミを文字で書いたもの）を、音の並びにする。
 *
 * 声部は「A:」のように書き、声部ごとに時刻とテンポが進む。[ … ]3 はくり返し。 */
#include "synth.h"
#include <ctype.h>
#include <math.h>
#include <stdarg.h>
#include <stdlib.h>
#include <string.h>

#define TRACKS 26
#define DEEP 16
#define MOST_NOTES 1000000

struct track {
    bool used;
    double at, tempo, length; /* length は全音符を 1 とした長さ */
    int octave, transpose;
    double gate;
    struct note base;
    /* 前の音と & でつながっているか */
    bool tie;
    size_t last;
};

struct reader {
    const char *at;
    int line;
    struct trouble *trouble;
    struct song *song;
    long steps;
};

static bool fail(struct reader *r, const char *format, ...) {
    va_list args;
    va_start(args, format);
    r->trouble->line = r->line;
    vsnprintf(r->trouble->why, sizeof r->trouble->why, format, args);
    va_end(args);
    return false;
}

static void skip(struct reader *r) {
    for (;; r->at++) {
        if (*r->at == '#' && (r->at[1] == ' ' || r->at[1] == '#')) {
            while (*r->at && *r->at != '\n') r->at++;
        }
        if (*r->at == '\n') r->line++;
        if (!*r->at || !isspace((unsigned char)*r->at)) return;
    }
}

static bool number(struct reader *r, int *out) {
    if (!isdigit((unsigned char)*r->at)) return false;
    long n = 0;
    while (isdigit((unsigned char)*r->at)) {
        if (n < 1000000) n = n * 10 + (*r->at - '0');
        r->at++;
    }
    *out = (int)n;
    return true;
}

static bool ranged(struct reader *r, const char *what, int low, int high, int *out) {
    if (!number(r, out)) return fail(r, "%sの後ろに数がありません", what);
    if (*out < low || *out > high) return fail(r, "%s は %d から %d までです（%d でした）", what, low, high, *out);
    return true;
}

/* 4 や 8. や 4^16 のような長さ。なければ other */
static bool duration(struct reader *r, double other, double *out) {
    double total = 0;
    do {
        int n;
        double one = other;
        if (number(r, &n)) {
            if (n < 1 || n > 192) return fail(r, "長さは 1 から 192 までです（%d でした）", n);
            one = 1.0 / n;
        }
        double dot = one / 2;
        while (*r->at == '.') {
            one += dot;
            dot /= 2;
            r->at++;
        }
        total += one;
    } while (*r->at == '^' && r->at++);
    *out = total;
    return true;
}

static bool add(struct reader *r, struct track *t, double hertz, double length) {
    const double seconds = length * 240 / t->tempo;
    struct song *s = r->song;
    if (t->tie && hertz > 0 && fabs(s->notes[t->last].hertz - hertz) < 1e-9) {
        /* 同じ高さなら、鳴らし直さずに伸ばす */
        s->notes[t->last].length = t->at + seconds * t->gate - s->notes[t->last].start;
    } else if (hertz > 0) {
        if (s->count >= MOST_NOTES) return fail(r, "音が多すぎます");
        if (s->count == s->room) {
            const size_t room = s->room ? s->room * 2 : 256;
            struct note *more = realloc(s->notes, room * sizeof *more);
            if (!more) return fail(r, "メモリーが足りません");
            s->notes = more;
            s->room = room;
        }
        struct note n = t->base;
        n.start = t->at;
        n.length = seconds * t->gate;
        n.hertz = hertz;
        t->last = s->count;
        s->notes[s->count++] = n;
    }
    t->tie = false;
    t->at += seconds;
    if (t->at > 3600) return fail(r, "1 時間を超える曲は作れません");
    return true;
}

static bool command(struct reader *r, struct track *t) {
    static const int SCALE[] = {9, 11, 0, 2, 4, 5, 7}; /* a から g */
    static const char *const WAVE_NAMES = "qpntwsz";
    const char c = *r->at++;
    int n;
    double length;
    if (c >= 'a' && c <= 'g') {
        int key = SCALE[c - 'a'];
        for (; *r->at == '+' || *r->at == '#' || *r->at == '-'; r->at++) key += *r->at == '-' ? -1 : 1;
        if (!duration(r, t->length, &length)) return false;
        key += (t->octave - 4) * 12 + t->transpose - 9;
        const double hertz = 440 * pow(2, key / 12.0);
        if (hertz > RATE / 2.0) return fail(r, "高すぎて、音になりません");
        if (!add(r, t, hertz, length)) return false;
        if (*r->at == '&') {
            r->at++;
            t->tie = true;
            /* つなぐ音は、切れ目なく伸ばしておく */
            struct note *last = &r->song->notes[t->last];
            last->length = t->at - last->start;
        }
        return true;
    }
    switch (c) {
    case 'r': return duration(r, t->length, &length) && add(r, t, 0, length);
    case 'l': return duration(r, t->length, &t->length);
    case 'o':
        if (!ranged(r, "o", 0, 9, &n)) return false;
        t->octave = n;
        return true;
    case '<':
    case '>':
        t->octave += c == '>' ? 1 : -1;
        if (t->octave < 0 || t->octave > 9) return fail(r, "オクターブは 0 から 9 までです");
        return true;
    case 't':
        if (!ranged(r, "t", 20, 600, &n)) return false;
        t->tempo = n;
        return true;
    case 'v':
        if (!ranged(r, "v", 0, 15, &n)) return false;
        t->base.volume = n / 15.0;
        return true;
    case 'q':
        if (!ranged(r, "q", 1, 8, &n)) return false;
        t->gate = n / 8.0;
        return true;
    case 'p':
        if (!ranged(r, "p", 0, 100, &n)) return false;
        t->base.pan = n / 100.0;
        return true;
    case 'm':
        if (!ranged(r, "m", 0, 100, &n)) return false;
        t->base.vibrato = n / 100.0;
        return true;
    case 'k': {
        const bool minus = *r->at == '-';
        if (minus) r->at++;
        if (!ranged(r, "k", 0, 48, &n)) return false;
        t->transpose = minus ? -n : n;
        return true;
    }
    case '@': {
        const char *found = *r->at ? strchr(WAVE_NAMES, *r->at) : NULL;
        if (*r->at == 'e') {
            /* @e 立ち上がり,減り,残り,消え（ミリ秒。残りだけは %） */
            int e[4];
            r->at++;
            for (int i = 0; i < 4; i++) {
                if (i && *r->at++ != ',') return fail(r, "@e には数が 4 つ要ります");
                if (!ranged(r, "@e", 0, i == 2 ? 100 : 10000, &e[i])) return false;
            }
            t->base.attack = e[0] / 1000.0;
            t->base.decay = e[1] / 1000.0;
            t->base.sustain = e[2] / 100.0;
            t->base.release = e[3] / 1000.0;
            return true;
        }
        if (!found) return fail(r, "@ の後ろは %s か e です", WAVE_NAMES);
        r->at++;
        t->base.wave = (enum wave[]){SQUARE, PULSE25, PULSE12, TRIANGLE, SAW, SINE, NOISE}[found - WAVE_NAMES];
        return true;
    }
    }
    return fail(r, (unsigned char)c < 0x80 ? "「%c」は読めません" : "知らない文字があります", c);
}

/* ] か終わりまで読む */
static bool sequence(struct reader *r, struct track *tracks, int *now, int depth) {
    for (;;) {
        if (++r->steps > 10 * MOST_NOTES) return fail(r, "くり返しが多すぎます");
        skip(r);
        if (!*r->at || *r->at == ']') {
            return depth || !*r->at ? true : fail(r, "[ がないのに ] があります");
        }
        if (*r->at == '[') {
            if (depth >= DEEP) return fail(r, "くり返しの中のくり返しが深すぎます");
            const struct reader body = {.at = ++r->at, .line = r->line};
            if (!sequence(r, tracks, now, depth + 1)) return false;
            if (*r->at != ']') return fail(r, "] がありません");
            r->at++;
            int times = 2;
            if (isdigit((unsigned char)*r->at) && !ranged(r, "]", 1, 999, &times)) return false;
            const char *const after = r->at;
            const int line = r->line;
            for (int i = 1; i < times; i++) {
                r->at = body.at;
                r->line = body.line;
                if (!sequence(r, tracks, now, depth + 1)) return false;
            }
            r->at = after;
            r->line = line;
            continue;
        }
        if (isupper((unsigned char)*r->at) && r->at[1] == ':') {
            if (depth) return fail(r, "くり返しの途中では、声部を替えられません");
            *now = *r->at - 'A';
            tracks[*now].used = true;
            r->at += 2;
            continue;
        }
        if (!command(r, &tracks[*now])) return false;
    }
}

bool mml_read(const char *text, struct song *song, struct trouble *trouble) {
    *song = (struct song){0};
    struct reader r = {.at = text, .line = 1, .trouble = trouble, .song = song};
    struct track tracks[TRACKS];
    for (int i = 0; i < TRACKS; i++) {
        tracks[i] = (struct track){.tempo = 120, .length = 0.25, .octave = 4, .gate = 7 / 8.0,
            .base = {.volume = 10 / 15.0, .pan = 0.5, .attack = 0.003, .decay = 0.06, .sustain = 0.7, .release = 0.03, .wave = SQUARE}};
    }
    int now = 0;
    bool ok = sequence(&r, tracks, &now, 0);
    if (ok && !song->count) ok = fail(&r, "音が 1 つもありません");
    if (!ok) {
        song_free(song);
        return false;
    }
    for (int i = 0; i < TRACKS; i++) song->length = fmax(song->length, tracks[i].at);
    return true;
}

void song_free(struct song *song) {
    free(song->notes);
    *song = (struct song){0};
}
