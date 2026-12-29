//! 不要な Rust スクリプト。`rustc junk/slop.rs -o /tmp/slop && /tmp/slop` で動きます。

fn main() {
    let slop = vec!["スロップ"; 3];
    let total: usize = slop.iter().map(|s| s.chars().count()).sum();
    println!(
        "Rust が所有権を確認しました。スロップ {} 個、{} 文字。",
        slop.len(),
        total
    );
    println!("借用チェッカーもスロップには文句を付けません。");
}
