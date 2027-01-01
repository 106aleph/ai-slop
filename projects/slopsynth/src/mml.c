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
    double before; /* 前の音の高さ。なければ 0 */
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

bool song_add(struct song *s, struct note note) {
    if (s->count == s->room) {
        const size_t room = s->room ? s->room * 2 : 256;
        struct note *more = realloc(s->notes, room * sizeof *more);
        if (!more) return false;
        s->notes = more;
        s->room = room;
    }
    s->notes[s->count++] = note;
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
        struct note n = t->base;
        n.start = t->at;
        n.length = seconds * t->gate;
        n.hertz = hertz;
        n.from = t->before > 0 ? t->before : hertz;
        t->last = s->count;
        if (!song_add(s, n)) return fail(r, "メモリーが足りません");
        t->before = hertz;
    }
    t->tie = false;
    t->at += seconds;
    if (t->at > 3600) return fail(r, "1 時間を超える曲は作れません");
    return true;
}

/* 音の名前を読んで、高さにする */
static bool pitch(struct reader *r, struct track *t, double *hertz) {
    static const int SCALE[] = {9, 11, 0, 2, 4, 5, 7}; /* a から g */
    int key = SCALE[*r->at++ - 'a'];
    for (; *r->at == '+' || *r->at == '#' || *r->at == '-'; r->at++) key += *r->at == '-' ? -1 : 1;
    key += (t->octave - 4) * 12 + t->transpose - 9;
    *hertz = 440 * pow(2, key / 12.0);
    return *hertz > RATE / 2.0 ? fail(r, "高すぎて、音になりません") : true;
}

static bool octave(struct reader *r, struct track *t, char c) {
    t->octave += c == '>' ? 1 : -1;
    return t->octave < 0 || t->octave > 9 ? fail(r, "オクターブは 0 から 9 までです") : true;
}

/* (ceg)4 のように、いっぺんに鳴らす */
static bool chord(struct reader *r, struct track *t) {
    double hertz[8], length;
    int count = 0;
    for (skip(r); *r->at != ')'; skip(r)) {
        if (*r->at == '<' || *r->at == '>') {
            if (!octave(r, t, *r->at++)) return false;
        } else if (*r->at >= 'a' && *r->at <= 'g') {
            if (count == 8) return fail(r, "いっぺんに鳴らせるのは 8 つまでです");
            if (!pitch(r, t, &hertz[count++])) return false;
        } else return fail(r, *r->at ? "( ) の中に書けるのは、音の名前と < > だけです" : ") がありません");
    }
    r->at++;
    if (!count) return fail(r, "( ) の中に、音がありません");
    if (!duration(r, t->length, &length)) return false;
    const double at = t->at;
    t->tie = false;
    for (int i = 0; i < count; i++) {
        t->at = at;
        t->before = 0;
        if (!add(r, t, hertz[i], length)) return false;
    }
    return true;
}

static bool command(struct reader *r, struct track *t) {
    static const char *const WAVE_NAMES = "qpntwszbg";
    const char c = *r->at++;
    int n;
    double length;
    if (c >= 'a' && c <= 'g') {
        double hertz;
        r->at--;
        if (!pitch(r, t, &hertz) || !duration(r, t->length, &length)) return false;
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
        return octave(r, t, c);
    case '(': return chord(r, t);
    case 'u':
        if (!ranged(r, "u", 0, 10000, &n)) return false;
        t->base.glide = n / 1000.0;
        return true;
    case 'h':
        if (!ranged(r, "h", 0, 100, &n)) return false;
        t->base.hall = n / 100.0;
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
        if (*r->at == 'f') {
            /* @f 削りはじめる高さ[,きわの強さ] */
            r->at++;
            if (!ranged(r, "@f", 0, 20000, &n)) return false;
            if (n && n < 20) return fail(r, "@f は 0 か、20 から 20000 までです");
            t->base.cut = n;
            n = 0;
            if (*r->at == ',' && r->at++ && !ranged(r, "@f", 0, 100, &n)) return false;
            t->base.squeak = n / 100.0;
            return true;
        }
        if (!found) return fail(r, "@ の後ろは %s か e か f です", WAVE_NAMES);
        r->at++;
        t->base.wave = (enum wave[]){SQUARE, PULSE25, PULSE12, TRIANGLE, SAW, SINE, NOISE, BELL, STRING}[found - WAVE_NAMES];
        return true;
    }
    }
    return fail(r, (unsigned char)c < 0x80 ? "「%c」は読めません" : "知らない文字があります", c);
}

/* この [ ] の、終わりの ] まで飛ばす */
static void leave(struct reader *r) {
    for (int deep = 0; skip(r), *r->at && (deep || *r->at != ']'); r->at++) deep += *r->at == '[' ? 1 : *r->at == ']' ? -1 : 0;
}

/* ] か終わりまで読む。くり返しの最後の回なら、| から後ろは読まない */
static bool sequence(struct reader *r, struct track *tracks, int *now, int depth, bool last) {
    for (;;) {
        if (++r->steps > 10 * MOST_NOTES) return fail(r, "くり返しが多すぎます");
        skip(r);
        if (!*r->at || *r->at == ']') {
            return depth || !*r->at ? true : fail(r, "[ がないのに ] があります");
        }
        if (*r->at == '|') {
            if (!depth) return fail(r, "| は、[ ] の中だけで使えます");
            r->at++;
            if (last) leave(r);
            continue;
        }
        if (*r->at == '[') {
            if (depth >= DEEP) return fail(r, "くり返しの中のくり返しが深すぎます");
            const struct reader body = {.at = ++r->at, .line = r->line};
            if (!sequence(r, tracks, now, depth + 1, false)) return false;
            if (*r->at != ']') return fail(r, "] がありません");
            r->at++;
            int times = 2;
            if (isdigit((unsigned char)*r->at) && !ranged(r, "]", 1, 999, &times)) return false;
            const char *const after = r->at;
            const int line = r->line;
            for (int i = 1; i < times; i++) {
                r->at = body.at;
                r->line = body.line;
                if (!sequence(r, tracks, now, depth + 1, i == times - 1)) return false;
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
    bool ok = sequence(&r, tracks, &now, 0, false);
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

/* ここから、てきとうな曲。和音の進み方を選んで、その上を、近くの音へふらふら歩く */
static uint32_t roll(uint32_t *dice, uint32_t n) {
    *dice ^= *dice << 13;
    *dice ^= *dice >> 17;
    *dice ^= *dice << 5;
    return (*dice >> 8) % n;
}

/* 長調の、下から数えて n 番目の音（0 がド）を、オクターブごと書く */
static void step_name(char out[4], int n) {
    out[0] = 'o';
    out[1] = (char)('0' + n / 7 + 4);
    out[2] = "cdefgab"[n % 7];
    out[3] = 0;
}

bool any_song(FILE *file, uint32_t seed) {
    static const int WAYS[6][4] = {{0, 4, 5, 3}, {5, 3, 0, 4}, {0, 5, 3, 4}, {3, 4, 2, 5}, {0, 3, 0, 4}, {5, 4, 3, 4}};
    static const char *const RHYTHMS[8] = {"8 8 8 8", "4 8 8", "4. 8", "8 4 8", "16 16 8 4", "8 8 4", "2", "4 4"};
    static const char *const LEADS[5] = {"@p @e2,80,60,60", "@w @e5,120,60,80 @f2600,30", "@b @e1,300,30,200", "@g @e0,0,100,200", "@q @e2,60,50,40 u40"};
    static const char *const FIRST[6] = {"いい感じの", "念のための", "堅牢な", "ふわっとした", "次世代の", "とりあえずの"}, *const SECOND[6] = {"夜明け", "会議", "おにぎり", "まとめ", "後日対応", "ご提案"};
    uint32_t dice = seed * 2654435761u ^ 2687u;
    if (!dice) dice = 1;
    for (int i = 0; i < 8; i++) roll(&dice, 2);
    const char *const first = FIRST[roll(&dice, 6)], *const second = SECOND[roll(&dice, 6)];
    const int tempo = 84 + (int)roll(&dice, 80), key = (int)roll(&dice, 10) - 5;
    const char *const lead = LEADS[roll(&dice, 5)];
    fprintf(file, "# %s%s（種 %u）\n", first, second, seed);
    const int *ways[2] = {WAYS[roll(&dice, 6)], WAYS[roll(&dice, 6)]};
    /* メロディーは 2 種類だけ作って、A A B A と並べる */
    char name[4];
    fprintf(file, "A: t%d k%s%d %s v12 m10 p45 h25\n", tempo, key < 0 ? "-" : "", abs(key), lead);
    char parts[2][2048];
    for (int p = 0; p < 2; p++) {
        int now = 7 + (int)roll(&dice, 5);
        size_t used = 0;
        for (int bar = 0; bar < 4; bar++) for (int half = 0; half < 2; half++) {
            const bool end = bar == 3 && half == 1;
            const char *rhythm = end ? "2" : RHYTHMS[roll(&dice, 8)];
            for (bool strong = true; *rhythm; strong = false) {
                const int width = (int)strcspn(rhythm, " ");
                now += (int)roll(&dice, 5) - 2;
                if (now < 5) now = 6;
                if (now > 15) now = 13;
                /* 強いところでは、和音の中の音へ寄せる */
                if (strong) while ((now - ways[p][bar] + 70) % 7 % 2 || (now - ways[p][bar] + 70) % 7 == 6) now--;
                step_name(name, now);
                const bool rest = !strong && !roll(&dice, 8);
                used += (size_t)snprintf(parts[p] + used, sizeof parts[p] - used, "%s%.*s ", rest ? "r" : name, width, rhythm);
                rhythm += width;
                if (*rhythm) rhythm++;
            }
        }
    }
    for (int i = 0; i < 4; i++) fprintf(file, "  %s\n", parts[i == 2]);
    fprintf(file, "B: t%d k%s%d @s @e20,200,60,300 v7 p65 h40\n ", tempo, key < 0 ? "-" : "", abs(key));
    for (int i = 0; i < 4; i++) for (int bar = 0; bar < 4; bar++) {
        fputs(" (", file);
        for (int k = 0; k < 3; k++) {
            /* ( ) の中では o を書けないので、< と > で動く */
            const int n = ways[i == 2][bar] + k * 2;
            if (!k) continue;
            if (k == 1) fprintf(file, "%c", "cdefgab"[ways[i == 2][bar] % 7]);
            fprintf(file, "%s%c%s", n >= 7 ? ">" : "", "cdefgab"[n % 7], n >= 7 ? "<" : "");
        }
        fputs(")1", file);
    }
    fprintf(file, "\nC: t%d k%s%d @t v15 q6 l8\n ", tempo, key < 0 ? "-" : "", abs(key));
    for (int i = 0; i < 4; i++) for (int bar = 0; bar < 4; bar++) {
        const char note = "cdefgab"[ways[i == 2][bar] % 7];
        fprintf(file, " o2[%c>%c<]4", note, note);
    }
    static const char *const BEATS[3] = {"[o2c o9c o6c o9c]2", "[o2c o9c o6c o9c16 o2c16]2", "o2c o2c o6c o9c o9c o2c o6c o9c"};
    fprintf(file, "\nD: t%d @z @e0,50,0,10 v8 q5 l8\n  [%s]16\n", tempo, BEATS[roll(&dice, 3)]);
    return !ferror(file);
}
