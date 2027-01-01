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
    case BELL: return sin(TAU * phase); /* 呼ぶ側で揺らす */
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

/* 弦をはじいた音。でたらめな波を、ならしながら回し続ける（Karplus-Strong） */
struct wire { double *ring; size_t size, at; double slow, in, out; };

static bool pluck(struct wire *w, double hertz, uint32_t *noise) {
    /* 次の音とならすと半分早まるので、その分を足す。半端な分は、あとでずらす */
    const double period = fmax(2, RATE / hertz) + 0.5;
    *w = (struct wire){.size = (size_t)period};
    const double rest = period - (double)w->size;
    w->slow = (1 - rest) / (1 + rest);
    w->ring = malloc(w->size * sizeof *w->ring);
    if (!w->ring) return false;
    double middle = 0;
    for (size_t i = 0; i < w->size; i++) {
        *noise ^= *noise << 13;
        *noise ^= *noise >> 17;
        *noise ^= *noise << 5;
        w->ring[i] = *noise / 2147483648.0 - 1;
        middle += w->ring[i] / (double)w->size;
    }
    for (size_t i = 0; i < w->size; i++) w->ring[i] -= middle;
    return true;
}

static double ring(struct wire *w) {
    const double now = w->ring[w->at], next = w->ring[(w->at + 1) % w->size];
    const double soft = (now + next) / 2 * 0.998;
    w->out = w->slow * (soft - w->out) + w->in;
    w->in = soft;
    w->ring[w->at] = w->out;
    w->at = (w->at + 1) % w->size;
    return now;
}

/* 決まった時間だけ遅らせて、少しずつ小さくしながら返す */
struct echo { double *line, soft; size_t size, at; };

static bool echo_start(struct echo *e, size_t size) {
    *e = (struct echo){.line = calloc(size, sizeof *e->line), .size = size};
    return e->line != NULL;
}

/* 広い部屋の響き。長さの違う 4 つのこだまを重ねて、2 回散らす */
static bool hall(const double *send, double *mix, size_t frames) {
    static const size_t COMB[4] = {1557, 1617, 1491, 1422}, SPREAD[2] = {225, 556};
    for (size_t side = 0; side < 2; side++) {
        struct echo comb[4] = {0}, spread[2] = {0};
        bool ok = true;
        for (int i = 0; i < 4; i++) ok = echo_start(&comb[i], COMB[i] + side * 23) && ok;
        for (int i = 0; i < 2; i++) ok = echo_start(&spread[i], SPREAD[i] + side * 23) && ok;
        for (size_t t = 0; ok && t < frames; t++) {
            double sum = 0;
            for (int i = 0; i < 4; i++) {
                struct echo *const e = &comb[i];
                const double old = e->line[e->at];
                e->soft = old * 0.75 + e->soft * 0.25;
                e->line[e->at] = send[t] + e->soft * 0.84;
                e->at = (e->at + 1) % e->size;
                sum += old / 4;
            }
            for (int i = 0; i < 2; i++) {
                struct echo *const e = &spread[i];
                const double old = e->line[e->at];
                e->line[e->at] = sum + old * 0.5;
                e->at = (e->at + 1) % e->size;
                sum = old - sum * 0.5;
            }
            mix[t * 2 + side] += sum;
        }
        for (int i = 0; i < 4; i++) free(comb[i].line);
        for (int i = 0; i < 2; i++) free(spread[i].line);
        if (!ok) return false;
    }
    return true;
}

float *synth_play(const struct song *song, size_t *frames) {
    double end = song->length;
    for (size_t i = 0; i < song->count; i++) end = fmax(end, song->notes[i].start + song->notes[i].length + song->notes[i].release);
    bool wide = false;
    for (size_t i = 0; i < song->count; i++) wide = wide || song->notes[i].hall > 0;
    /* 響きが消えるまで待つ */
    *frames = (size_t)ceil((end + (wide ? 2 : 0)) * RATE) + 1;
    double *mix = calloc(*frames * 2, sizeof *mix);
    float *out = malloc(*frames * 2 * sizeof *out);
    double *send = wide ? calloc(*frames, sizeof *send) : NULL;
    if (!mix || !out || (wide && !send)) {
        free(send);
        free(mix);
        free(out);
        return NULL;
    }
    uint32_t noise = 2687;
    bool ok = true;
    for (size_t i = 0; i < song->count; i++) {
        const struct note *n = &song->notes[i];
        const size_t from = (size_t)llround(n->start * RATE), count = (size_t)((n->length + n->release) * RATE);
        /* 真ん中に置いても端に置いても、同じ大きさに聞こえるようにする */
        const double left = cos(n->pan * TAU / 4) * n->volume * 0.3, right = sin(n->pan * TAU / 4) * n->volume * 0.3;
        double phase = 0, held = 0, low = 0, band = 0;
        struct wire wire = {0};
        if (n->wave == STRING && !(ok = pluck(&wire, n->hertz, &noise))) break;
        for (size_t j = 0; j < count && from + j < *frames; j++) {
            const double t = (double)j / RATE;
            /* 揺れは、少し遅れて始まる */
            const double bend = n->vibrato * fmin(1, fmax(0, t - 0.2) * 5) * sin(TAU * 5.5 * t);
            /* 前の音の高さから、すべって動く */
            const double slide = t < n->glide && n->from > 0 ? pow(n->from / n->hertz, 1 - t / n->glide) : 1;
            const double step = fmin(0.5, n->hertz * slide * (bend == 0 ? 1 : exp2(bend / 12)) / RATE);
            const double level = shape(n, t);
            double v = n->wave == STRING ? ring(&wire) * 1.6 : n->wave == BELL ? sin(TAU * phase + 2.2 * exp(-4 * t) * sin(TAU * phase * 2) + 0.5 * exp(-12 * t) * sin(TAU * phase * 7)) : wave(n->wave, phase, step, &noise, &held);
            if (n->cut > 0) {
                /* 音が小さくなると、こもっていく */
                const double g = tan(TAU / 2 * fmin(0.45, n->cut * (0.25 + 0.75 * level) / RATE)), k = 2 - 1.9 * n->squeak;
                const double a = 1 / (1 + g * (g + k)), b = a * (band + g * (v - low)), c = low + g * b;
                band = 2 * b - band;
                low = 2 * c - low;
                v = c;
            }
            v *= level;
            if (send) send[from + j] += v * n->hall * n->volume * 0.3;
            mix[(from + j) * 2] += v * left;
            mix[(from + j) * 2 + 1] += v * right;
            phase += step;
            phase -= floor(phase);
        }
        free(wire.ring);
    }
    if (ok && send) ok = hall(send, mix, *frames);
    free(send);
    if (!ok) {
        free(mix);
        free(out);
        return NULL;
    }
    /* 重なって大きくなりすぎたら、割れないように全体を下げる */
    double most = 0;
    for (size_t i = 0; i < *frames * 2; i++) most = fmax(most, fabs(mix[i]));
    const double scale = most > 0.98 ? 0.98 / most : 1;
    for (size_t i = 0; i < *frames * 2; i++) out[i] = (float)(mix[i] * scale);
    free(mix);
    return out;
}
