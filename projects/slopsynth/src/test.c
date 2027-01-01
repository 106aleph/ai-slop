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

    s = song_of("l4 (ceg)2 (a>c<)4 [c | d]2 e");
    check(s.count == 9 && s.notes[2].start == 0 && near(s.notes[3].start, 1, 1e-9) && near(s.notes[2].hertz, 391.995, 1e-2) && near(s.length, 3.5, 1e-9), "和音と、最後の回だけ飛ばすくり返し");
    song_free(&s);
    s = song_of("[a [c|d]2 | # ]\n [e]2 f]2 g");
    check(s.count == 4 + 3 + 4 + 1, "飛ばすところの中に、くり返しや注釈があってもよい");
    song_free(&s);

    for (int i = 0; i < 2; i++) {
        /* 弦は、半端な高さでも音程がずれない。低い弦と高い弦で */
        s = song_of(i ? "@g @e0,0,100,0 o6 g+1" : "@g @e0,0,100,0 o3 c+1");
        x = synth_play(&s, &frames);
        const double h = s.notes[0].hertz;
        double best = 0, where = 0;
        for (double off = 0.98; off < 1.02; off += 0.0005) {
            const double p = power(x, 2000, i ? 11025 : 44100, h * off);
            if (p > best) best = p, where = off;
        }
        check(near(where, 1, 0.003), i ? "高い弦の音程が合う" : "低い弦の音程が合う");
        if (!near(where, 1, 0.003)) printf("%f\n", where);
        free(x);
        song_free(&s);
    }
    s = song_of("@w @e0,0,100,0 @f500 o3 a1 @f0 a1");
    x = synth_play(&s, &frames);
    check(power(x, 9000, 44100, 220) > 0.05 && power(x, 9000, 44100, 4400) * 20 < power(x, 9000 + 88200, 44100, 4400), "高い音を削る");
    free(x);
    song_free(&s);
    s = song_of("@s @e0,0,100,0 q8 o4 a1 u1000 >a1");
    x = synth_play(&s, &frames);
    check(power(x, 88200, 4410, 440) > power(x, 88200, 4410, 880) * 3 && power(x, 88200 + 60000, 20000, 880) > 0.1, "前の音から、すべって動く");
    free(x);
    song_free(&s);
    s = song_of("h100 @s c8");
    x = synth_play(&s, &frames);
    double tail = 0, final = 0;
    for (size_t i = 0; i < 20000; i++) tail += fabs(x[(20000 + i) * 2]), final += fabs(x[(frames - 1 - i) * 2]);
    check(frames > RATE * 2 && tail > 20 && final < tail / 10, "響きが残って、消えていく");
    free(x);
    song_free(&s);

    /* MIDI にして読み直しても、同じ音が同じ時刻に鳴る */
    s = song_of("A: @p l8 o5 cdefg4 B: @t t90 o2 c2 g2 C: @g (ceg)1 D: @b r2 a2");
    file = tmpfile();
    static uint8_t midi[100000];
    midi_write(file, &s);
    rewind(file);
    const size_t midi_size = fread(midi, 1, sizeof midi, file);
    fclose(file);
    struct song back;
    struct trouble why;
    bool same = midi_read(midi, midi_size, &back, &why) && back.count == s.count;
    for (size_t i = 0; same && i < s.count; i++) {
        bool found = false;
        for (size_t j = 0; j < back.count; j++) found = found || (near(s.notes[i].start, back.notes[j].start, 0.002) && near(s.notes[i].length, back.notes[j].length, 0.002) && near(s.notes[i].hertz, back.notes[j].hertz, 0.01) && (back.notes[j].wave == s.notes[i].wave || s.notes[i].wave == PULSE25));
        same = found;
    }
    check(same, "MIDI にして、読み直しても同じ");
    song_free(&back);
    song_free(&s);
    /* 途中で速くなる曲と、書いていない状態（前と同じ、の意味） */
    static const uint8_t TWO[] = "MThd\0\0\0\6\0\1\0\2\0\140MTrk\0\0\0\13\140\377\121\3\3\320\220\0\377\57\0MTrk\0\0\0\15\0\220\105\177\140\105\0\0\107\177\140\107\0";
    check(midi_read(TWO, sizeof TWO - 1, &s, &why) && s.count == 2 && near(s.notes[1].start, 0.5, 1e-9) && near(s.notes[1].length, 0.25, 1e-9), "途中で速くなる MIDI");
    song_free(&s);
    srand(2);
    for (int i = 0; i < 20000; i++) {
        uint8_t broken[sizeof TWO];
        memcpy(broken, TWO, sizeof TWO);
        for (int k = 0; k < 4; k++) broken[14 + (size_t)rand() % (sizeof TWO - 15)] = (uint8_t)rand();
        if (midi_read(broken, (size_t)rand() % sizeof TWO, &s, &why)) song_free(&s);
    }
    check(true, "壊れた MIDI でも落ちない");

    bool readable = true;
    for (uint32_t seed = 0; seed < 500 && readable; seed++) {
        static char text[20000];
        file = tmpfile();
        any_song(file, seed);
        rewind(file);
        text[fread(text, 1, sizeof text - 1, file)] = 0;
        fclose(file);
        readable = mml_read(text, &s, &why) && s.count > 150 && near(s.length, 16 * 240.0 / atoi(strstr(text, " t") + 2), 0.01);
        if (!readable) printf("%d 行目: %s（%.2f 秒）\n%s", why.line, why.why, s.length, text);
        song_free(&s);
    }
    check(readable, "てきとうな曲を 500 曲、全部読める。長さもそろっている");

    refuse("(ce", 1, ") がありません");
    refuse("()4", 1, "音がありません");
    refuse("(c4)", 1, "音の名前と");
    refuse("c | d", 1, "[ ] の中だけ");
    refuse("@f5 c", 1, "20 から");
    refuse("c\nd x", 2, "「x」は読めません");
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
        const char *const letters = "abcdefgr<>[]&.^+-@qwse,0123456789 lotvpkmA:#()|fuhgb\n";
        for (size_t j = 0; j < sizeof junk - 1; j++) junk[j] = letters[(size_t)rand() % strlen(letters)];
        junk[sizeof junk - 1] = 0;
        struct trouble trouble;
        if (mml_read(junk, &s, &trouble)) song_free(&s);
    }
    check(true, "でたらめな文字でも落ちない");
    printf(failed ? "だめでした\n" : "全部通りました\n");
    return failed != 0;
}
