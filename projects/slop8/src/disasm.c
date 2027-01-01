#include "slop8.h"
#include <stdio.h>

void disassemble(uint16_t op, char *out, size_t size) {
    const unsigned x = op >> 8 & 15, y = op >> 4 & 15, n = op & 15, nn = op & 255, nnn = op & 0xfff;
    static const char *const MATH[16] = {"ld", "or", "and", "xor", "add", "sub", "shr", "subn", [14] = "shl"};
    const char *const f = nn == 0x07 ? "ld v%x, dt" : nn == 0x0a ? "ld v%x, k" : nn == 0x15 ? "ld dt, v%x" : nn == 0x18 ? "ld st, v%x" : nn == 0x1e ? "add i, v%x" : nn == 0x29 ? "ld f, v%x" : nn == 0x30 ? "ld hf, v%x" : nn == 0x75 ? "ld r, v%x" : nn == 0x85 ? "ld v%x, r" : nn == 0x33 ? "ld b, v%x" : nn == 0x55 ? "ld [i], v%x" : nn == 0x65 ? "ld v%x, [i]" : NULL;
    switch (op >> 12) {
    case 0: if (op == 0x00e0) { snprintf(out, size, "cls"); return; } if (op == 0x00ee) { snprintf(out, size, "ret"); return; }
        if (op >> 4 == 0x00c) { snprintf(out, size, "scd %u", n); return; }
        if (op >= 0x00fb && op <= 0x00ff) {
            static const char *const WIDE_SCREEN[] = {"scr", "scl", "exit", "low", "high"};
            snprintf(out, size, "%s", WIDE_SCREEN[op - 0x00fb]);
            return;
        }
        break;
    case 1: snprintf(out, size, "jp 0x%03x", nnn); return;
    case 2: snprintf(out, size, "call 0x%03x", nnn); return;
    case 3: snprintf(out, size, "se v%x, %u", x, nn); return;
    case 4: snprintf(out, size, "sne v%x, %u", x, nn); return;
    case 5: if (!n) { snprintf(out, size, "se v%x, v%x", x, y); return; } break;
    case 6: snprintf(out, size, "ld v%x, %u", x, nn); return;
    case 7: snprintf(out, size, "add v%x, %u", x, nn); return;
    case 8: if (MATH[n]) { snprintf(out, size, "%s v%x, v%x", MATH[n], x, y); return; } break;
    case 9: if (!n) { snprintf(out, size, "sne v%x, v%x", x, y); return; } break;
    case 10: snprintf(out, size, "ld i, 0x%03x", nnn); return;
    case 11: snprintf(out, size, "jp v0, 0x%03x", nnn); return;
    case 12: snprintf(out, size, "rnd v%x, %u", x, nn); return;
    case 13: snprintf(out, size, "drw v%x, v%x, %u", x, y, n); return;
    case 14: if (nn == 0x9e) { snprintf(out, size, "skp v%x", x); return; } if (nn == 0xa1) { snprintf(out, size, "sknp v%x", x); return; } break;
    case 15:
        if (!f) break;
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wformat-nonliteral"
        snprintf(out, size, f, x);
#pragma GCC diagnostic pop
        return;
    }
    snprintf(out, size, "db 0x%02x, 0x%02x", op >> 8, nn);
}
