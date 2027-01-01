#ifndef SLOP8_H
#define SLOP8_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/* 大きい画面のときの大きさ。ふだんは、左上の 64×32 だけを使う */
#define WIDE 128
#define TALL 64
#define START 0x200
#define MEMORY 4096

/* CHIP-8 1 台分 */
struct cpu {
    uint8_t memory[MEMORY], v[16], delay, sound, screen[TALL][WIDE];
    uint16_t pc, i, stack[16];
    unsigned sp;
    uint16_t keys;       /* 押されているキーを 1 ビットずつ */
    int waiting, held;   /* キー待ちで入れるレジスターと、押されたキー（なければ -1） */
    uint32_t dice;
    bool big;            /* 大きい画面を使っている */
    uint8_t kept[16];    /* 終わっても残る、とされている入れもの */
    bool changed;        /* 画面が変わった */
    const char *trouble; /* 止まったわけ */
};

bool cpu_load(struct cpu *cpu, const uint8_t *rom, size_t size, uint32_t seed);
/* 1 つ進める。続けられなければ false */
bool cpu_step(struct cpu *cpu);
/* 1/60 秒ごとに呼ぶ */
void cpu_tick(struct cpu *cpu);

struct bad { int line; char why[160]; };
/* アセンブリを機械語にする。できた大きさを返し、だめなら 0 を返して bad に書く */
size_t assemble(const char *source, uint8_t *out, size_t room, struct bad *bad);
/* 1 つの命令を、アセンブリに戻す */
void disassemble(uint16_t op, char *out, size_t size);

bool tty_start(void);
void tty_stop(void);
/* 押されたキーを返す。終わりなら -1、止めるなら p、1 コマだけなら .、戻すなら b、ほかは 0 */
int tty_keys(uint16_t *keys);
void tty_draw(const struct cpu *cpu, const char *title, const char *state);
#endif
