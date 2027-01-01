//! 前に出てきたところを探して「何文字前から何文字」に置き換え、よく出るものに短い符号を付ける。
use crate::bits::Writer;
use crate::huffman::{codes, lengths};
use crate::{DISTANCES, LENGTHS, ORDER};

const WINDOW: usize = 32 * 1024;
const LONGEST: usize = 258;
/// 1 つのかたまりに入れる記号の数。ここで符号の表を作り直す
const BLOCK: usize = 40_000;

#[derive(Clone, Copy)]
enum Piece {
    Byte(u8),
    Copy { length: u16, distance: u16 },
}

/// 同じ 3 文字で始まるところを、新しい順にたどれるようにしておく。
struct Finder<'a> {
    data: &'a [u8],
    head: Vec<u32>,
    before: Vec<u32>,
    tries: usize,
}

const NOWHERE: u32 = u32::MAX;

impl Finder<'_> {
    fn hash(&self, at: usize) -> usize {
        let d = self.data;
        ((u32::from(d[at]) << 16 | u32::from(d[at + 1]) << 8 | u32::from(d[at + 2])).wrapping_mul(0x9e37_79b1) >> 17) as usize
    }
    fn add(&mut self, at: usize) {
        if at + 3 <= self.data.len() {
            let hash = self.hash(at);
            self.before[at % WINDOW] = self.head[hash];
            self.head[hash] = at as u32;
        }
    }
    fn longest(&self, at: usize) -> Option<(usize, usize)> {
        let most = LONGEST.min(self.data.len() - at);
        if most < 3 {
            return None;
        }
        let mut best = (2, 0);
        let mut from = self.head[self.hash(at)];
        for _ in 0..self.tries {
            if from == NOWHERE || at - from as usize > WINDOW {
                break;
            }
            let old = from as usize;
            if self.data[old + best.0.min(most - 1)] == self.data[at + best.0.min(most - 1)] {
                let same = self.data[old..].iter().zip(&self.data[at..at + most]).take_while(|(a, b)| a == b).count();
                if same > best.0 {
                    best = (same, at - old);
                    if same == most {
                        break;
                    }
                }
            }
            let next = self.before[old % WINDOW];
            // 輪のように使い回しているので、新しいほうへ戻ったら、そこで終わり
            if next != NOWHERE && next >= from {
                break;
            }
            from = next;
        }
        (best.1 > 0).then_some(best)
    }
}

/// level は 1（速い）から 9（よく縮む）。0 なら縮めない。
pub fn deflate(data: &[u8], level: u8) -> Vec<u8> {
    let mut writer = Writer::default();
    if level == 0 {
        store(&mut writer, data, true);
        return writer.out;
    }
    let tries = [0, 4, 8, 16, 32, 64, 128, 256, 1024, 4096][usize::from(level.min(9))];
    let mut finder = Finder { data, head: vec![NOWHERE; 1 << 15], before: vec![NOWHERE; WINDOW], tries };
    let mut pieces = Vec::with_capacity(BLOCK);
    let (mut at, mut start) = (0, 0);
    while at < data.len() {
        let found = finder.longest(at);
        finder.add(at);
        // 1 文字ずらしたほうが長く見つかるなら、そちらにする
        let better_next = level >= 4 && found.is_some_and(|(length, _)| length < 64 && at + 1 < data.len() && finder.longest(at + 1).is_some_and(|(next, _)| next > length));
        match found.filter(|(length, distance)| !better_next && (*length > 3 || *distance < 4096)) {
            Some((length, distance)) => {
                pieces.push(Piece::Copy { length: length as u16, distance: distance as u16 });
                (at + 1..at + length).for_each(|i| finder.add(i));
                at += length;
            }
            None => {
                pieces.push(Piece::Byte(data[at]));
                at += 1;
            }
        }
        if pieces.len() >= BLOCK && at < data.len() {
            block(&mut writer, &pieces, &data[start..at], false);
            pieces.clear();
            start = at;
        }
    }
    block(&mut writer, &pieces, &data[start..], true);
    writer.align();
    writer.out
}

fn store(writer: &mut Writer, data: &[u8], last: bool) {
    let parts = data.chunks(65535).count().max(1);
    for i in 0..parts {
        let part = &data[i * 65535..data.len().min((i + 1) * 65535)];
        writer.put(u32::from(last && i + 1 == parts), 3);
        writer.align();
        writer.put(part.len() as u32, 16);
        writer.put(!(part.len() as u32) & 0xffff, 16);
        writer.out.extend_from_slice(part);
    }
}

fn symbol(table: &[(u16, u8)], value: u16) -> usize {
    table.partition_point(|(low, _)| *low <= value) - 1
}

fn fixed() -> (Vec<u8>, Vec<u8>) {
    ((0..288).map(|i| match i { 0..144 => 8, 144..256 => 9, 256..280 => 7, _ => 8 }).collect(), vec![5; 30])
}

/// 符号の長さの並びを、くり返しをまとめて短くする。(記号, 続けて書く値, そのビットの数)
fn run_lengths(all: &[u8]) -> Vec<(usize, u32, u32)> {
    let mut out = Vec::new();
    let mut at = 0;
    while at < all.len() {
        let value = all[at];
        let run = all[at..].iter().take_while(|l| **l == value).count();
        if value == 0 && run >= 3 {
            let n = run.min(138);
            out.push(if n <= 10 { (17, n as u32 - 3, 3) } else { (18, n as u32 - 11, 7) });
            at += n;
        } else {
            out.push((usize::from(value), 0, 0));
            at += 1;
            let n = (run - 1).min(6);
            if value != 0 && n >= 3 {
                out.push((16, n as u32 - 3, 2));
                at += n;
            }
        }
    }
    out
}

/// そのまま、決まった符号、作った符号の 3 通りのうち、いちばん短くなるもので書く。
fn block(writer: &mut Writer, pieces: &[Piece], raw: &[u8], last: bool) {
    let mut letters = [0u32; 286];
    let mut distances = [0u32; 30];
    letters[256] = 1;
    let mut extra = 0u64;
    for piece in pieces {
        match *piece {
            Piece::Byte(byte) => letters[usize::from(byte)] += 1,
            Piece::Copy { length, distance } => {
                let (l, d) = (symbol(&LENGTHS, length), symbol(&DISTANCES, distance));
                letters[257 + l] += 1;
                distances[d] += 1;
                extra += u64::from(LENGTHS[l].1 + DISTANCES[d].1);
            }
        }
    }
    let size = |lengths: &[u8], counts: &[u32]| counts.iter().zip(lengths).map(|(n, l)| u64::from(*n) * u64::from(*l)).sum::<u64>();
    let (fixed_letters, fixed_distances) = fixed();
    let (own_letters, mut own_distances) = (lengths(&letters, 15), lengths(&distances, 15));
    if own_distances.iter().all(|l| *l == 0) {
        own_distances[0] = 1;
    }
    let letter_count = own_letters.iter().rposition(|l| *l > 0).map_or(257, |i| (i + 1).max(257));
    let distance_count = own_distances.iter().rposition(|l| *l > 0).map_or(1, |i| i + 1);
    let runs = run_lengths(&[&own_letters[..letter_count], &own_distances[..distance_count]].concat());
    let mut run_counts = [0u32; 19];
    runs.iter().for_each(|(symbol, ..)| run_counts[*symbol] += 1);
    let run_lengths = lengths(&run_counts, 7);
    let run_count = ORDER.iter().rposition(|i| run_lengths[*i] > 0).map_or(4, |i| (i + 1).max(4));

    let head = 14 + 3 * run_count as u64 + runs.iter().map(|(s, _, bits)| u64::from(run_lengths[*s]) + u64::from(*bits)).sum::<u64>();
    let own = head + size(&own_letters, &letters) + size(&own_distances, &distances) + extra;
    let ready = size(&fixed_letters, &letters) + size(&fixed_distances, &distances) + extra;
    let plain = (raw.len() as u64 + 5 * (raw.len() as u64 / 65535 + 1)) * 8;
    if plain < own.min(ready) {
        store(writer, raw, last);
        return;
    }
    writer.put(u32::from(last), 1);
    let (letter_lengths, distance_lengths) = if ready <= own {
        writer.put(1, 2);
        (fixed_letters, fixed_distances)
    } else {
        writer.put(2, 2);
        writer.put(letter_count as u32 - 257, 5);
        writer.put(distance_count as u32 - 1, 5);
        writer.put(run_count as u32 - 4, 4);
        ORDER[..run_count].iter().for_each(|i| writer.put(u32::from(run_lengths[*i]), 3));
        let run_codes = codes(&run_lengths);
        for (symbol, value, bits) in runs {
            writer.put(run_codes[symbol], u32::from(run_lengths[symbol]));
            writer.put(value, bits);
        }
        (own_letters, own_distances)
    };
    let (letter_codes, distance_codes) = (codes(&letter_lengths), codes(&distance_lengths));
    let letter = |writer: &mut Writer, symbol: usize| writer.put(letter_codes[symbol], u32::from(letter_lengths[symbol]));
    for piece in pieces {
        match *piece {
            Piece::Byte(byte) => letter(writer, usize::from(byte)),
            Piece::Copy { length, distance } => {
                let (l, d) = (symbol(&LENGTHS, length), symbol(&DISTANCES, distance));
                letter(writer, 257 + l);
                writer.put(u32::from(length - LENGTHS[l].0), u32::from(LENGTHS[l].1));
                writer.put(distance_codes[d], u32::from(distance_lengths[d]));
                writer.put(u32::from(distance - DISTANCES[d].0), u32::from(DISTANCES[d].1));
            }
        }
    }
    letter(writer, 256);
}
