#ifndef SYNTH_H
#define SYNTH_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

#define RATE 44100

enum wave { SQUARE, PULSE25, PULSE12, TRIANGLE, SAW, SINE, NOISE, WAVES };

/* 音 1 つ。時刻と長さの単位は秒 */
struct note {
    double start, length, hertz, volume, pan;
    double attack, decay, sustain, release;
    double vibrato; /* 揺れの深さ（半音） */
    enum wave wave;
};

struct song {
    struct note *notes;
    size_t count, room;
    double length; /* 余韻を除いた長さ */
};

/* 間違いの場所と理由 */
struct trouble {
    int line;
    char why[160];
};

/* MML を読む。だめなら false を返して trouble に書く。song は song_free で片付ける */
bool mml_read(const char *text, struct song *song, struct trouble *trouble);
void song_free(struct song *song);

/* 左右が交互に並んだ音を作る。長さ（左右 1 組で 1）を frames に書く。使い終わったら free する */
float *synth_play(const struct song *song, size_t *frames);

/* 音ではなく、楽譜として書く。揺れと、音の立ち上がり方は、残らない */
bool midi_write(FILE *file, const struct song *song);
bool wav_write(FILE *file, const float *samples, size_t frames);
#endif
