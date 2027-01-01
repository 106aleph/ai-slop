//! 文章そのもの。Rope という木で持つので、長い文章の真ん中に書いても速い。
//!
//! 場所は全部「先頭から何文字目か」で表す。

use std::sync::Arc;

const LEAF: usize = 512;

/// 木は作ったら変えない。変えるときは、通り道だけを新しく作る。だから、前の版を覚えておくのもただ同然。
#[derive(Clone, Debug)]
pub enum Node {
    Leaf { text: Arc<str>, chars: usize, lines: usize },
    Branch { left: Arc<Node>, right: Arc<Node>, chars: usize, lines: usize, depth: usize },
}

use Node::{Branch, Leaf};

/// 文字の番号を、バイトの番号に
fn byte_of(text: &str, at: usize) -> usize {
    text.char_indices().nth(at).map_or(text.len(), |(i, _)| i)
}

impl Node {
    fn leaf(text: &str) -> Arc<Node> {
        Arc::new(Leaf { text: text.into(), chars: text.chars().count(), lines: text.bytes().filter(|&b| b == b'\n').count() })
    }

    pub fn from_text(text: &str) -> Arc<Node> {
        if text.len() <= LEAF {
            return Node::leaf(text);
        }
        let mut middle = text.len() / 2;
        while !text.is_char_boundary(middle) {
            middle += 1;
        }
        Node::pair(Node::from_text(&text[..middle]), Node::from_text(&text[middle..]))
    }

    pub fn chars(&self) -> usize {
        match self {
            Leaf { chars, .. } | Branch { chars, .. } => *chars,
        }
    }

    /// 改行の数
    pub fn lines(&self) -> usize {
        match self {
            Leaf { lines, .. } | Branch { lines, .. } => *lines,
        }
    }

    fn depth(&self) -> usize {
        match self {
            Leaf { .. } => 0,
            Branch { depth, .. } => *depth,
        }
    }

    fn pair(left: Arc<Node>, right: Arc<Node>) -> Arc<Node> {
        let (chars, lines, depth) = (left.chars() + right.chars(), left.lines() + right.lines(), 1 + left.depth().max(right.depth()));
        Arc::new(Branch { left, right, chars, lines, depth })
    }

    /// つなぐ。左右の深さが 2 以上ちがわないようにする（AVL 木と同じ）
    pub fn join(a: Arc<Node>, b: Arc<Node>) -> Arc<Node> {
        if a.chars() == 0 {
            return b;
        }
        if b.chars() == 0 {
            return a;
        }
        if let (Leaf { text: x, .. }, Leaf { text: y, .. }) = (&*a, &*b)
            && x.len() + y.len() <= LEAF
        {
            return Node::leaf(&format!("{x}{y}"));
        }
        if a.depth() > b.depth() + 1
            && let Branch { left, right, .. } = &*a
        {
            return Node::balance(left.clone(), Node::join(right.clone(), b));
        }
        if b.depth() > a.depth() + 1
            && let Branch { left, right, .. } = &*b
        {
            return Node::balance(Node::join(a, left.clone()), right.clone());
        }
        Node::pair(a, b)
    }

    fn balance(a: Arc<Node>, b: Arc<Node>) -> Arc<Node> {
        if b.depth() > a.depth() + 1
            && let Branch { left, right, .. } = &*b
        {
            if left.depth() > right.depth()
                && let Branch { left: near, right: far, .. } = &**left
            {
                return Node::pair(Node::pair(a, near.clone()), Node::pair(far.clone(), right.clone()));
            }
            return Node::pair(Node::pair(a, left.clone()), right.clone());
        }
        if a.depth() > b.depth() + 1
            && let Branch { left, right, .. } = &*a
        {
            if right.depth() > left.depth()
                && let Branch { left: far, right: near, .. } = &**right
            {
                return Node::pair(Node::pair(left.clone(), far.clone()), Node::pair(near.clone(), b));
            }
            return Node::pair(left.clone(), Node::pair(right.clone(), b));
        }
        Node::pair(a, b)
    }

    pub fn split(self: &Arc<Node>, at: usize) -> (Arc<Node>, Arc<Node>) {
        match &**self {
            Leaf { text, .. } => {
                let (a, b) = text.split_at(byte_of(text, at));
                (Node::leaf(a), Node::leaf(b))
            }
            Branch { left, right, .. } if at < left.chars() => {
                let (a, b) = left.split(at);
                (a, Node::join(b, right.clone()))
            }
            Branch { left, right, .. } => {
                let (a, b) = right.split(at - left.chars());
                (Node::join(left.clone(), a), b)
            }
        }
    }

    /// 葉を、from 文字目から順に渡す。false が返ったらやめる
    fn walk(&self, from: usize, visit: &mut dyn FnMut(&str) -> bool) -> bool {
        match self {
            Leaf { text, .. } => visit(&text[byte_of(text, from)..]),
            Branch { left, right, .. } => (from >= left.chars() || left.walk(from, visit)) && right.walk(from.saturating_sub(left.chars()), visit),
        }
    }

    /// `line` 行目の始まり（0 から）
    fn line_start(&self, line: usize) -> usize {
        match self {
            _ if line == 0 => 0,
            Leaf { text, chars, .. } => text.chars().enumerate().filter(|&(_, c)| c == '\n').nth(line - 1).map_or(*chars, |(i, _)| i + 1),
            Branch { left, right, .. } if line > left.lines() => left.chars() + right.line_start(line - left.lines()),
            Branch { left, .. } => left.line_start(line),
        }
    }

    /// at 文字目までに、改行がいくつあるか
    fn lines_before(&self, at: usize) -> usize {
        match self {
            Leaf { text, .. } => text.chars().take(at).filter(|&c| c == '\n').count(),
            Branch { left, right, .. } if at > left.chars() => left.lines() + right.lines_before(at - left.chars()),
            Branch { left, .. } => left.lines_before(at),
        }
    }
}

/// 1 回ぶんの変更。元に戻すときに使う
struct Step {
    before: Arc<Node>,
    at_before: usize,
}

pub struct Buffer {
    root: Arc<Node>,
    undo: Vec<Step>,
    redo: Vec<Step>,
    /// 続けて打っているときに、つなげてよい場所
    typing: Option<usize>,
    saved: Arc<Node>,
}

impl Buffer {
    pub fn new(text: &str) -> Buffer {
        let root = Node::from_text(text);
        Buffer { saved: root.clone(), root, undo: vec![], redo: vec![], typing: None }
    }

    pub fn len(&self) -> usize {
        self.root.chars()
    }

    pub fn line_count(&self) -> usize {
        self.root.lines() + 1
    }

    pub fn line_start(&self, line: usize) -> usize {
        self.root.line_start(line)
    }

    /// 行の終わり。改行の手前
    pub fn line_end(&self, line: usize) -> usize {
        if line + 1 < self.line_count() { self.line_start(line + 1) - 1 } else { self.len() }
    }

    pub fn line_of(&self, at: usize) -> usize {
        self.root.lines_before(at)
    }

    pub fn slice(&self, from: usize, to: usize) -> String {
        let (mut out, mut left) = (String::new(), to.saturating_sub(from));
        self.root.walk(from, &mut |text| {
            let end = byte_of(text, left);
            out.push_str(&text[..end]);
            left -= text[..end].chars().count();
            left > 0
        });
        out
    }

    pub fn line(&self, line: usize) -> String {
        self.slice(self.line_start(line), self.line_end(line))
    }

    pub fn text(&self) -> String {
        self.slice(0, self.len())
    }

    pub fn char_at(&self, at: usize) -> Option<char> {
        self.slice(at, at + 1).chars().next()
    }

    /// from から to までを、text に入れかえる。場所の終わりを返す
    pub fn replace(&mut self, from: usize, to: usize, text: &str) -> usize {
        let end = from + text.chars().count();
        let one = from == to && text.chars().count() == 1 && text != "\n";
        // 続けて打った文字は、まとめて 1 回ぶんにする
        if !(one && self.typing == Some(from)) {
            self.undo.push(Step { before: self.root.clone(), at_before: to });
        }
        self.typing = one.then_some(end);
        self.redo.clear();
        let (head, rest) = self.root.split(from);
        let (_, tail) = rest.split(to - from);
        self.root = Node::join(Node::join(head, Node::from_text(text)), tail);
        end
    }

    /// カーソルが動いたら、次に打つ文字は別の 1 回ぶん
    pub fn pause(&mut self) {
        self.typing = None;
    }

    pub fn undo(&mut self, at: usize) -> Option<usize> {
        let step = self.undo.pop()?;
        self.redo.push(Step { before: std::mem::replace(&mut self.root, step.before), at_before: at });
        self.typing = None;
        Some(step.at_before)
    }

    pub fn redo(&mut self, at: usize) -> Option<usize> {
        let step = self.redo.pop()?;
        self.undo.push(Step { before: std::mem::replace(&mut self.root, step.before), at_before: at });
        self.typing = None;
        Some(step.at_before)
    }

    pub fn changed(&self) -> bool {
        !Arc::ptr_eq(&self.root, &self.saved)
    }

    pub fn mark_saved(&mut self) {
        self.saved = self.root.clone();
        self.typing = None;
    }

    /// from から後ろで、最初に見つかる場所。なければ頭から探す
    pub fn find(&self, needle: &str, from: usize) -> Option<usize> {
        if needle.is_empty() {
            return None;
        }
        let text = self.text();
        let start = byte_of(&text, from);
        let found = text[start..].find(needle).map(|i| i + start).or_else(|| text.find(needle))?;
        Some(text[..found].chars().count())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 深さがそろっていて、数が合っているか
    fn check(node: &Node) {
        if let Branch { left, right, chars, lines, depth } = node {
            check(left);
            check(right);
            assert_eq!(*chars, left.chars() + right.chars());
            assert_eq!(*lines, left.lines() + right.lines());
            assert_eq!(*depth, 1 + left.depth().max(right.depth()));
            assert!(left.depth().abs_diff(right.depth()) <= 2, "かたむきすぎ: {} と {}", left.depth(), right.depth());
        }
    }

    struct Dice(u64);
    impl Dice {
        fn roll(&mut self, n: usize) -> usize {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            (self.0 % n as u64) as usize
        }
    }

    #[test]
    fn でたらめに書いて_ただの文字列と比べる() {
        let mut dice = Dice(2687);
        let mut buffer = Buffer::new("");
        let mut plain: Vec<char> = vec![];
        let mut past = vec![plain.clone()];
        for turn in 0..4000 {
            let from = dice.roll(plain.len() + 1);
            let to = (from + if dice.roll(3) == 0 { dice.roll(300) } else { 0 }).min(plain.len());
            let size = if dice.roll(20) == 0 { dice.roll(3000) } else { 2 + dice.roll(40) };
            let text: String = (0..size).map(|_| ['a', 'あ', '\n', '🎉', ' '][dice.roll(5)]).collect();
            buffer.pause();
            assert_eq!(buffer.replace(from, to, &text), from + size);
            plain.splice(from..to, text.chars());
            past.push(plain.clone());
            if turn % 50 == 0 {
                check(&buffer.root);
                assert_eq!(buffer.text(), plain.iter().collect::<String>());
                let at = dice.roll(plain.len() + 1);
                assert_eq!(buffer.line_of(at), plain[..at].iter().filter(|&&c| c == '\n').count());
                let all: String = plain.iter().collect();
                let lines: Vec<&str> = all.split('\n').collect();
                assert_eq!(buffer.line_count(), lines.len());
                let line = dice.roll(lines.len());
                assert_eq!(buffer.line(line), lines[line]);
                assert_eq!(buffer.line_of(buffer.line_start(line)), line);
            }
        }
        // 全部戻して、全部やり直す
        for want in past.iter().rev().skip(1) {
            buffer.undo(0).unwrap();
            assert_eq!(buffer.len(), want.len());
        }
        assert!(buffer.undo(0).is_none() && buffer.len() == 0 && !buffer.changed());
        while buffer.redo(0).is_some() {}
        assert_eq!(buffer.text(), plain.iter().collect::<String>());
    }

    #[test]
    fn 続けて打った文字は_まとめて戻る() {
        let mut b = Buffer::new("");
        for (i, c) in "abc".chars().enumerate() {
            b.replace(i, i, &c.to_string());
        }
        b.replace(3, 3, "\n");
        b.replace(4, 4, "d");
        assert_eq!(b.undo(5), Some(4));
        assert_eq!(b.text(), "abc\n");
        b.undo(4);
        b.undo(3);
        assert_eq!(b.text(), "");
    }

    #[test]
    fn 大きな文章の真ん中でも速い() {
        let mut b = Buffer::new(&"念のため、書いておきます。\n".repeat(400_000));
        let middle = b.len() / 2;
        let start = std::time::Instant::now();
        for i in 0..10_000 {
            b.replace(middle + i, middle + i, "あ");
            b.line(b.line_of(middle + i));
        }
        assert!(start.elapsed().as_secs() < 10, "{:?}", start.elapsed());
        check(&b.root);
    }

    #[test]
    fn 探す() {
        let b = Buffer::new("たぶん、あ\nたぶん");
        assert_eq!(b.find("たぶん", 0), Some(0));
        assert_eq!(b.find("たぶん", 1), Some(6));
        assert_eq!(b.find("たぶん", 7), Some(0));
        assert_eq!(b.find("ない", 0), None);
    }
}
