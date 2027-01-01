#include "synth.h"
#include <math.h>
#include <string.h>

static void put(uint8_t **at, uint32_t value, int bytes) {
    for (int i = 0; i < bytes; i++) *(*at)++ = (uint8_t)(value >> (8 * i));
}

bool wav_write(FILE *file, const float *samples, size_t frames) {
    if (frames > (UINT32_MAX - 64) / 4) return false;
    const uint32_t size = (uint32_t)frames * 4;
    uint8_t head[44], *at = head;
    memcpy(at, "RIFF", 4), at += 4;
    put(&at, size + 36, 4);
    memcpy(at, "WAVEfmt ", 8), at += 8;
    put(&at, 16, 4);
    put(&at, 1, 2);        /* そのままの値 */
    put(&at, 2, 2);        /* 左右 */
    put(&at, RATE, 4);
    put(&at, RATE * 4, 4);
    put(&at, 4, 2);
    put(&at, 16, 2);
    memcpy(at, "data", 4), at += 4;
    put(&at, size, 4);
    if (fwrite(head, sizeof head, 1, file) != 1) return false;
    for (size_t i = 0; i < frames * 2; i++) {
        const int16_t v = (int16_t)lrintf(samples[i] * 32767);
        const uint8_t two[2] = {(uint8_t)(v & 0xff), (uint8_t)((v >> 8) & 0xff)};
        if (fwrite(two, 2, 1, file) != 1) return false;
    }
    return fflush(file) == 0;
}
