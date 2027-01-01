//! キーを受け取って、画面を作る。端末のことは何も知らないので、そのままテストできる。

use crate::buffer::Buffer;
use crate::width;
use std::path::PathBuf;

#[derive(Clone, Debug, PartialEq)]
pub enum Key {
    Char(char),
    Ctrl(char),
    Enter,
    Backspace,
    Delete,
    Escape,
    Up,
    Down,
    Left,
    Right,
    Home,
    End,
    PageUp,
    PageDown,
    /// はりつけ
    Paste(String),
}

enum Ask {
    Find { from: usize },
    Goto,
    SaveAs,
    Replace { old: Option<String> },
}

pub struct Editor {
    pub buffer: Buffer,
    pub path: Option<PathBuf>,
    pub size: (usize, usize),
    pub done: bool,
    at: usize,
    /// 上下に動いても、覚えておく桁
    wish: Option<usize>,
    anchor: Option<usize>,
    top: usize,
    left: usize,
    clip: String,
    message: String,
    ask: Option<(Ask, String)>,
    last: String,
    sure: bool,
}

/// スロップな言葉。出てくると、色がつく
const SLOP: &[&str] = &["念のため", "なお、", "以上です", "たぶん", "重要なのは", "いかがでしたか", "包括的", "シームレス", "と言えるでしょう", "ことが重要です"];

const HELP: &str = "^S 保存 ^Q 終わる ^F 探す ^R 入れかえる ^G 行へ ^L 次のスロップ ^Z 戻す ^Y やり直す ^Space 選ぶ ^C 写す ^X 切る ^V はる";

impl Editor {
    pub fn new(text: &str, path: Option<PathBuf>, size: (usize, usize)) -> Editor {
        let message = HELP.into();
        Editor { buffer: Buffer::new(text), path, size, done: false, at: 0, wish: None, anchor: None, top: 0, left: 0, clip: String::new(), message, ask: None, last: String::new(), sure: false }
    }

    fn rows(&self) -> usize {
        self.size.1.saturating_sub(2).max(1)
    }

    fn selection(&self) -> Option<(usize, usize)> {
        self.anchor.map(|a| (a.min(self.at), a.max(self.at))).filter(|(a, b)| a < b)
    }

    /// いまの桁
    fn column(&self) -> usize {
        width::text(&self.buffer.slice(self.buffer.line_start(self.buffer.line_of(self.at)), self.at))
    }

    /// その行の、その桁にいちばん近い場所
    fn place(&self, line: usize, column: usize) -> usize {
        let (mut at, mut now) = (self.buffer.line_start(line), 0);
        for c in self.buffer.line(line).chars() {
            let w = width::of(c, now);
            if now + w > column {
                break;
            }
            now += w;
            at += 1;
        }
        at
    }

    fn insert(&mut self, text: &str) {
        let (from, to) = self.selection().unwrap_or((self.at, self.at));
        self.at = self.buffer.replace(from, to, text);
        self.anchor = None;
    }

    fn vertical(&mut self, by: isize) {
        let column = self.wish.unwrap_or_else(|| self.column());
        self.wish = Some(column);
        let line = self.buffer.line_of(self.at).saturating_add_signed(by).min(self.buffer.line_count() - 1);
        self.at = self.place(line, column);
    }

    /// 重なる文字（濁点など）の途中で止まらないように、1 つ動く
    fn step(&self, forward: bool) -> usize {
        let zero = |at: usize| self.buffer.char_at(at).is_some_and(|c| width::of(c, 0) == 0);
        let mut at = self.at;
        loop {
            at = if forward { (at + 1).min(self.buffer.len()) } else { at.saturating_sub(1) };
            if at == 0 || at == self.buffer.len() || !zero(at) {
                return at;
            }
        }
    }

    pub fn press(&mut self, key: Key) {
        if self.ask.is_some() {
            return self.answer(key);
        }
        let sure = std::mem::take(&mut self.sure);
        self.message.clear();
        if !matches!(key, Key::Up | Key::Down | Key::PageUp | Key::PageDown) {
            self.wish = None;
        }
        if !matches!(key, Key::Char(_)) {
            self.buffer.pause();
        }
        let page = self.rows() as isize - 1;
        match key {
            Key::Char(c) => self.insert(&c.to_string()),
            Key::Paste(text) => self.insert(&text.replace("\r\n", "\n").replace('\r', "\n")),
            Key::Enter => {
                // 前の行の字下げを、引きつぐ
                let line = self.buffer.line(self.buffer.line_of(self.at));
                let before = self.at - self.buffer.line_start(self.buffer.line_of(self.at));
                let indent: String = line.chars().take(before).take_while(|c| matches!(c, ' ' | '\t' | '　')).collect();
                self.insert(&format!("\n{indent}"));
            }
            Key::Backspace | Key::Delete => {
                let other = self.step(key == Key::Delete);
                let (from, to) = self.selection().unwrap_or((self.at.min(other), self.at.max(other)));
                if from < to {
                    self.at = self.buffer.replace(from, to, "");
                }
                self.anchor = None;
            }
            Key::Up => self.vertical(-1),
            Key::Down => self.vertical(1),
            Key::PageUp => self.vertical(-page),
            Key::PageDown => self.vertical(page),
            Key::Left => self.at = self.step(false),
            Key::Right => self.at = self.step(true),
            Key::Home => self.at = self.buffer.line_start(self.buffer.line_of(self.at)),
            Key::End => self.at = self.buffer.line_end(self.buffer.line_of(self.at)),
            Key::Escape => self.anchor = None,
            Key::Ctrl('@') => self.anchor = if self.anchor.is_some() { None } else { Some(self.at) },
            Key::Ctrl('a') => (self.anchor, self.at) = (Some(0), self.buffer.len()),
            Key::Ctrl('c' | 'x' | 'k') => {
                // 選んでいなければ、その行
                let line = self.buffer.line_of(self.at);
                let (from, to) = self.selection().unwrap_or((self.buffer.line_start(line), (self.buffer.line_end(line) + 1).min(self.buffer.len())));
                self.clip = self.buffer.slice(from, to);
                if key != Key::Ctrl('c') && from < to {
                    self.at = self.buffer.replace(from, to, "");
                }
                self.anchor = None;
                self.message = format!("{} 文字", self.clip.chars().count());
            }
            Key::Ctrl('v') => self.insert(&self.clip.clone()),
            Key::Ctrl('z' | 'y') => {
                let moved = if key == Key::Ctrl('z') { self.buffer.undo(self.at) } else { self.buffer.redo(self.at) };
                match moved {
                    Some(at) => self.at = at.min(self.buffer.len()),
                    None => self.message = "これ以上ありません".into(),
                }
                self.anchor = None;
            }
            Key::Ctrl('f') => self.ask = Some((Ask::Find { from: self.at }, String::new())),
            Key::Ctrl('n') => self.find(&self.last.clone(), self.at + 1),
            Key::Ctrl('r') => self.ask = Some((Ask::Replace { old: None }, String::new())),
            Key::Ctrl('l') => self.next_slop(),
            Key::Ctrl('g') => self.ask = Some((Ask::Goto, String::new())),
            Key::Ctrl('s') if self.path.is_none() => self.ask = Some((Ask::SaveAs, String::new())),
            Key::Ctrl('s') => self.save(),
            Key::Ctrl('q') if self.buffer.changed() && !sure => {
                self.sure = true;
                self.message = "まだ保存していません。もう一度 ^Q で、捨てて終わります".into();
            }
            Key::Ctrl('q') => self.done = true,
            Key::Ctrl(_) => self.message = HELP.into(),
        }
    }

    fn answer(&mut self, key: Key) {
        let Some((ask, mut text)) = self.ask.take() else { return };
        match key {
            Key::Escape | Key::Ctrl('q' | 'c') => {
                if let Ask::Find { from } = ask {
                    self.at = from;
                }
                return;
            }
            Key::Enter => return self.decide(ask, text),
            Key::Char(c) => text.push(c),
            Key::Paste(more) => text.push_str(more.lines().next().unwrap_or("")),
            Key::Backspace => drop(text.pop()),
            _ => {}
        }
        // 探すときは、打つたびに動く
        if let Ask::Find { from } = ask {
            self.at = self.buffer.find(&text, from).unwrap_or(from);
        }
        self.ask = Some((ask, text));
    }

    fn decide(&mut self, ask: Ask, text: String) {
        match ask {
            Ask::Find { from } => self.find(&text, from),
            Ask::Goto => match text.trim().parse::<usize>() {
                Ok(line) => self.at = self.buffer.line_start(line.clamp(1, self.buffer.line_count()) - 1),
                Err(_) => self.message = "行の番号を、数字で書いてください".into(),
            },
            Ask::SaveAs if text.trim().is_empty() => self.message = "名前がないので、保存しませんでした".into(),
            Ask::SaveAs => {
                let path = PathBuf::from(text.trim());
                if path.exists() {
                    self.message = format!("「{}」はもうあるので、保存しませんでした", path.display());
                } else {
                    self.path = Some(path);
                    self.save();
                }
            }
            Ask::Replace { old: None } if text.is_empty() => {}
            Ask::Replace { old: None } => self.ask = Some((Ask::Replace { old: Some(text) }, String::new())),
            Ask::Replace { old: Some(old) } => {
                let (from, to) = self.selection().unwrap_or((0, self.buffer.len()));
                let before = self.buffer.slice(from, to);
                let count = before.matches(&old).count();
                if count > 0 {
                    // 1 回で元に戻せるように、まとめて入れかえる
                    self.at = self.buffer.replace(from, to, &before.replace(&old, &text));
                    self.anchor = None;
                }
                self.message = format!("{count} か所を入れかえました");
            }
        }
    }

    fn find(&mut self, text: &str, from: usize) {
        match self.buffer.find(text, from.min(self.buffer.len())) {
            Some(at) => self.at = at,
            None => self.message = format!("「{text}」は、ありません"),
        }
        self.last = text.into();
    }

    /// 次のスロップへ飛んで、選ぶ。そのまま Delete で消せる。終わりまで来たら、頭に戻る
    fn next_slop(&mut self) {
        let nearest = |from: usize| SLOP.iter().filter_map(|word| self.buffer.find(word, from).filter(|at| *at >= from).map(|at| (at, word.chars().count()))).min();
        match nearest(self.at.min(self.buffer.len())).or_else(|| nearest(0)) {
            Some((at, size)) => {
                let all: usize = SLOP.iter().map(|word| self.buffer.text().matches(word).count()).sum();
                (self.anchor, self.at) = (Some(at), at + size);
                self.message = format!("スロップは、全部で {all} か所です");
            }
            None => self.message = "スロップは、もうありません".into(),
        }
    }

    fn save(&mut self) {
        let Some(path) = &self.path else { return };
        self.message = match crate::file::write(path, &self.buffer.text()) {
            Ok(()) => {
                self.buffer.mark_saved();
                "保存しました".into()
            }
            Err(why) => format!("保存できませんでした: {why}"),
        };
    }

    /// カーソルが見えるように、画面を動かす
    fn scroll(&mut self, gutter: usize) {
        let line = self.buffer.line_of(self.at);
        self.top = self.top.clamp((line + 1).saturating_sub(self.rows()), line);
        let (column, room) = (self.column(), self.size.0.saturating_sub(gutter + 2).max(1));
        self.left = self.left.clamp((column + 1).saturating_sub(room), column);
    }

    /// 画面を、端末に送る文字にする
    pub fn draw(&mut self) -> String {
        let gutter = self.buffer.line_count().to_string().len().max(3) + 1;
        self.scroll(gutter);
        let (width, room) = (self.size.0, self.size.0.saturating_sub(gutter));
        let selected = self.selection();
        let mut out = String::from("\x1b[?25l\x1b[H");
        for row in 0..self.rows() {
            let line = self.top + row;
            out.push_str("\x1b[0m\x1b[K");
            if line < self.buffer.line_count() {
                out.push_str(&format!("\x1b[2m{:>1$} \x1b[0m", line + 1, gutter - 1));
                self.draw_line(&mut out, line, room, selected);
            } else {
                out.push_str("\x1b[2m~\x1b[0m");
            }
            out.push_str("\r\n");
        }
        let (line, count) = (self.buffer.line_of(self.at), self.buffer.line_count());
        let name = self.path.as_ref().map_or("（名前なし）".into(), |p| p.display().to_string());
        let status = format!(" {}{}  {}/{} 行  {} 桁  {} 文字", name, if self.buffer.changed() { " *" } else { "" }, line + 1, count, self.column() + 1, self.buffer.len());
        out.push_str(&format!("\x1b[0m\x1b[K\x1b[7m{}\x1b[0m\r\n\x1b[K", fit(&status, width, true)));
        let prompt = self.ask.as_ref().map(|(ask, text)| {
            let title = match ask {
                Ask::Find { .. } => "探す".into(),
                Ask::Goto => "何行目へ".into(),
                Ask::SaveAs => "保存する名前".into(),
                Ask::Replace { old: None } => "入れかえる言葉".into(),
                Ask::Replace { old: Some(old) } => format!("「{old}」を何に"),
            };
            format!("{title}: {text}")
        });
        let bottom = fit(prompt.as_ref().unwrap_or(&self.message), width.saturating_sub(1), false);
        out.push_str(&bottom);
        let (x, y) = if prompt.is_some() { (width::text(&bottom), self.size.1.max(1) - 1) } else { (gutter + self.column() - self.left, line - self.top) };
        out.push_str(&format!("\x1b[{};{}H\x1b[?25h", y + 1, x + 1));
        out
    }

    fn draw_line(&self, out: &mut String, line: usize, room: usize, selected: Option<(usize, usize)>) {
        let text = self.buffer.line(line);
        let start = self.buffer.line_start(line);
        // 文字ごとの色。0 はふつう、1 はスロップ、2 は見つけたもの
        let mut paint = vec![0u8; text.chars().count()];
        let needle = match &self.ask {
            Some((Ask::Find { .. }, text)) => text.as_str(),
            _ => "",
        };
        for (word, color) in SLOP.iter().map(|w| (*w, 1)).chain((!needle.is_empty()).then_some((needle, 2))) {
            for (byte, _) in text.match_indices(word) {
                let from = text[..byte].chars().count();
                paint[from..from + word.chars().count()].fill(color);
            }
        }
        let (mut column, mut before) = (0, "\x1b[0m");
        for (i, c) in text.chars().enumerate() {
            let w = width::of(c, column);
            let from = column;
            column += w;
            if column <= self.left && (w > 0 || self.left > 0) {
                continue;
            }
            if column > self.left + room {
                break;
            }
            let picked = selected.is_some_and(|(a, b)| (a..b).contains(&(start + i)));
            let style = match (picked, paint[i]) {
                (true, _) => "\x1b[0;7m",
                (_, 1) => "\x1b[0;33;4m",
                (_, 2) => "\x1b[0;30;43m",
                _ => "\x1b[0m",
            };
            if style != before {
                out.push_str(style);
                before = style;
            }
            match c {
                // 左の端で半分だけ見える字は、空白にする
                _ if from < self.left => out.push_str(&" ".repeat(column - self.left)),
                '\t' => out.push_str(&" ".repeat(w)),
                // 端末への命令になってしまわないように、見える形にする
                c if (c as u32) < 32 => out.extend(['^', char::from(c as u8 + 64)]),
                c if c.is_control() => out.push_str("^?"),
                c => out.push(c),
            }
        }
        out.push_str("\x1b[0m");
    }
}

/// 幅に合わせて切る。`fill` なら、足りない分を空白でうめる
fn fit(text: &str, width: usize, fill: bool) -> String {
    let (mut out, mut used) = (String::new(), 0);
    for c in text.chars().map(|c| if c.is_control() { '?' } else { c }) {
        let w = width::of(c, used);
        if used + w > width {
            break;
        }
        used += w;
        out.push(c);
    }
    if fill {
        out.push_str(&" ".repeat(width - used));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn editor(text: &str) -> Editor {
        Editor::new(text, None, (40, 8))
    }

    fn keys(e: &mut Editor, text: &str) {
        text.chars().for_each(|c| e.press(Key::Char(c)));
    }

    /// 色をのぞいた画面と、カーソルの場所
    fn screen(e: &mut Editor) -> (Vec<String>, String) {
        let (mut text, mut last, mut out) = (String::new(), String::new(), e.draw());
        out = out.replace("\r\n", "\n");
        let mut chars = out.chars();
        while let Some(c) = chars.next() {
            if c != '\x1b' {
                text.push(c);
                continue;
            }
            let mut code = String::new();
            for c in chars.by_ref().skip(1) {
                code.push(c);
                if c.is_ascii_alphabetic() {
                    break;
                }
            }
            if code.ends_with('H') {
                last = code;
            }
        }
        (text.split('\n').map(|l| l.trim_end().to_string()).collect(), last)
    }

    #[test]
    fn 書いて_消して_戻す() {
        let mut e = editor("");
        keys(&mut e, "  あい");
        e.press(Key::Enter);
        keys(&mut e, "う");
        assert_eq!(e.buffer.text(), "  あい\n  う", "字下げを引きつぐ");
        e.press(Key::Home);
        e.press(Key::Backspace);
        assert_eq!(e.buffer.text(), "  あい  う");
        for _ in 0..4 {
            e.press(Key::Ctrl('z'));
        }
        assert_eq!(e.buffer.text(), "");
        for _ in 0..4 {
            e.press(Key::Ctrl('y'));
        }
        assert_eq!(e.buffer.text(), "  あい  う");
    }

    #[test]
    fn 上下に動いても_桁を覚えている() {
        let mut e = editor("日本語です\na\nabcdefgh");
        (0..3).for_each(|_| e.press(Key::Right));
        e.press(Key::Down);
        assert_eq!(e.at, 7);
        e.press(Key::Down);
        assert_eq!(e.at, 8 + 6, "3 文字の日本語は、6 桁");
        e.press(Key::PageUp);
        assert_eq!(e.at, 3);
    }

    #[test]
    fn 選んで_切って_はる() {
        let mut e = editor("一行目\n二行目\n");
        e.press(Key::Ctrl('x'));
        e.press(Key::Down);
        e.press(Key::Ctrl('v'));
        assert_eq!(e.buffer.text(), "二行目\n一行目\n");
        e.press(Key::Ctrl('a'));
        keys(&mut e, "x");
        assert_eq!(e.buffer.text(), "x");
        e.press(Key::Paste("a\r\nb\rc".into()));
        assert_eq!(e.buffer.text(), "xa\nb\nc");
    }

    #[test]
    fn 次のスロップへ飛んで_消せる() {
        let mut e = editor("はい。たぶん、\nなお、念のため書く");
        for (from, to) in [(3, 6), (8, 11), (11, 15), (3, 6)] {
            e.press(Key::Ctrl('l'));
            assert_eq!(e.selection(), Some((from, to)));
        }
        assert_eq!(e.message, "スロップは、全部で 3 か所です");
        for _ in 0..3 {
            e.press(Key::Delete);
            e.press(Key::Ctrl('l'));
        }
        assert_eq!((e.buffer.text().as_str(), e.message.as_str()), ("はい。、\n書く", "スロップは、もうありません"));
    }

    #[test]
    fn 探す_入れかえる_行へ() {
        let mut e = editor("たぶん\nはい\nたぶん\nたぶん");
        e.press(Key::Ctrl('f'));
        keys(&mut e, "たぶん");
        e.press(Key::Enter);
        e.press(Key::Ctrl('n'));
        assert_eq!(e.at, 7);
        e.press(Key::Ctrl('r'));
        keys(&mut e, "たぶん");
        e.press(Key::Enter);
        keys(&mut e, "きっと");
        e.press(Key::Enter);
        assert_eq!((e.buffer.text().as_str(), e.message.as_str()), ("きっと\nはい\nきっと\nきっと", "3 か所を入れかえました"));
        e.press(Key::Ctrl('z'));
        assert_eq!(e.buffer.text(), "たぶん\nはい\nたぶん\nたぶん");
        e.press(Key::Ctrl('g'));
        keys(&mut e, "99");
        e.press(Key::Enter);
        assert_eq!(e.buffer.line_of(e.at), 3);
    }

    #[test]
    fn 保存していなければ_すぐには終わらない() {
        let mut e = editor("");
        keys(&mut e, "a");
        e.press(Key::Ctrl('q'));
        assert!(!e.done);
        keys(&mut e, "b");
        e.press(Key::Ctrl('q'));
        assert!(!e.done, "間に何かしたら、もう一度聞く");
        e.press(Key::Ctrl('q'));
        assert!(e.done);
    }

    #[test]
    fn 画面() {
        let mut e = editor("日本\tx\n\x1b[31m赤\n");
        let (lines, cursor) = screen(&mut e);
        assert_eq!(lines[0], "  1 日本    x");
        assert_eq!(lines[1], "  2 ^[[31m赤", "文章の中の命令は、効かない");
        assert_eq!(lines[3], "~");
        assert!(lines[6].starts_with(" （名前なし）  1/3 行  1 桁"), "{}", lines[6]);
        assert_eq!(cursor, "1;5H");
        e.press(Key::End);
        assert_eq!(screen(&mut e).1, "1;14H");
    }

    #[test]
    fn どんなキーを押しても_画面からはみ出さない() {
        let mut seed = 2687u32;
        let mut roll = |n: usize| {
            seed = seed.wrapping_mul(1103515245).wrapping_add(12345);
            (seed >> 16) as usize % n
        };
        let mut e = editor("日本語の長い長い長い長い長い長い長い長い長い行\n\tタブ\n\nか\u{3099}\u{3099}\n");
        let all = [Key::Enter, Key::Backspace, Key::Delete, Key::Escape, Key::Up, Key::Down, Key::Left, Key::Right, Key::Home, Key::End, Key::PageUp, Key::PageDown, Key::Paste("x\ny🎉".into())];
        for _ in 0..20_000 {
            let key = match roll(4) {
                0 => Key::Char(['a', '　', 'た', '\t', '\u{3099}', '1'][roll(6)]),
                1 => Key::Ctrl(['@', 'a', 'c', 'x', 'v', 'z', 'y', 'f', 'n', 'r', 'g', 'q', 'p'][roll(13)]),
                _ => all[roll(all.len())].clone(),
            };
            e.size = (roll(60), roll(12));
            e.press(key);
            assert!(e.at <= e.buffer.len());
            let size = e.size;
            let (lines, cursor) = screen(&mut e);
            let gutter = e.buffer.line_count().to_string().len().max(3) + 1;
            assert!(lines.iter().all(|l| width::text(l) <= size.0.max(gutter)), "{size:?} {lines:?}");
            let row: usize = cursor.split(';').next().unwrap().parse().unwrap();
            assert!(row <= size.1.max(3), "{size:?} {cursor}");
            if e.buffer.len() > 3000 {
                e = editor("もう一度");
            }
        }
    }
}
