//! 不要な Rust スクリプト。`rustc --edition 2021 junk/slop.rs -o /tmp/slop && /tmp/slop 5 スロップ` で動きます。

use std::env;
use std::process;

#[derive(Debug, Clone)]
struct Slop {
    word: String,
    count: usize,
}

impl Slop {
    fn new(word: String, count: usize) -> Self {
        Self { word, count }
    }

    fn total_chars(&self) -> usize {
        self.word.chars().count() * self.count
    }

    fn render(&self) -> String {
        (0..self.count)
            .map(|i| format!("{}. {}", i + 1, self.word))
            .collect::<Vec<_>>()
            .join("\n")
    }
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let count: usize = match args.first() {
        None => 3,
        Some(raw) => raw.parse().unwrap_or_else(|_| {
            eprintln!("COUNT は 0 以上の整数で指定してください: {raw}");
            process::exit(2);
        }),
    };
    let word = args
        .get(1)
        .cloned()
        .unwrap_or_else(|| "スロップ".to_string());
    let slop = Slop::new(word, count);

    if slop.count > 0 {
        println!("{}", slop.render());
    }
    println!(
        "Rust が所有権を確認しました。スロップ {} 個、{} 文字。",
        slop.count,
        slop.total_chars()
    );
    println!("借用チェッカーもスロップには文句を付けません。");
}
