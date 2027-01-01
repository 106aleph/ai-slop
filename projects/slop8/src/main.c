#include "slop8.h"
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

static const char USAGE[] = "使い方:\n"
    "  slop8 run ゲーム [1/60 秒に進める数]   動かす（.asm なら、その場で組み立てる）\n"
    "  slop8 asm もと.asm できたもの.ch8      機械語にする\n"
    "  slop8 dis ゲーム.ch8                   アセンブリに戻す\n"
    "  slop8 shot ゲーム コマ数               画面なしで動かして、最後の画面を文字で出す\n";

/* 読んだ大きさを返す。だめなら 0 */
static size_t load(const char *path, uint8_t *rom, size_t room) {
    FILE *file = fopen(path, "rb");
    if (!file) {
        fprintf(stderr, "%s を開けません: %s\n", path, strerror(errno));
        return 0;
    }
    static char data[1 << 20];
    const size_t size = fread(data, 1, sizeof data - 1, file);
    fclose(file);
    data[size] = 0;
    const size_t n = strlen(path);
    if (n > 4 && !strcmp(path + n - 4, ".asm")) {
        struct bad bad = {0, "メモリーが足りません"};
        const size_t made = assemble(data, rom, room, &bad);
        if (!made) fprintf(stderr, "%s の %d 行目: %s\n", path, bad.line, bad.why);
        return made;
    }
    if (!size || size > room) {
        fprintf(stderr, "%s は CHIP-8 のゲームではありません（%zu バイト）\n", path, size);
        return 0;
    }
    memcpy(rom, data, size);
    return size;
}

/* Mac には clock_nanosleep がないので、残りの時間を計って眠る */
static void sleep_until(struct timespec next) {
    for (;;) {
        struct timespec now;
        clock_gettime(CLOCK_MONOTONIC, &now);
        const long long left = (next.tv_sec - now.tv_sec) * 1000000000LL + next.tv_nsec - now.tv_nsec;
        if (left <= 0) return;
        const struct timespec rest = {(time_t)(left / 1000000000), (long)(left % 1000000000)};
        if (nanosleep(&rest, NULL) == 0) return;
    }
}

static int play(struct cpu *c, const char *title, int speed) {
    if (!tty_start()) {
        fprintf(stderr, "端末の中で動かしてください\n");
        return 1;
    }
    struct timespec next;
    clock_gettime(CLOCK_MONOTONIC, &next);
    bool running = true;
    while (tty_keys(&c->keys) == 0) {
        for (int i = 0; running && i < speed; i++) running = cpu_step(c);
        if (!running && c->trouble) break;
        if (c->changed) tty_draw(c, title);
        c->changed = false;
        cpu_tick(c);
        next.tv_nsec += 1000000000 / 60;
        if (next.tv_nsec >= 1000000000) next.tv_nsec -= 1000000000, next.tv_sec++;
        sleep_until(next);
    }
    tty_stop();
    if (c->trouble) fprintf(stderr, "0x%03x で止まりました: %s\n", c->pc - 2, c->trouble);
    return c->trouble != NULL;
}

int main(int argc, char **argv) {
    static uint8_t rom[MEMORY - START];
    static struct cpu cpu;
    const char *const what = argc > 2 ? argv[1] : "";
    if (!strcmp(what, "asm") && argc == 4) {
        const size_t size = load(argv[2], rom, sizeof rom);
        FILE *out = size ? fopen(argv[3], "wb") : NULL;
        if (size && (!out || fwrite(rom, 1, size, out) != size || fclose(out))) {
            fprintf(stderr, "%s に書けません: %s\n", argv[3], strerror(errno));
            return 1;
        }
        if (size) fprintf(stderr, "%s（%zu バイト）\n", argv[3], size);
        return !size;
    }
    if (strcmp(what, "run") && strcmp(what, "dis") && strcmp(what, "shot")) {
        fputs(USAGE, stderr);
        return 2;
    }
    const size_t size = load(argv[2], rom, sizeof rom);
    if (!size) return 1;
    if (!strcmp(what, "dis")) {
        for (size_t i = 0; i < size; i += 2) {
            char text[40];
            const uint16_t op = (uint16_t)(rom[i] << 8 | (i + 1 < size ? rom[i + 1] : 0));
            if (i + 1 < size) disassemble(op, text, sizeof text);
            else snprintf(text, sizeof text, "db 0x%02x", rom[i]);
            printf("    %-20s ; 0x%03zx  %04x\n", text, START + i, op);
        }
        return 0;
    }
    const int number = argc > 3 ? atoi(argv[3]) : 12;
    if (number < 1 || number > 1000000) {
        fputs(USAGE, stderr);
        return 2;
    }
    if (!strcmp(what, "run")) {
        cpu_load(&cpu, rom, size, (uint32_t)time(NULL));
        return play(&cpu, argv[2], number);
    }
    cpu_load(&cpu, rom, size, 2687);
    bool running = true;
    for (int frame = 0; frame < number && running; frame++, cpu_tick(&cpu)) for (int i = 0; i < 60 && running; i++) running = cpu_step(&cpu);
    for (int y = 0; y < TALL; y++) {
        for (int x = 0; x < WIDE; x++) putchar(cpu.screen[y][x] ? '#' : '.');
        putchar('\n');
    }
    if (cpu.trouble) fprintf(stderr, "0x%03x で止まりました: %s\n", cpu.pc - 2, cpu.trouble);
    return cpu.trouble != NULL;
}
