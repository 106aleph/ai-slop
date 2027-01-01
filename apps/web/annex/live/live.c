// 別館の C のものを、ブラウザーから呼べるようにする口。中身は projects/ のものを、そのまま使う
#include "../../../../projects/slop8/src/slop8.h"
#include "../../../../projects/slopsynth/src/synth.h"
#include <emscripten.h>
#include <stdlib.h>
#include <string.h>

static struct cpu cpu;
static struct bad bad;
static uint8_t rom[MEMORY - START];
static size_t size;

/* アセンブリから始める。0 なら間違い */
EMSCRIPTEN_KEEPALIVE int slop8_start(const char *source, unsigned seed) {
    bad = (struct bad){0, "メモリーが足りません"};
    size = assemble(source, rom, sizeof rom, &bad);
    return size && cpu_load(&cpu, rom, size, seed) ? (int)size : 0;
}
/* 1/60 秒ぶん進める。止まったら 0 */
EMSCRIPTEN_KEEPALIVE int slop8_frame(unsigned keys, int steps) {
    cpu.keys = (uint16_t)keys;
    bool running = true;
    for (int i = 0; i < steps && running; i++) running = cpu_step(&cpu);
    const int beep = cpu.sound > 0;
    cpu_tick(&cpu);
    return running ? 1 + beep : 0;
}
/* ページの画面は 64×32。大きい画面のときは、4 つの点を 1 つにする */
EMSCRIPTEN_KEEPALIVE const uint8_t *slop8_screen(void) {
    static uint8_t dots[32][64];
    for (int y = 0; y < 32; y++) for (int x = 0; x < 64; x++) {
        const uint8_t *const a = &cpu.screen[y * 2][x * 2], *const b = a + WIDE;
        dots[y][x] = cpu.big ? a[0] | a[1] | b[0] | b[1] : cpu.screen[y][x];
    }
    return &dots[0][0];
}
EMSCRIPTEN_KEEPALIVE const char *slop8_trouble(void) { return cpu.trouble; }

static struct trouble trouble;
static float *samples;
static size_t frames, count;

/* 曲を音にする。長さを返し、だめなら 0 */
EMSCRIPTEN_KEEPALIVE int synth_make(const char *mml) {
    struct song song = {0};
    free(samples), samples = NULL, frames = count = 0;
    if (!mml_read(mml, &song, &trouble)) return 0;
    count = song.count;
    if (song.length > 300) trouble.line = 1, strcpy(trouble.why, "ここで鳴らせるのは 5 分までです");
    else if (!(samples = synth_play(&song, &frames))) trouble.line = 0, strcpy(trouble.why, "メモリーが足りません");
    song_free(&song);
    return (int)frames;
}
EMSCRIPTEN_KEEPALIVE const float *synth_samples(void) { return samples; }
EMSCRIPTEN_KEEPALIVE int synth_notes(void) { return (int)count; }

/* 間違えた行と、そのわけ。0 なら slop8、1 なら slopsynth */
EMSCRIPTEN_KEEPALIVE int why_line(int which) { return which ? trouble.line : bad.line; }
EMSCRIPTEN_KEEPALIVE const char *why_text(int which) { return which ? trouble.why : bad.why; }
