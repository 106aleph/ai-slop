use slopzip::gzip::{compress, decompress};
use std::fs::{self, OpenOptions};
use std::io::{IsTerminal, Read, Write};
use std::path::{Path, PathBuf};

const USAGE: &str = "使い方: slopzip [-d] [-c] [-k] [-f] [-t] [-0 から -9] [ファイル...]

  -d  元に戻す
  -c  ファイルを作らず、画面（標準出力）に出す
  -k  元のファイルを残す
  -f  同じ名前のファイルがあっても上書きする
  -t  壊れていないか調べるだけ
  -l  どのくらい縮んでいるかを並べる
  -9  いちばんよく縮む（-1 はいちばん速い）

ファイルを書かなければ、標準入力から読みます。";

#[derive(Default)]
struct Options {
    back: bool,
    stdout: bool,
    keep: bool,
    force: bool,
    test: bool,
    list: bool,
    level: u8,
}

/// メモリーを食い尽くさないための上限（2 GiB）
const LIMIT: usize = 2 << 30;

fn main() {
    let mut options = Options { level: 6, ..Options::default() };
    let mut files = Vec::new();
    for arg in std::env::args().skip(1) {
        match arg.strip_prefix('-') {
            Some(flags) if !flags.is_empty() => {
                for flag in flags.chars() {
                    match flag {
                        'd' => options.back = true,
                        'c' => options.stdout = true,
                        'k' => options.keep = true,
                        'f' => options.force = true,
                        't' => options.test = true,
                        'l' => options.list = true,
                        '0'..='9' => options.level = flag as u8 - b'0',
                        _ => {
                            eprintln!("{USAGE}");
                            std::process::exit(2);
                        }
                    }
                }
            }
            _ => files.push(arg),
        }
    }
    if files.is_empty() {
        files.push("-".into());
    }
    if options.list {
        println!("{:>12} {:>12} {:>6}  名前", "縮めたあと", "元の大きさ", "割合");
    }
    let mut failed = false;
    for file in files {
        if let Err(error) = one(&file, &options) {
            eprintln!("{file}: {error}");
            failed = true;
        }
    }
    std::process::exit(i32::from(failed));
}

fn one(file: &str, options: &Options) -> Result<(), Box<dyn std::error::Error>> {
    let pipe = file == "-";
    let mut data = Vec::new();
    if pipe {
        std::io::stdin().lock().read_to_end(&mut data)?;
    } else {
        data = fs::read(file)?;
    }
    let path = Path::new(file);
    let out = if options.back || options.test || options.list { decompress(&data, LIMIT)? } else { compress(&data, options.level, path.file_name().filter(|_| !pipe).and_then(|name| name.to_str())) };
    if options.list {
        // 大きさは、終わりに書いてある数を信じずに、本当に戻して数える
        println!("{}", row(data.len(), out.len(), file));
        return Ok(());
    }
    if options.test {
        println!("{file}: 壊れていません");
        return Ok(());
    }
    if pipe || options.stdout {
        let mut stdout = std::io::stdout().lock();
        if !options.back && stdout.is_terminal() && !options.force {
            return Err("縮めたものを画面に出すと、読めない文字になります（-f で出せます）".into());
        }
        stdout.write_all(&out)?;
        return Ok(stdout.flush()?);
    }
    let to = if options.back {
        if path.extension().is_none_or(|e| e != "gz") {
            return Err("名前が .gz で終わっていません".into());
        }
        path.with_extension("")
    } else {
        PathBuf::from(format!("{file}.gz"))
    };
    let mut target = OpenOptions::new().write(true).create_new(!options.force).create(options.force).truncate(options.force).open(&to).map_err(|e| format!("{} を作れません: {e}", to.display()))?;
    target.write_all(&out)?;
    target.sync_all()?;
    target.set_permissions(fs::metadata(path)?.permissions())?;
    if !options.keep {
        fs::remove_file(path)?;
    }
    if !options.back && !data.is_empty() {
        eprintln!("{file}: {} → {} バイト（{:.1}%）", data.len(), out.len(), out.len() as f64 * 100.0 / data.len() as f64);
    }
    Ok(())
}

fn row(small: usize, large: usize, name: &str) -> String {
    let part = if large == 0 { "-".into() } else { format!("{:.1}%", small as f64 * 100.0 / large as f64) };
    format!("{small:>17} {large:>17} {part:>8}  {name}")
}
