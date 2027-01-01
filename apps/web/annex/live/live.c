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
/* 戻せるように、10 秒分をとっておく */
#define PAST 600
static struct cpu *past;
static size_t newest, depth;

/* アセンブリから始める。0 なら間違い */
EMSCRIPTEN_KEEPALIVE int slop8_start(const char *source, unsigned seed) {
    bad = (struct bad){0, "メモリーが足りません"};
    size = assemble(source, rom, sizeof rom, &bad);
    newest = depth = 0;
    return size && cpu_load(&cpu, rom, size, seed) ? (int)size : 0;
}
/* 1/60 秒ぶん進める。止まったら 0 */
EMSCRIPTEN_KEEPALIVE int slop8_frame(unsigned keys, int steps) {
    if (!past) past = malloc(PAST * sizeof *past);
    if (past) {
        past[newest] = cpu;
        newest = (newest + 1) % PAST;
        if (depth < PAST) depth++;
    }
    cpu.keys = (uint16_t)keys;
    bool running = true;
    for (int i = 0; i < steps && running; i++) running = cpu_step(&cpu);
    const int beep = cpu.sound > 0;
    cpu_tick(&cpu);
    return running ? 1 + beep : 0;
}
/* なかったことにする。2 コマずつ戻り、これより前がなければ 0 */
EMSCRIPTEN_KEEPALIVE int slop8_back(void) {
    for (int i = 0; i < 2 && depth; i++, depth--) cpu = past[newest = (newest + PAST - 1) % PAST];
    return depth > 0;
}
EMSCRIPTEN_KEEPALIVE int slop8_big(void) { return cpu.big; }
/* 大きい画面のままの点。128×64 */
EMSCRIPTEN_KEEPALIVE const uint8_t *slop8_dots(void) { return &cpu.screen[0][0]; }
/* いつも 64×32 の画面。大きい画面のときは、4 つの点を 1 つにする */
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
static char *drawing, *tune;

/* 曲を音にする。長さを返し、だめなら 0 */
EMSCRIPTEN_KEEPALIVE int synth_make(const char *mml) {
    struct song song = {0};
    free(samples), samples = NULL, frames = count = 0;
    if (!mml_read(mml, &song, &trouble)) return 0;
    count = song.count;
    free(drawing), drawing = NULL;
    size_t letters = 0;
    FILE *const paper = open_memstream(&drawing, &letters);
    if (paper) picture_write(paper, &song), fclose(paper);
    if (song.length > 300) trouble.line = 1, strcpy(trouble.why, "ここで鳴らせるのは 5 分までです");
    else if (!(samples = synth_play(&song, &frames))) trouble.line = 0, strcpy(trouble.why, "メモリーが足りません");
    song_free(&song);
    return (int)frames;
}
EMSCRIPTEN_KEEPALIVE const float *synth_samples(void) { return samples; }
/* 曲の絵（SVG） */
EMSCRIPTEN_KEEPALIVE const char *synth_picture(void) { return drawing ? drawing : ""; }
/* てきとうな曲 */
EMSCRIPTEN_KEEPALIVE const char *synth_any(unsigned seed) {
    free(tune), tune = NULL;
    size_t letters = 0;
    FILE *const paper = open_memstream(&tune, &letters);
    if (paper) any_song(paper, seed), fclose(paper);
    return tune ? tune : "";
}
EMSCRIPTEN_KEEPALIVE int synth_notes(void) { return (int)count; }

/* 間違えた行と、そのわけ。0 なら slop8、1 なら slopsynth */
EMSCRIPTEN_KEEPALIVE int why_line(int which) { return which ? trouble.line : bad.line; }
EMSCRIPTEN_KEEPALIVE const char *why_text(int which) { return which ? trouble.why : bad.why; }
