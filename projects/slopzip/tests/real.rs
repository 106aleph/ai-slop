//! 本物の gzip と、行きと帰りの両方で答え合わせをする。
use slopzip::gzip::{compress, crc32, decompress};
use slopzip::Broken;
use std::io::Write;
use std::process::{Command, Stdio};

const BIG: usize = 1 << 28;

fn real(args: &[&str], data: &[u8]) -> Vec<u8> {
    let mut child = Command::new("gzip").args(args).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().expect("gzip が要ります");
    let mut stdin = child.stdin.take().unwrap();
    let copy = data.to_vec();
    let feed = std::thread::spawn(move || stdin.write_all(&copy));
    let out = child.wait_with_output().unwrap();
    let _ = feed.join().unwrap();
    assert!(out.status.success(), "本物の gzip が受け取らない");
    out.stdout
}

struct Dice(u64);
impl Dice {
    fn roll(&mut self, n: u64) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0 % n
    }
}

fn samples() -> Vec<Vec<u8>> {
    let mut dice = Dice(2687);
    let slop: Vec<u8> = "念のため、もう一度確認します。たぶん大丈夫です。\n".repeat(3000).into_bytes();
    let source = include_bytes!("../src/deflate.rs");
    let mut all = vec![vec![], b"a".to_vec(), b"ab".to_vec(), vec![0; 100_000], slop, source.to_vec(), source.repeat(8)];
    all.push((0..200_000).map(|_| dice.roll(256) as u8).collect());
    all.push((0..200_000).map(|i| if i % 7 == 0 { dice.roll(4) as u8 } else { b'x' }).collect());
    // ちょうど窓の端（32 KiB 前）にだけ、同じものがある
    for gap in [32767usize, 32768, 32769] {
        let mut edge: Vec<u8> = (0..gap).map(|_| dice.roll(256) as u8).collect();
        edge.extend_from_within(..300);
        all.push(edge);
    }
    for _ in 0..40 {
        let (size, kinds) = (dice.roll(3000), dice.roll(6) + 1);
        all.push((0..size).map(|_| dice.roll(kinds) as u8 + b'a').collect());
    }
    all
}

#[test]
fn both_ways_with_the_real_one() {
    assert_eq!(crc32(b"123456789"), 0xcbf4_3926);
    for (i, data) in samples().iter().enumerate() {
        for level in [0, 1, 4, 6, 9] {
            let packed = compress(data, level, None);
            assert!(decompress(&packed, BIG).as_ref() == Ok(data), "{i} 番を自分で戻せない（-{level}）");
            assert!(&real(&["-dc"], &packed) == data, "{i} 番を本物が戻せない（-{level}）");
        }
        for level in ["-1", "-9"] {
            assert!(decompress(&real(&["-c", level], data), BIG).as_ref() == Ok(data), "本物の {i} 番を戻せない");
        }
    }
}

#[test]
fn shrinks_about_as_well() {
    let source = include_bytes!("../src/deflate.rs").repeat(3);
    let (mine, theirs) = (compress(&source, 9, None).len(), real(&["-c", "-9"], &source).len());
    assert!(mine as f64 <= theirs as f64 * 1.03, "{mine} と {theirs}");
    // 縮まないものは、ほとんど太らない
    let noise = &samples()[7];
    assert!(compress(noise, 9, None).len() < noise.len() + 100);
}

#[test]
fn joined_files_and_names() {
    let two = [compress("前半".as_bytes(), 6, Some("a.txt")), compress("後半".as_bytes(), 6, None), vec![0; 100]].concat();
    assert_eq!(decompress(&two, BIG).unwrap(), "前半後半".as_bytes());
}

#[test]
fn broken_input_never_panics() {
    let good = compress(&"卵と牛乳と卵と牛乳".repeat(50).into_bytes(), 9, Some("x"));
    for cut in 0..good.len() {
        assert!(decompress(&good[..cut], BIG).is_err(), "{cut} バイトで切ったのに通った");
    }
    let mut dice = Dice(1);
    for _ in 0..20_000 {
        let mut bad = good.clone();
        for _ in 0..=dice.roll(3) {
            let at = dice.roll(bad.len() as u64) as usize;
            bad[at] = dice.roll(256) as u8;
        }
        let _ = decompress(&bad, 1 << 20);
    }
    assert_eq!(decompress(b"PK", BIG), Err(Broken("gzip のファイルではありません")));
}

#[test]
fn bombs_are_stopped() {
    let bomb = compress(&vec![0; 50_000_000], 9, None);
    assert!(bomb.len() < 60_000);
    assert_eq!(decompress(&bomb, 1_000_000), Err(Broken("膨らみすぎるので、やめました")));
}
