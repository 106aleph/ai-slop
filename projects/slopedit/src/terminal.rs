//! 端末とのやりとり。

use crate::editor::Key;
use std::io::{self, Write};
use std::sync::atomic::{AtomicBool, Ordering};

static RESIZED: AtomicBool = AtomicBool::new(true);

extern "C" fn on_resize(_: libc::c_int) {
    RESIZED.store(true, Ordering::Relaxed);
}

/// 大きさが変わっていたら true（1 回だけ）
pub fn resized() -> bool {
    RESIZED.swap(false, Ordering::Relaxed)
}

pub fn size() -> (usize, usize) {
    // SAFETY: winsize は全部 0 でもよい形で、ioctl はそこに書くだけ
    let (ok, size) = unsafe {
        let mut size: libc::winsize = std::mem::zeroed();
        (libc::ioctl(libc::STDOUT_FILENO, libc::TIOCGWINSZ, &mut size) == 0, size)
    };
    if ok && size.ws_col > 0 { (size.ws_col.into(), size.ws_row.into()) } else { (80, 24) }
}

/// 1 文字ずつ受け取る形にする。なくなるときに、必ず元に戻す
pub struct Raw(libc::termios);

impl Raw {
    pub fn start() -> io::Result<Raw> {
        // SAFETY: termios は tcgetattr が全部うめる。うまくいかなければ使わない。
        // on_resize は、AtomicBool に書くだけなので、いつ呼ばれてもよい
        unsafe {
            let mut old: libc::termios = std::mem::zeroed();
            if libc::tcgetattr(libc::STDIN_FILENO, &mut old) != 0 {
                return Err(io::Error::other("端末の中で動かしてください"));
            }
            let mut raw = old;
            libc::cfmakeraw(&mut raw);
            raw.c_cc[libc::VMIN] = 0;
            raw.c_cc[libc::VTIME] = 1;
            if libc::tcsetattr(libc::STDIN_FILENO, libc::TCSAFLUSH, &raw) != 0 {
                return Err(io::Error::last_os_error());
            }
            libc::signal(libc::SIGWINCH, on_resize as *const () as libc::sighandler_t);
            // 別の画面に切りかえ、はりつけを見分けられるようにする
            print!("\x1b[?1049h\x1b[?2004h");
            Ok(Raw(old))
        }
    }
}

impl Drop for Raw {
    fn drop(&mut self) {
        print!("\x1b[?2004l\x1b[?1049l\x1b[?25h");
        let _ = io::stdout().flush();
        // SAFETY: 始めるときに受け取った値を、そのまま返すだけ
        unsafe { libc::tcsetattr(libc::STDIN_FILENO, libc::TCSAFLUSH, &self.0) };
    }
}

/// 届いたバイトを、キーに分ける。まだ途中のものは残しておく
#[derive(Default)]
pub struct Keys {
    bytes: Vec<u8>,
}

impl Keys {
    /// 読む。何も来なければ少しで戻る。端末がなくなったら false
    pub fn fill(&mut self) -> bool {
        let mut chunk = [0u8; 4096];
        // SAFETY: chunk の長さを正しく渡している
        let got = unsafe { libc::read(libc::STDIN_FILENO, chunk.as_mut_ptr().cast(), chunk.len()) };
        match usize::try_from(got) {
            Ok(n) => {
                self.bytes.extend_from_slice(&chunk[..n]);
                // 0 は「まだ何もない」か「端末がなくなった」
                // SAFETY: 番号を渡して、聞くだけ
                n > 0 || unsafe { libc::isatty(libc::STDIN_FILENO) == 1 && libc::getppid() != 1 }
            }
            Err(_) => io::Error::last_os_error().kind() == io::ErrorKind::Interrupted,
        }
    }

    /// まだキーになっていないバイトの数
    pub fn waiting(&self) -> usize {
        self.bytes.len()
    }

    /// 次のキー。`idle` は、しばらく何も届いていないこと（ESC だけが押されたと決められる）
    pub fn next(&mut self, idle: bool) -> Option<Key> {
        loop {
            let (key, used) = parse(&self.bytes, idle)?;
            self.bytes.drain(..used);
            if key.is_some() {
                return key;
            }
        }
    }
}

/// 頭のキーと、使ったバイト数。足りなければ None、知らないものは (None, 長さ)
fn parse(b: &[u8], idle: bool) -> Option<(Option<Key>, usize)> {
    const PASTE: &[u8] = b"\x1b[200~";
    const PASTED: &[u8] = b"\x1b[201~";
    let &first = b.first()?;
    if first != 0x1b {
        return match first {
            b'\r' | b'\n' => Some((Some(Key::Enter), 1)),
            b'\t' => Some((Some(Key::Char('\t')), 1)),
            0x7f | 0x08 => Some((Some(Key::Backspace), 1)),
            0..=0x1f => Some((Some(Key::Ctrl(char::from(first + 64).to_ascii_lowercase())), 1)),
            _ => {
                let size = match first {
                    0..=0x7f => 1,
                    0xc2..=0xdf => 2,
                    0xe0..=0xef => 3,
                    0xf0..=0xf4 => 4,
                    _ => return Some((None, 1)),
                };
                if b.len() < size && !idle {
                    return None;
                }
                let c = b.get(..size).and_then(|part| std::str::from_utf8(part).ok()).and_then(|s| s.chars().next());
                Some((c.map(Key::Char), if c.is_some() { size } else { 1 }))
            }
        };
    }
    if b.starts_with(PASTE) {
        let end = b.windows(PASTED.len()).position(|w| w == PASTED);
        // 終わりが来るまで待つ
        return end.map(|end| (Some(Key::Paste(String::from_utf8_lossy(&b[PASTE.len()..end]).into_owned())), end + PASTED.len()));
    }
    let end = match b.get(1) {
        None => return idle.then_some((Some(Key::Escape), 1)),
        Some(b'[') => b[2..].iter().position(|c| (0x40..=0x7e).contains(c)).map(|i| i + 3),
        Some(b'O') => (b.len() > 2).then_some(3),
        Some(_) => return Some((Some(Key::Escape), 1)),
    };
    let Some(end) = end else { return idle.then_some((None, b.len())) };
    let key = match &b[2..end] {
        b"A" => Some(Key::Up),
        b"B" => Some(Key::Down),
        b"C" => Some(Key::Right),
        b"D" => Some(Key::Left),
        b"H" | b"1~" | b"7~" => Some(Key::Home),
        b"F" | b"4~" | b"8~" => Some(Key::End),
        b"3~" => Some(Key::Delete),
        b"5~" => Some(Key::PageUp),
        b"6~" => Some(Key::PageDown),
        _ => None,
    };
    Some((key, end))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(chunks: &[&[u8]]) -> Vec<Key> {
        let mut keys = Keys::default();
        let mut out = vec![];
        for chunk in chunks {
            keys.bytes.extend_from_slice(chunk);
            out.extend(std::iter::from_fn(|| keys.next(false)));
        }
        out.extend(std::iter::from_fn(|| keys.next(true)));
        out
    }

    #[test]
    fn キーに分ける() {
        assert_eq!(read(&["a念\r\t".as_bytes()]), [Key::Char('a'), Key::Char('念'), Key::Enter, Key::Char('\t')]);
        assert_eq!(read(&[b"\xe5\xbf", b"\xb5"]), [Key::Char('念')], "字の途中で切れても");
        assert_eq!(read(&[b"\x1b[", b"A\x1bOB\x1b[3~\x1b[99;9~"]), [Key::Up, Key::Down, Key::Delete]);
        assert_eq!(read(&[b"\x1b"]), [Key::Escape]);
        assert_eq!(read(&[b"\x13\x00\x7f"]), [Key::Ctrl('s'), Key::Ctrl('@'), Key::Backspace]);
        assert_eq!(read(&[b"\x1b[200~\x11a\r", b"b\x1b[201~c"]), [Key::Paste("\x11a\rb".into()), Key::Char('c')], "はりつけの中の ^Q で、終わらない");
        assert_eq!(read(&[b"\xff\xe5a"]), [Key::Char('a')], "壊れた字は捨てる");
    }
}
