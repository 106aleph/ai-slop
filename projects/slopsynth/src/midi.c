/* 曲を MIDI ファイル（SMF の形式 0）にする。ほかの音楽ソフトで開いて、続きを作れる */
#include "synth.h"
#include <math.h>
#include <stdlib.h>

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
static const uint8_t PROGRAM[WAVES] = {[SQUARE] = 80, [PULSE25] = 80, [PULSE12] = 80, [TRIANGLE] = 38, [SAW] = 81, [SINE] = 79, [NOISE] = 0};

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
