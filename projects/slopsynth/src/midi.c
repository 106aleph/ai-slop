/* 曲を MIDI ファイル（SMF の形式 0）にする。ほかの音楽ソフトで開いて、続きを作れる */
#include "synth.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

#define TICKS 480 /* 四分音符 1 つの細かさ。テンポは 120 にしておくので、1 秒は 960 */

struct event {
    uint32_t at;
    size_t order;
    uint8_t byte[3];
    unsigned size;
};

static int by_time(const void *a, const void *b) {
    const struct event *x = a, *y = b;
    if (x->at != y->at) return x->at < y->at ? -1 : 1;
    /* 同じ時刻なら、止めるのが先。同じ高さの音が続いても、消えないように */
    const bool on_x = (x->byte[0] & 0xf0) == 0x90, on_y = (y->byte[0] & 0xf0) == 0x90;
    if (on_x != on_y) return on_x ? 1 : -1;
    return x->order < y->order ? -1 : x->order > y->order;
}

static bool number(FILE *file, uint32_t n, unsigned bytes) {
    while (bytes--) if (fputc((int)(n >> bytes * 8 & 255), file) == EOF) return false;
    return true;
}

/* 7 ビットずつの、長さの決まっていない数。書いたバイト数を返す */
static unsigned vary(uint8_t out[5], uint32_t n) {
    unsigned size = 1;
    for (uint32_t rest = n >> 7; rest; rest >>= 7) size++;
    for (unsigned i = size; i--; n >>= 7) out[i] = (uint8_t)((n & 127) | (i + 1 < size ? 128 : 0));
    return size;
}

/* 波の形に近い楽器（GM の番号）。太鼓は、別の決まった場所を使う */
static const uint8_t PROGRAM[WAVES] = {[SQUARE] = 80, [PULSE25] = 80, [PULSE12] = 80, [TRIANGLE] = 38, [SAW] = 81, [SINE] = 79, [NOISE] = 0, [BELL] = 4, [STRING] = 24};

static uint8_t key(const struct note *n) {
    if (n->wave == NOISE) return n->hertz < 150 ? 36 : n->hertz < 1200 ? 38 : 42;
    const double pitch = 69 + 12 * log2(n->hertz / 440);
    return (uint8_t)(pitch < 0 ? 0 : pitch > 127 ? 127 : lround(pitch));
}

bool midi_write(FILE *file, const struct song *song) {
    struct event *events = malloc((song->count * 2 + WAVES + 1) * sizeof *events);
    if (!events) return false;
    size_t count = 0;
    bool used[WAVES] = {false};
    double loudest = 0;
    for (size_t i = 0; i < song->count; i++) if (song->notes[i].volume > loudest) loudest = song->notes[i].volume;
    for (size_t i = 0; i < song->count; i++) {
        const struct note *n = &song->notes[i];
        if (n->volume <= 0 || n->length <= 0) continue;
        const uint8_t channel = n->wave == NOISE ? 9 : (uint8_t)n->wave;
        if (!used[n->wave]) {
            used[n->wave] = true;
            if (n->wave != NOISE) events[count] = (struct event){0, count, {(uint8_t)(0xc0 | channel), PROGRAM[n->wave], 0}, 2}, count++;
        }
        const uint32_t on = (uint32_t)lround(n->start * TICKS * 2), off = (uint32_t)lround((n->start + n->length) * TICKS * 2);
        const long force = lround(127 * sqrt(n->volume / loudest));
        events[count] = (struct event){on, count, {(uint8_t)(0x90 | channel), key(n), (uint8_t)(force < 1 ? 1 : force)}, 3}, count++;
        events[count] = (struct event){off > on ? off : on + 1, count, {(uint8_t)(0x80 | channel), key(n), 0}, 3}, count++;
    }
    qsort(events, count, sizeof *events, by_time);
    /* 長さを先に書くので、まず数える */
    uint32_t size = 7 + 4, now = 0;
    uint8_t wait[5];
    for (size_t i = 0; i < count; i++) {
        size += vary(wait, events[i].at - now) + events[i].size;
        now = events[i].at;
    }
    bool ok = fwrite("MThd", 1, 4, file) == 4 && number(file, 6, 4) && number(file, 0, 2) && number(file, 1, 2) && number(file, TICKS, 2) && fwrite("MTrk", 1, 4, file) == 4 && number(file, size, 4) &&
              fwrite("\0\xff\x51\x03\x07\xa1\x20", 1, 7, file) == 7;
    now = 0;
    for (size_t i = 0; ok && i < count; i++) {
        const unsigned long long length = vary(wait, events[i].at - now);
        ok = fwrite(wait, 1, length, file) == length && fwrite(events[i].byte, 1, events[i].size, file) == events[i].size;
        now = events[i].at;
    }
    free(events);
    return ok && fwrite("\0\xff\x2f\0", 1, 4, file) == 4;
}

/* ここから、読むほう */
struct input { const uint8_t *at, *end; };

static uint32_t take(struct input *in, unsigned bytes) {
    uint32_t n = 0;
    while (bytes--) n = n << 8 | (in->at < in->end ? *in->at++ : 0);
    return n;
}

static uint32_t take_vary(struct input *in) {
    uint32_t n = 0;
    for (int i = 0; i < 4 && in->at < in->end; i++) {
        const uint8_t byte = *in->at++;
        n = n << 7 | (byte & 127);
        if (byte < 128) break;
    }
    return n;
}

/* 楽器の番号を、いちばん近い音色にする */
static enum wave closest(uint8_t program) {
    static const enum wave GROUP[16] = {BELL, BELL, SINE, STRING, TRIANGLE, SAW, SAW, SAW, PULSE25, SINE, SQUARE, SAW, BELL, STRING, NOISE, NOISE};
    return program == 81 ? SAW : GROUP[program / 8];
}

bool midi_read(const uint8_t *data, size_t size, struct song *song, struct trouble *trouble) {
    *song = (struct song){0};
    *trouble = (struct trouble){1, "MIDI ではありません"};
    struct input in = {data, data + size};
    if (size < 14 || memcmp(data, "MThd", 4)) return false;
    in.at += 4;
    const uint32_t head = take(&in, 4), form = take(&in, 2);
    take(&in, 2);
    const uint32_t ticks = take(&in, 2);
    if (head < 6 || head > size - 8 || form > 1 || !ticks || ticks & 0x8000) {
        snprintf(trouble->why, sizeof trouble->why, "この形の MIDI は読めません");
        return false;
    }
    in.at = data + 8 + head;
    /* 声部が分かれていても、時刻の順に 1 本にまとめる */
    struct event *events = NULL;
    size_t count = 0, room = 0;
    bool ok = true;
    while (ok && in.end - in.at >= 8) {
        const bool track = !memcmp(in.at, "MTrk", 4);
        in.at += 4;
        const uint32_t length = take(&in, 4);
        struct input part = {in.at, (size_t)(in.end - in.at) < length ? in.end : in.at + length};
        in.at = part.end;
        uint32_t now = 0;
        uint8_t status = 0;
        while (track && part.at < part.end) {
            now += take_vary(&part);
            if (part.at >= part.end || now > 1u << 30) break;
            if (*part.at & 0x80) status = *part.at++;
            struct event e = {now, count, {status, 0, 0}, 0};
            if (status >= 0xf0) {
                const bool tempo = status == 0xff && take(&part, 1) == 0x51;
                const uint32_t body = take_vary(&part);
                /* テンポは、3 バイトの数。ここでは 255 の印を付けて、そのまま入れる */
                if (tempo && body == 3 && part.end - part.at >= 3) e.size = 255, memcpy(e.byte, part.at, 3);
                part.at = (size_t)(part.end - part.at) < body ? part.end : part.at + body;
                status = 0;
                if (!e.size) continue;
            } else if (status < 0x80) break;
            else {
                e.size = status >> 4 == 0xc || status >> 4 == 0xd ? 2 : 3;
                for (unsigned i = 1; i < e.size; i++) e.byte[i] = (uint8_t)(take(&part, 1) & 127);
                /* 大きさ 0 で鳴らすのは、止めるのと同じ */
                if (status >> 4 == 9 && !e.byte[2]) e.byte[0] = (uint8_t)(0x80 | (status & 15));
            }
            if (count == room) {
                room = room ? room * 2 : 1024;
                struct event *const more = room > 1u << 23 ? NULL : realloc(events, room * sizeof *more);
                if (!more) { ok = false; break; }
                events = more;
            }
            events[count++] = e;
        }
    }
    if (ok && count) qsort(events, count, sizeof *events, by_time);
    size_t ringing[16][128];
    memset(ringing, 0xff, sizeof ringing);
    uint8_t program[16] = {0}, loud[16], side[16];
    memset(loud, 100, sizeof loud);
    memset(side, 64, sizeof side);
    double at = 0, beat = 0.5;
    uint32_t tick = 0;
    for (size_t i = 0; ok && i < count; i++) {
        const struct event *const e = &events[i];
        at += (e->at - tick) * beat / ticks;
        tick = e->at;
        if (at > 3600) break;
        if (e->size == 255) {
            beat = ((uint32_t)e->byte[0] << 16 | (uint32_t)e->byte[1] << 8 | e->byte[2]) / 1e6;
            continue;
        }
        const unsigned kind = e->byte[0] >> 4, channel = e->byte[0] & 15;
        size_t *const open = &ringing[channel][e->byte[1]];
        if (kind == 0xc) program[channel] = e->byte[1];
        if (kind == 0xb && e->byte[1] == 7) loud[channel] = e->byte[2];
        if (kind == 0xb && e->byte[1] == 10) side[channel] = e->byte[2];
        if ((kind == 8 || kind == 9) && *open != SIZE_MAX) {
            song->notes[*open].length = at - song->notes[*open].start;
            *open = SIZE_MAX;
        }
        if (kind != 9) continue;
        const double force = e->byte[2] / 127.0;
        struct note n = {.start = at, .length = 0.1, .hertz = 440 * pow(2, (e->byte[1] - 69) / 12.0), .volume = force * force * loud[channel] / 127.0, .pan = side[channel] / 127.0, .attack = 0.003, .decay = 0.06, .sustain = 0.7, .release = 0.05, .wave = closest(program[channel])};
        if (channel == 9) {
            /* 太鼓。低いのは大太鼓、38 と 40 は小太鼓、ほかは金物にする */
            n.wave = NOISE;
            n.hertz = e->byte[1] < 37 ? 65 : e->byte[1] <= 41 ? 1000 : 8000;
            n.decay = e->byte[1] <= 41 ? 0.1 : 0.04;
            n.sustain = 0;
        }
        if (n.wave == BELL || n.wave == STRING) n.release = 0.2;
        if (channel != 9) *open = song->count;
        ok = song->count < 1000000 && song_add(song, n);
    }
    free(events);
    for (size_t i = 0; ok && i < song->count; i++) song->length = fmax(song->length, song->notes[i].start + song->notes[i].length);
    if (ok && song->count) return true;
    snprintf(trouble->why, sizeof trouble->why, ok ? "音が 1 つもありません" : "音が多すぎます");
    song_free(song);
    return false;
}

/* 絵。8 秒ごとに段を替える */
bool picture_write(FILE *file, const struct song *song) {
    static const struct { const char *color, *name; } LOOK[WAVES] = {
        [SQUARE] = {"#338ced", "矩形波"}, [PULSE25] = {"#e76624", "矩形波 25%"}, [PULSE12] = {"#00a888", "矩形波 12.5%"}, [TRIANGLE] = {"#d28e05", "三角波"}, [SAW] = {"#e24d8b", "のこぎり波"},
        [SINE] = {"#0aac23", "正弦波"}, [NOISE] = {"#9c9c9c", "雑音"}, [BELL] = {"#9887ef", "鐘"}, [STRING] = {"#eb6263", "弦"},
    };
    const double ACROSS = 8, WIDTH = 960;
    int low = 127, high = 0;
    bool used[WAVES] = {false};
    for (size_t i = 0; i < song->count; i++) {
        const struct note *const n = &song->notes[i];
        used[n->wave] = true;
        if (n->wave == NOISE) continue;
        if (key(n) < low) low = key(n);
        if (key(n) > high) high = key(n);
    }
    if (low > high) low = high = 60;
    /* 下の 3 段は、太鼓の場所 */
    const int drums = used[NOISE] ? 4 : 0, lines = high - low + 1 + drums;
    const double tall = lines * 4 + 16;
    const int rows = (int)fmax(1, ceil((song->length - 1e-9) / ACROSS));
    fprintf(file, "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 %.0f %.0f\" font-family=\"sans-serif\" font-size=\"13\" fill=\"#efefef\">\n<rect width=\"100%%\" height=\"100%%\" fill=\"#191919\"/>\n", WIDTH + 40, rows * tall + 44);
    for (int row = 0; row < rows; row++) for (int s = 0; s <= 8; s++) fprintf(file, "<path d=\"M%.0f %.0fv%.0f\" stroke=\"#333\"/>\n", 20 + s * WIDTH / ACROSS, row * tall + 12, tall - 16);
    for (size_t i = 0; i < song->count; i++) {
        const struct note *const n = &song->notes[i];
        const int line = n->wave == NOISE ? lines - (n->hertz < 150 ? 1 : n->hertz < 1200 ? 2 : 3) : high - key(n);
        /* 段をまたぐ音は、2 つに切る */
        for (double from = n->start, left = n->length; left > 1e-9;) {
            const int row = (int)(from / ACROSS + 1e-9);
            const double x = from - row * ACROSS, part = fmin(left, fmax(1e-6, ACROSS - x));
            if (row >= rows) break;
            fprintf(file, "<rect x=\"%.1f\" y=\"%.0f\" width=\"%.1f\" height=\"4\" rx=\"1.5\" fill=\"%s\" opacity=\"%.2f\"/>\n", 20 + x * WIDTH / ACROSS, row * tall + 12 + line * 4, fmax(2, part * WIDTH / ACROSS - 1), LOOK[n->wave].color, 0.45 + 0.55 * fmin(1, n->volume));
            from += part;
            left -= part;
        }
    }
    double x = 20;
    for (int i = 0; i < WAVES; i++) if (used[i]) {
        fprintf(file, "<rect x=\"%.0f\" y=\"%.0f\" width=\"14\" height=\"8\" rx=\"2\" fill=\"%s\"/><text x=\"%.0f\" y=\"%.0f\">%s</text>\n", x, rows * tall + 21, LOOK[i].color, x + 20, rows * tall + 30, LOOK[i].name);
        x += 110;
    }
    fputs("</svg>\n", file);
    return !ferror(file);
}
