#include "synth.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

static int failed;
static void check(bool ok, const char *what) {
    printf("%s %s\n", ok ? "ok    " : "だめ  ", what);
    failed += !ok;
}
static struct song song_of(const char *text) {
    struct song song;
    struct trouble trouble = {0, ""};
    if (!mml_read(text, &song, &trouble)) printf("%s: %s\n", text, trouble.why);
    return song;
}
static bool near(double a, double b, double by) { return fabs(a - b) <= by; }

/* ある高さの音が、どれくらい入っているか（Goertzel） */
static double power(const float *samples, size_t from, size_t count, double hertz) {
    const double w = 2 * cos(2 * 3.141592653589793 * hertz / RATE);
    double a = 0, b = 0;
    for (size_t i = 0; i < count; i++) {
        const double c = samples[(from + i) * 2] + w * a - b;
        b = a;
        a = c;
    }
    return sqrt(fmax(0, a * a + b * b - w * a * b)) * 2 / (double)count;
}

static void refuse(const char *text, int line, const char *why) {
    struct song song;
    struct trouble trouble = {0, ""};
    const bool ok = mml_read(text, &song, &trouble);
    char what[256];
    snprintf(what, sizeof what, "断る: %s", why);
    check(!ok && trouble.line == line && strstr(trouble.why, why), what);
    if (ok) song_free(&song);
}

int main(void) {
    struct song s = song_of("t120 o4 a4 b8. > c16 r2 c+4 d-4 a4&a4 [e8]3");
    check(s.count == 9, "音の数");
    check(near(s.notes[0].hertz, 440, 1e-9) && near(s.notes[1].start, 0.5, 1e-9), "ラは 440 Hz、四分音符は 0.5 秒");
    check(near(s.notes[2].start, 0.875, 1e-9) && near(s.notes[2].hertz, 523.2511, 1e-3), "付点と、オクターブの上げ方");
    check(near(s.notes[3].hertz, s.notes[4].hertz, 1e-9), "ド # とレ b は同じ");
    check(near(s.notes[5].length, 0.5 + 0.5 * 7 / 8, 1e-9), "& でつなぐと、1 つの長い音になる");
    check(near(s.notes[8].start - s.notes[6].start, 0.5, 1e-9), "くり返し");
    song_free(&s);

    s = song_of("A: l8 [c [d]2 e]2\nB: t60 c1 # 注釈 [[[\nA: f");
    check(s.count == 10 && near(s.length, 4, 1e-9), "声部は別々に進み、続きからも書ける");
    song_free(&s);

    for (int kind = 0; kind < 6; kind++) {
        char text[128];
        snprintf(text, sizeof text, "@%c @e0,0,100,0 o5 a1", "qpntws"[kind]);
        s = song_of(text);
        size_t frames;
        float *x = synth_play(&s, &frames);
        const double main_power = power(x, 4410, 44100, 880);
        double wrong = 0;
        /* 倍音ではないところに、音が漏れていないか */
        for (double h = 130; h < 20000; h += 440 * 1.37) {
            if (fabs(h / 880 - round(h / 880)) > 0.05) wrong = fmax(wrong, power(x, 4410, 44100, h));
        }
        snprintf(text, sizeof text, "音色 %c は正しい高さで、雑音が少ない（%.1f dB）", "qpntws"[kind], 20 * log10(wrong / main_power));
        check(main_power > 0.05 && wrong < main_power / 100, text);
        free(x);
        song_free(&s);
    }

    s = song_of("A:[v15 @q c1]2 B:v15 @s e1 C:v15 @s g1 D:v15 @s >c1 E:v15 @z c1 F:v15 @s c1 G: v15 @s c1");
    size_t frames;
    float *x = synth_play(&s, &frames);
    float most = 0;
    for (size_t i = 0; i < frames * 2; i++) most = fmaxf(most, fabsf(x[i]));
    check(most <= 0.981f && most > 0.9f, "重ねても割れない");
    FILE *file = tmpfile();
    check(file && wav_write(file, x, frames) && ftell(file) == (long)(44 + frames * 4), "WAV の大きさ");
    fclose(file);
    free(x);
    song_free(&s);

    s = song_of("p0 c1");
    x = synth_play(&s, &frames);
    check(power(x, 4410, 22050, 261.6256) > 0.1 && fabsf(x[2001]) < 1e-6f, "左に寄せると、右からは出ない");
    free(x);
    song_free(&s);

    refuse("c\nd h", 2, "「h」は読めません");
    refuse("[c", 1, "] がありません");
    refuse("c]", 1, "[ がないのに");
    refuse("c0", 1, "長さは 1 から 192");
    refuse("v16 c", 1, "v は 0 から 15");
    refuse("", 1, "音が 1 つもありません");
    refuse("[[[[[[c]999]999]999]999]999]999", 1, "1 時間");
    refuse("@x c", 1, "@ の後ろ");
    refuse("[A: c]", 1, "声部を替えられません");
    refuse("o9 k48 g", 1, "高すぎて");
    refuse("ド", 1, "知らない文字");
    /* でたらめな文字を読ませても、落ちない */
    srand(1);
    for (int i = 0; i < 20000; i++) {
        char junk[40];
        const char *const letters = "abcdefgr<>[]&.^+-@qwse,0123456789 lotvpkmA:#\n";
        for (size_t j = 0; j < sizeof junk - 1; j++) junk[j] = letters[(size_t)rand() % strlen(letters)];
        junk[sizeof junk - 1] = 0;
        struct trouble trouble;
        if (mml_read(junk, &s, &trouble)) song_free(&s);
    }
    check(true, "でたらめな文字でも落ちない");
    printf(failed ? "だめでした\n" : "全部通りました\n");
    return failed != 0;
}
