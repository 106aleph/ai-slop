#ifndef SYNTH_H
#define SYNTH_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

#define RATE 44100

enum wave { SQUARE, PULSE25, PULSE12, TRIANGLE, SAW, SINE, NOISE, BELL, STRING, WAVES };

/* 音 1 つ。時刻と長さの単位は秒 */
struct note {
    double start, length, hertz, volume, pan;
    double attack, decay, sustain, release;
    double vibrato; /* 揺れの深さ（半音） */
    double from, glide;    /* from ヘルツから、glide 秒かけて動く */
    double cut, squeak;    /* これより高い音を削る（0 なら削らない）と、そのきわの強さ（0 から 1） */
    double hall;           /* 広い部屋の響きを、どれだけ足すか（0 から 1） */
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
/* 音を 1 つ足す */
bool song_add(struct song *song, struct note note);
/* てきとうな曲を、MML で書く。同じ種なら、同じ曲になる */
bool any_song(FILE *file, uint32_t seed);

/* 左右が交互に並んだ音を作る。長さ（左右 1 組で 1）を frames に書く。使い終わったら free する */
float *synth_play(const struct song *song, size_t *frames);

/* 音ではなく、楽譜として書く。揺れと、音の立ち上がり方は、残らない */
bool midi_write(FILE *file, const struct song *song);
/* MIDI を読んで、この音色で鳴らせるようにする。だめなら false を返して trouble に書く */
bool midi_read(const uint8_t *data, size_t size, struct song *song, struct trouble *trouble);
/* 横が時間、縦が音の高さの絵（SVG）にする */
bool picture_write(FILE *file, const struct song *song);
bool wav_write(FILE *file, const float *samples, size_t frames);
#endif
