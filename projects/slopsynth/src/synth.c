#include "synth.h"
#include <math.h>
#include <stdlib.h>

static const double TAU = 6.283185307179586;

/* 角ばった波の段差を丸める（polyBLEP）。そのままだと、高い音でひどい雑音が混ざる */
static double smooth(double phase, double step) {
    if (phase < step) {
        const double x = phase / step;
        return x + x - x * x - 1;
    }
    if (phase > 1 - step) {
        const double x = (phase - 1) / step;
        return x * x + x + x + 1;
    }
    return 0;
}

static double pulse(double phase, double step, double width) {
    const double other = phase + 1 - width;
    return (phase < width ? 1 : -1) + smooth(phase, step) - smooth(other - floor(other), step) - (2 * width - 1);
}

static double wave(enum wave kind, double phase, double step, uint32_t *noise, double *held) {
    switch (kind) {
    case SQUARE: return pulse(phase, step, 0.5);
    case PULSE25: return pulse(phase, step, 0.25);
    case PULSE12: return pulse(phase, step, 0.125);
    case TRIANGLE: return 1 - 4 * fabs(phase - 0.5);
    case SAW: return 2 * phase - 1 - smooth(phase, step);
    case SINE: return sin(TAU * phase);
    default:
        /* 1 周するたびに、新しいでたらめな値にする。高い音ほど細かい雑音になる */
        if (phase < step) {
            *noise ^= *noise << 13;
            *noise ^= *noise >> 17;
            *noise ^= *noise << 5;
            *held = *noise / 2147483648.0 - 1;
        }
        return *held;
    }
}

/* 立ち上がって、少し減って、保って、離すと消える */
static double shape(const struct note *n, double t) {
    const double held = fmin(t, n->length);
    double level = 1;
    if (held < n->attack) level = held / n->attack;
    else if (held < n->attack + n->decay) level = 1 - (1 - n->sustain) * (held - n->attack) / n->decay;
    else level = n->sustain;
    if (t <= n->length) return level;
    return t < n->length + n->release ? level * (1 - (t - n->length) / n->release) : 0;
}

float *synth_play(const struct song *song, size_t *frames) {
    double end = song->length;
    for (size_t i = 0; i < song->count; i++) end = fmax(end, song->notes[i].start + song->notes[i].length + song->notes[i].release);
    *frames = (size_t)ceil(end * RATE) + 1;
    double *mix = calloc(*frames * 2, sizeof *mix);
    float *out = malloc(*frames * 2 * sizeof *out);
    if (!mix || !out) {
        free(mix);
        free(out);
        return NULL;
    }
    uint32_t noise = 2687;
    for (size_t i = 0; i < song->count; i++) {
        const struct note *n = &song->notes[i];
        const size_t from = (size_t)llround(n->start * RATE), count = (size_t)((n->length + n->release) * RATE);
        /* 真ん中に置いても端に置いても、同じ大きさに聞こえるようにする */
        const double left = cos(n->pan * TAU / 4) * n->volume * 0.3, right = sin(n->pan * TAU / 4) * n->volume * 0.3;
        double phase = 0, held = 0;
        for (size_t j = 0; j < count && from + j < *frames; j++) {
            const double t = (double)j / RATE;
            /* 揺れは、少し遅れて始まる */
            const double bend = n->vibrato * fmin(1, fmax(0, t - 0.2) * 5) * sin(TAU * 5.5 * t);
            const double step = fmin(0.5, n->hertz * (bend == 0 ? 1 : exp2(bend / 12)) / RATE);
            const double v = wave(n->wave, phase, step, &noise, &held) * shape(n, t);
            mix[(from + j) * 2] += v * left;
            mix[(from + j) * 2 + 1] += v * right;
            phase += step;
            phase -= floor(phase);
        }
    }
    /* 重なって大きくなりすぎたら、割れないように全体を下げる */
    double most = 0;
    for (size_t i = 0; i < *frames * 2; i++) most = fmax(most, fabs(mix[i]));
    const double scale = most > 0.98 ? 0.98 / most : 1;
    for (size_t i = 0; i < *frames * 2; i++) out[i] = (float)(mix[i] * scale);
    free(mix);
    return out;
}
