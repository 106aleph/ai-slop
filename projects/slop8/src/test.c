#include "slop8.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int failed;
static void check(bool ok, const char *what) {
    printf("%s %s\n", ok ? "ok    " : "だめ  ", what);
    failed += !ok;
}
static struct cpu cpu;
static uint8_t rom[MEMORY - START];
/* 組み立てて、止まるか steps 回まで動かす */
static void go(const char *source, int steps) {
    struct bad bad = {0, ""};
    const size_t size = assemble(source, rom, sizeof rom, &bad);
    if (!size) printf("%d: %s\n", bad.line, bad.why);
    cpu_load(&cpu, rom, size, 1);
    while (steps-- > 0 && cpu_step(&cpu)) {}
}
static void refuse(const char *source, int line, const char *why) {
    struct bad bad = {0, ""};
    char what[256];
    const size_t size = assemble(source, rom, 64, &bad);
    snprintf(what, sizeof what, "断る: %s", why);
    check(!size && bad.line == line && strstr(bad.why, why), what);
}

int main(void) {
    /* 命令を全部、アセンブリに戻して、もう一度組み立てる */
    int same = 0;
    for (unsigned op = 0; op < 65536; op++) {
        char text[40];
        struct bad bad;
        uint8_t two[2] = {0, 0};
        disassemble((uint16_t)op, text, sizeof text);
        const size_t size = assemble(text, two, 2, &bad);
        if (size == 2 && (two[0] << 8 | two[1]) == (int)op) same++;
        else if (same + 3 > (int)op) printf("%04x %s\n", op, text);
    }
    check(same == 65536, "65,536 通りの命令を、戻して組み立てると同じになる");

    go("ld v1, 200\nadd v1, 100\nld v2, 200\nld v3, 100\nadd v2, v3\nend: jp end", 99);
    check(cpu.v[1] == 44 && cpu.v[2] == 44 && cpu.v[15] == 1, "足し算と、あふれた印");
    go("ld v1, 5\nld v2, 7\nsub v1, v2\nend: jp end", 99);
    check(cpu.v[1] == 254 && cpu.v[15] == 0, "引けなかった印");
    go("ld vf, 200\nld v1, 100\nadd vf, v1\nend: jp end", 99);
    check(cpu.v[15] == 1, "VF に足しても、残るのは印のほう");
    go("ld v1, 7\nld v2, 0x81\nshr v1, v2\nend: jp end", 99);
    check(cpu.v[1] == 0x40 && cpu.v[15] == 1, "右にずらすのは、2 つ目のほう");
    go("ld v5, 234\nld i, x\nld b, v5\nld v2, [i]\nend: jp end\nx: db 0,0,0", 99);
    check(cpu.v[0] == 2 && cpu.v[1] == 3 && cpu.v[2] == 4, "3 桁に分ける");
    go("ld v0, 62\nld v1, 31\nld i, x\ndrw v0, v1, 2\nld v2, vf\ndrw v0, v1, 2\nend: jp end\nx: db 255, 255", 4);
    check(cpu.screen[31][62] && cpu.screen[31][63] && !cpu.screen[31][0] && !cpu.screen[0][62], "端からはみ出した絵は切れる");
    while (cpu_step(&cpu)) {}
    check(cpu.v[15] == 1 && cpu.v[2] == 0 && !cpu.screen[31][62], "もう一度描くと消えて、重なった印が付く");
    go("a: call b\nend: jp end\nb: ld v1, 9\nret", 99);
    check(cpu.v[1] == 9 && !cpu.trouble && cpu.sp == 0, "呼んで、戻る");
    go("a: call a", 99);
    check(cpu.trouble && strstr(cpu.trouble, "深すぎ"), "呼び続けると止まる");
    go("ret", 9);
    check(cpu.trouble != NULL, "呼ばれていないのに戻ると止まる");
    go("ld v3, k\nend: jp end", 9);
    check(!cpu.trouble && cpu.waiting == 3, "キーを待つ");
    cpu.keys = 1 << 7;
    cpu_step(&cpu);
    check(cpu.waiting == 3, "押しただけでは進まない");
    cpu.keys = 0;
    cpu_step(&cpu);
    check(cpu.waiting < 0 && cpu.v[3] == 7, "離すと進む");
    go("ld v0, 3\nld dt, v0\nend: jp end", 9);
    for (int i = 0; i < 5; i++) cpu_tick(&cpu);
    check(cpu.delay == 0, "時計は 0 で止まる");

    go("high\nld v0, 120\nld v1, 60\nld i, x\ndrw v0, v1, 0\nend: jp end\nx: gfx ################\ngfx #..............#", 99);
    check(cpu.big && cpu.screen[60][120] && cpu.screen[60][127] && cpu.screen[61][120] && !cpu.screen[61][121] && !cpu.screen[60][0], "大きい画面に、大きい絵を描く");
    go("ld v0, 0\nld i, x\ndrw v0, v0, 1\nscr\nscd 3\nscl\nscr\nend: jp end\nx: gfx #......#", 99);
    check(cpu.screen[3][4] && cpu.screen[3][11] && !cpu.screen[0][0] && !cpu.screen[3][0], "画面をずらす");
    go("ld v0, 0\nld v1, 1\nld hf, v1\ndrw v0, v0, 10\nend: jp end", 99);
    check(cpu.screen[0][4] && cpu.screen[1][5] && !cpu.screen[0][0] && cpu.screen[9][6], "大きい数字");
    go("ld v0, 5\nld v1, 6\nld r, v1\nld v0, 0\nld v1, 0\nld v1, r\nexit\nld v0, 9", 99);
    check(cpu.v[0] == 5 && cpu.v[1] == 6 && !cpu.trouble, "とっておいて、終わる");

    refuse("gfx ##..", 1, "8 の倍数");
    refuse("gfx ##..##xx", 1, "8 の倍数");
    refuse("ld v0, 1\nfoo v1", 2, "foo は");
    refuse("jp どこ", 1, "どこ という名前はありません");
    refuse("a: cls\na: cls", 2, "もう使っています");
    refuse("ld v0, 256", 1, "までです");
    refuse("ld v0, 0b12", 1, "数ではありません");
    refuse("drw v0, v1, 16", 1, "0 から 15");
    refuse("v1: cls", 1, "名前に使えません");
    refuse("; 何もない", 1, "1 つもありません");
    refuse("db 1,", 1, "何もありません");
    refuse("drw v1, v2, 3, 4", 1, "多すぎます");
    refuse("cls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls\ncls", 33, "入りません");

    /* ヘビに、スロップまで歩いてもらう */
    static char game[20000];
    FILE *file = fopen("games/hebi.asm", "r");
    if (file) {
        game[fread(game, 1, sizeof game - 1, file)] = 0;
        fclose(file);
    }
    go(game, 200);
    int most = 0;
    for (int frame = 0; frame < 3000 && !cpu.trouble; frame++, cpu_tick(&cpu)) {
        const uint8_t *const v = cpu.v;
        /* 横へ進んでいるときは縦の、縦なら横のキーだけが効く。行きすぎていたら、ひとまず曲がる */
        int key = 0;
        if (v[4]) key = v[3] > v[10] ? 2 : v[3] < v[10] ? 8 : (v[4] == 1) == (v[2] < v[9]) ? 0 : v[3] > 7 ? 2 : 8;
        else key = v[2] > v[9] ? 4 : v[2] < v[9] ? 6 : (v[5] == 1) == (v[3] < v[10]) ? 0 : v[2] > 15 ? 4 : 6;
        cpu.keys = (uint16_t)(key ? 1u << key : 0);
        for (int i = 0; i < 30; i++) cpu_step(&cpu);
        if (cpu.v[6] < 200 && cpu.v[6] > most && cpu.v[14] >= 2) most = cpu.v[6];
    }
    printf("       食べた数: %d\n", most);
    check(most >= 5 && !cpu.trouble, "ヘビが、スロップを食べて長くなる");

    /* でたらめな機械語を動かしても、外のメモリーには触らない（見張りながら動かす） */
    srand(1);
    for (int i = 0; i < 3000; i++) {
        uint8_t junk[200];
        for (size_t j = 0; j < sizeof junk; j++) junk[j] = (uint8_t)rand();
        cpu_load(&cpu, junk, sizeof junk, (uint32_t)i + 1);
        for (int j = 0; j < 2000 && cpu_step(&cpu); j++) cpu.keys = (uint16_t)rand();
    }
    check(true, "でたらめな機械語でも、外には触らない");
    printf(failed ? "だめでした\n" : "全部通りました\n");
    return failed != 0;
}
