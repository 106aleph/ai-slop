/* 端末を画面とキーボードにする。上下 2 つの点を、1 文字（▀）で描く。 */
#include "slop8.h"
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/ioctl.h>
#include <string.h>
#include <termios.h>
#include <unistd.h>

static struct termios before;
static bool raw;

void tty_stop(void) {
    if (!raw) return;
    raw = false;
    tcsetattr(STDIN_FILENO, TCSANOW, &before);
    printf("\033[0m\033[?25h\033[?1049l");
    fflush(stdout);
}

static void leave(int signal_number) {
    tty_stop();
    _exit(128 + signal_number);
}

bool tty_start(void) {
    if (!isatty(STDIN_FILENO) || !isatty(STDOUT_FILENO) || tcgetattr(STDIN_FILENO, &before)) return false;
    struct termios now = before;
    now.c_lflag &= (tcflag_t) ~(ICANON | ECHO);
    now.c_cc[VMIN] = 0;
    now.c_cc[VTIME] = 0;
    if (tcsetattr(STDIN_FILENO, TCSANOW, &now)) return false;
    raw = true;
    atexit(tty_stop);
    signal(SIGINT, leave);
    signal(SIGTERM, leave);
    printf("\033[?1049h\033[?25l\033[2J");
    return true;
}

int tty_keys(uint16_t *keys) {
    /* 端末は「離した」を教えてくれないので、押されてから少しの間だけ押していることにする */
    static int left[16], back;
    int order = 0;
    static const char *const MAP = "x123qweasdzc4rfv";
    char typed[64];
    const ssize_t n = read(STDIN_FILENO, typed, sizeof typed);
    for (int k = 0; k < 16; k++) if (left[k]) left[k]--;
    if (back) back--;
    for (ssize_t i = 0; i < n; i++) {
        char c = typed[i];
        if (c == 27) {
            if (i + 2 >= n || typed[i + 1] != '[') return -1;
            /* 矢印キーは、2 4 6 8 のキーとして扱う */
            const char arrow = typed[i + 2];
            c = arrow == 'A' ? '2' : arrow == 'B' ? 's' : arrow == 'C' ? 'e' : arrow == 'D' ? 'q' : 0;
            i += 2;
        }
        if (c == ' ') c = 'w';
        if (c == 'p' || c == '.') order = c;
        if (c == 127 || c == 8) back = 9;
        const char *found = c ? strchr(MAP, c) : NULL;
        if (found) left[found - MAP] = 9;
    }
    *keys = 0;
    for (int k = 0; k < 16; k++) if (left[k]) *keys = (uint16_t)(*keys | 1u << k);
    return order ? order : back ? 'b' : 0;
}

void tty_draw(const struct cpu *c, const char *title, const char *state) {
    static char out[WIDE * TALL * 4];
    char *at = out;
    static bool was;
    if (was != c->big) at += sprintf(at, "\033[0m\033[2J");
    was = c->big;
    const int wide = c->big ? WIDE : WIDE / 2, tall = c->big ? TALL : TALL / 2;
    struct winsize size = {0};
    /* 大きい画面が入らない端末では、横の 2 つの点も 1 文字にする */
    const int pack = c->big && !ioctl(STDOUT_FILENO, TIOCGWINSZ, &size) && size.ws_col && size.ws_col < WIDE ? 2 : 1;
    static const char *const QUARTER[16] = {" ", "▗", "▖", "▄", "▝", "▐", "▞", "▟", "▘", "▚", "▌", "▙", "▀", "▜", "▛", "█"};
    at += sprintf(at, "\033[H\033[38;5;120;48;5;22m");
    for (int y = 0; y < tall; y += 2) {
        for (int x = 0; x < wide; x += pack) {
            const int right = x + pack - 1;
            at += sprintf(at, "%s", QUARTER[c->screen[y][x] << 3 | c->screen[y][right] << 2 | c->screen[y + 1][x] << 1 | c->screen[y + 1][right]]);
        }
        at += sprintf(at, "\033[K\n");
    }
    at += sprintf(at, "\033[0m%.40s  %s\033[K%s", title, state, c->sound ? "\a" : "");
    fwrite(out, 1, (size_t)(at - out), stdout);
    fflush(stdout);
}
