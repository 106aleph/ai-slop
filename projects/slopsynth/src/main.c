#include "synth.h"
#include <errno.h>
#include <stdlib.h>
#include <string.h>

static char *read_all(FILE *file, size_t *out) {
    size_t size = 0, room = 4096;
    char *text = malloc(room);
    while (text) {
        size += fread(text + size, 1, room - size - 1, file);
        if (size < room - 1) {
            if (ferror(file)) break;
            text[size] = 0;
            *out = size;
            return text;
        }
        room *= 2;
        char *more = realloc(text, room);
        if (!more) break;
        text = more;
    }
    free(text);
    return NULL;
}

static bool ends(const char *name, const char *end) {
    const size_t n = strlen(name), m = strlen(end);
    return n > m && !strcmp(name + n - m, end);
}

int main(int argc, char **argv) {
    if (argc == 3 && !strcmp(argv[1], "--slop")) {
        char *end;
        const unsigned long seed = strtoul(argv[2], &end, 10);
        if (*argv[2] < '0' || *argv[2] > '9' || *end || seed > UINT32_MAX) {
            fprintf(stderr, "種は、0 から %u までの数です\n", UINT32_MAX);
            return 2;
        }
        return !any_song(stdout, (uint32_t)seed) || fflush(stdout);
    }
    if (argc != 3) {
        fprintf(stderr, "使い方: %s 曲 音.wav（- なら標準入出力）\n  曲は .mml か .mid。できるものは、名前が .mid なら MIDI、.svg なら絵\n  %s --slop 種   てきとうな曲を書く\n", argv[0], argv[0]);
        return 2;
    }
    FILE *in = strcmp(argv[1], "-") ? fopen(argv[1], "rb") : stdin;
    size_t size = 0;
    char *text = in ? read_all(in, &size) : NULL;
    if (!text) {
        fprintf(stderr, "%s を読めません: %s\n", argv[1], strerror(errno));
        return 1;
    }
    if (in != stdin) fclose(in);
    struct song song;
    struct trouble trouble;
    const bool ok = size > 4 && !memcmp(text, "MThd", 4) ? midi_read((const uint8_t *)text, size, &song, &trouble) : mml_read(text, &song, &trouble);
    free(text);
    if (!ok) {
        fprintf(stderr, "%s の %d 行目: %s\n", argv[1], trouble.line, trouble.why);
        return 1;
    }
    const bool picture = ends(argv[2], ".svg");
    if (picture || ends(argv[2], ".mid")) {
        FILE *score = fopen(argv[2], "wb");
        bool written = score && (picture ? picture_write : midi_write)(score, &song);
        if (score) written = fclose(score) == 0 && written;
        if (written) fprintf(stderr, "%s（音 %zu 個、%.1f 秒）\n", argv[2], song.count, song.length);
        else fprintf(stderr, "%s に書けません: %s\n", argv[2], strerror(errno));
        song_free(&song);
        return !written;
    }
    size_t frames = 0;
    float *samples = synth_play(&song, &frames);
    const size_t count = song.count;
    song_free(&song);
    if (!samples) {
        fprintf(stderr, "メモリーが足りません\n");
        return 1;
    }
    FILE *out = strcmp(argv[2], "-") ? fopen(argv[2], "wb") : stdout;
    bool done = out && wav_write(out, samples, frames);
    if (out && out != stdout) done = fclose(out) == 0 && done;
    free(samples);
    if (!done) {
        fprintf(stderr, "%s に書けません: %s\n", argv[2], strerror(errno));
        return 1;
    }
    fprintf(stderr, "%s（音 %zu 個、%.1f 秒）\n", argv[2], count, (double)frames / RATE);
    return 0;
}
