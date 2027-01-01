#include "slop8.h"
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

static const char USAGE[] = "使い方:\n"
    "  slop8 run ゲーム [1/60 秒に進める数] [録画.gif]\n"
    "                                         動かす（.asm なら、その場で組み立てる）\n"
    "  slop8 asm もと.asm できたもの.ch8      機械語にする\n"
    "  slop8 dis ゲーム.ch8                   アセンブリに戻す\n"
    "  slop8 shot ゲーム コマ数               画面なしで動かして、最後の画面を文字で出す\n"
    "  slop8 gif ゲーム コマ数 できたもの.gif 画面なしで動かして、GIF にする\n"
    "  slop8 trace ゲーム 命令の数            1 つずつ進めて、変わったところを出す\n";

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

/* 動く GIF。点を 4 倍にして書く */
#define ZOOM 4
struct gif { FILE *file; int wait; uint8_t last[TALL][WIDE]; bool any; };

static void two(FILE *file, int n) { fputc(n & 255, file); fputc(n >> 8 & 255, file); }

static bool gif_start(struct gif *gif, const char *path) {
    *gif = (struct gif){.file = fopen(path, "wb")};
    if (!gif->file) return false;
    fputs("GIF89a", gif->file);
    two(gif->file, 64 * 2 * ZOOM);
    two(gif->file, 32 * 2 * ZOOM);
    fwrite("\xf0\0\0\x00\x5f\x00\x87\xff\x87", 1, 9, gif->file);
    fwrite("!\xff\x0bNETSCAPE2.0\x03\x01\0\0", 1, 19, gif->file);
    return true;
}

/* 0 と 1 だけの絵を縮める（LZW）。色が 2 つなので、辞書は 2 つに分かれる木で足りる */
struct bits { FILE *file; uint8_t part[256]; unsigned n, held, count; };

static void put_code(struct bits *b, unsigned code, unsigned size) {
    b->held |= code << b->count;
    for (b->count += size; b->count >= 8; b->count -= 8, b->held >>= 8) {
        b->part[b->n++] = (uint8_t)b->held;
        if (b->n == 255) {
            fputc(255, b->file);
            fwrite(b->part, 1, 255, b->file);
            b->n = 0;
        }
    }
}

static void gif_pixels(const struct gif *gif) {
    enum { CLEAR = 4, END, FIRST };
    static uint16_t tree[4096][2];
    struct bits b = {.file = gif->file};
    unsigned size = 3, next = FIRST, now = gif->last[0][0];
    memset(tree, 0, sizeof tree);
    put_code(&b, CLEAR, size);
    for (int i = 1; i < WIDE * TALL * ZOOM * ZOOM; i++) {
        const unsigned dot = gif->last[i / (WIDE * ZOOM) / ZOOM][i % (WIDE * ZOOM) / ZOOM];
        if (tree[now][dot]) {
            now = tree[now][dot];
            continue;
        }
        put_code(&b, now, size);
        if (next == 4096) {
            put_code(&b, CLEAR, size);
            memset(tree, 0, sizeof tree);
            size = 3, next = FIRST;
        } else {
            if (next == 1u << size) size++;
            tree[now][dot] = (uint16_t)next++;
        }
        now = dot;
    }
    put_code(&b, now, size);
    if (next == 1u << size && size < 12) size++;
    put_code(&b, END, size);
    if (b.count) put_code(&b, 0, 8 - b.count);
    fputc((int)b.n, gif->file);
    fwrite(b.part, 1, b.n, gif->file);
    if (b.n) fputc(0, gif->file);
}

static void gif_write(struct gif *gif) {
    FILE *const f = gif->file;
    /* 1/60 秒は表せないので、1/100 秒に丸める */
    fwrite("!\xf9\x04\x04", 1, 4, f);
    two(f, gif->wait * 100 / 60);
    fwrite("\0\0,\0\0\0\0", 1, 7, f);
    two(f, WIDE * ZOOM);
    two(f, TALL * ZOOM);
    fwrite("\0\x02", 1, 2, f);
    gif_pixels(gif);
}

/* 1 コマ足す。絵が同じなら、前のコマを長くするだけ */
static void gif_add(struct gif *gif, const struct cpu *c) {
    uint8_t now[TALL][WIDE];
    for (int y = 0; y < TALL; y++) for (int x = 0; x < WIDE; x++) now[y][x] = c->big ? c->screen[y][x] : c->screen[y / 2][x / 2];
    /* 1 コマが短すぎると、見る側がわざと遅くする */
    if (gif->any && ((gif->wait >= 3 && memcmp(now, gif->last, sizeof now)) || gif->wait >= 30000)) {
        gif_write(gif);
        gif->wait = 0;
    }
    memcpy(gif->last, now, sizeof now);
    gif->any = true;
    gif->wait++;
}

static bool gif_end(struct gif *gif) {
    if (gif->any) gif_write(gif);
    fputc(';', gif->file);
    const bool bad = ferror(gif->file);
    return !fclose(gif->file) && !bad;
}

/* 戻せるのは 20 秒まで */
#define PAST 1200

static int play(struct cpu *c, const char *title, int speed, struct gif *gif) {
    struct cpu *past = malloc(PAST * sizeof *past);
    if (!past) {
        fprintf(stderr, "メモリーが足りません\n");
        return 1;
    }
    size_t newest = 0, depth = 0;
    if (!tty_start()) {
        free(past);
        fprintf(stderr, "端末の中で動かしてください\n");
        return 1;
    }
    struct timespec next;
    clock_gettime(CLOCK_MONOTONIC, &next);
    bool running = true, paused = false;
    const char *shown = NULL;
    for (int order; (order = tty_keys(&c->keys)) >= 0;) {
        if (order == 'p') paused = !paused;
        if (order == '.') paused = true;
        const bool back = order == 'b';
        if (back) {
            /* なかったことにする。2 倍の速さで */
            for (int i = 0; i < 2 && depth; i++) {
                newest = (newest + PAST - 1) % PAST;
                depth--;
                *c = past[newest];
            }
            running = c->changed = true;
        } else if (!paused || order == '.') {
            if (running) {
                past[newest] = *c;
                newest = (newest + 1) % PAST;
                if (depth < PAST) depth++;
            }
            for (int i = 0; running && i < speed; i++) running = cpu_step(c);
            if (!running && c->trouble) break;
            cpu_tick(c);
            if (gif) gif_add(gif, c);
        }
        const char *const state = back ? "◀◀ なかったことにしています" : paused ? "止めています。P で続き、. で 1 コマ" : "矢印とスペースで動かす。P で止める、Back Space で戻す、Esc で終わり";
        if (c->changed || state != shown) tty_draw(c, title, state);
        shown = state;
        c->changed = false;
        next.tv_nsec += 1000000000 / 60;
        if (next.tv_nsec >= 1000000000) next.tv_nsec -= 1000000000, next.tv_sec++;
        sleep_until(next);
    }
    tty_stop();
    free(past);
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
    if (strcmp(what, "run") && strcmp(what, "dis") && strcmp(what, "shot") && strcmp(what, "gif") && strcmp(what, "trace")) {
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
    const bool movie = !strcmp(what, "gif");
    if (number < 1 || number > 1000000 || (movie && argc != 5)) {
        fputs(USAGE, stderr);
        return 2;
    }
    static struct gif gif;
    const bool record = argc > 4 && (movie || !strcmp(what, "run"));
    if (record && !gif_start(&gif, argv[4])) {
        fprintf(stderr, "%s に書けません: %s\n", argv[4], strerror(errno));
        return 1;
    }
    bool running = true;
    if (!strcmp(what, "run")) {
        cpu_load(&cpu, rom, size, (uint32_t)time(NULL));
        const int code = play(&cpu, argv[2], number, record ? &gif : NULL);
        if (record && !gif_end(&gif)) {
            fprintf(stderr, "%s に書けません\n", argv[4]);
            return 1;
        }
        return code;
    }
    cpu_load(&cpu, rom, size, 2687);
    if (!strcmp(what, "trace")) {
        for (int i = 0; i < number && running; i++) {
            const struct cpu old = cpu;
            char text[40];
            disassemble((uint16_t)(cpu.memory[cpu.pc % MEMORY] << 8 | cpu.memory[(cpu.pc + 1) % MEMORY]), text, sizeof text);
            running = cpu_step(&cpu);
            if (i % 12 == 11) cpu_tick(&cpu);
            printf("0x%03x  %-18s", old.pc, text);
            for (int k = 0; k < 16; k++) if (cpu.v[k] != old.v[k]) printf(" v%x=%u", k, cpu.v[k]);
            if (cpu.i != old.i) printf(" i=0x%03x", cpu.i);
            putchar('\n');
        }
        if (cpu.trouble) fprintf(stderr, "0x%03x で止まりました: %s\n", cpu.pc - 2, cpu.trouble);
        return cpu.trouble != NULL;
    }
    /* GIF は、遊ぶときと同じ速さで。最後の画面だけなら、速くてよい */
    for (int frame = 0; frame < number && running; frame++, cpu_tick(&cpu)) {
        for (int i = 0; i < 60 && running; i++) running = cpu_step(&cpu);
        if (movie) gif_add(&gif, &cpu);
    }
    if (movie) {
        if (!gif_end(&gif)) {
            fprintf(stderr, "%s に書けません\n", argv[4]);
            return 1;
        }
        fprintf(stderr, "%s\n", argv[4]);
        return cpu.trouble != NULL;
    }
    for (int y = 0; y < (cpu.big ? TALL : TALL / 2); y++) {
        for (int x = 0; x < (cpu.big ? WIDE : WIDE / 2); x++) putchar(cpu.screen[y][x] ? '#' : '.');
        putchar('\n');
    }
    if (cpu.trouble) fprintf(stderr, "0x%03x で止まりました: %s\n", cpu.pc - 2, cpu.trouble);
    return cpu.trouble != NULL;
}
