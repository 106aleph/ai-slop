use slopzip::gzip::{compress, decompress};
use slopzip::zip::{self, Item};
use std::fs::{self, OpenOptions};
use std::io::{IsTerminal, Read, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

const USAGE: &str = "使い方: slopzip [-d] [-c] [-k] [-f] [-t] [-0 から -9] [ファイル...]
        slopzip -z [-f] [-0 から -9] まとめ.zip ファイルかフォルダ...

  -d  元に戻す
  -c  ファイルを作らず、画面（標準出力）に出す
  -k  元のファイルを残す
  -f  同じ名前のファイルがあっても上書きする
  -t  壊れていないか調べるだけ
  -l  どのくらい縮んでいるかを並べる
  -z  いくつかのファイルやフォルダを、1 つの .zip にまとめる（元のものは残す）
  -9  いちばんよく縮む（-1 はいちばん速い）

ファイルを書かなければ、標準入力から読みます。-d、-t、-l は .zip にも使えます。";

#[derive(Default)]
struct Options {
    back: bool,
    stdout: bool,
    keep: bool,
    force: bool,
    test: bool,
    list: bool,
    zip: bool,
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
                        'z' => options.zip = true,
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
    if options.zip {
        if files.len() < 2 || options.back || options.list || options.test || options.stdout {
            eprintln!("{USAGE}");
            std::process::exit(2);
        }
        if let Err(error) = gather(&files[0], &files[1..], &options) {
            eprintln!("{error}");
            std::process::exit(1);
        }
        return;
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
    // 空の ZIP は、目次の終わりだけでできている
    if (options.back || options.test || options.list) && (data.starts_with(b"PK\x03\x04") || data.starts_with(b"PK\x05\x06")) {
        return scatter(file, &data, options);
    }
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

/// ファイルとフォルダを集めて、1 つの .zip にする。
fn gather(to: &str, from: &[String], options: &Options) -> Result<(), Box<dyn std::error::Error>> {
    fn add(path: &Path, name: String, skip: Option<&Path>, items: &mut Vec<Item>) -> Result<(), Box<dyn std::error::Error>> {
        let wrong = |e: std::io::Error| format!("{}: {e}", path.display());
        let about = fs::symlink_metadata(path).map_err(wrong)?;
        // リンクの先は、まとめる人のものとは限らない
        if !about.is_dir() && !about.is_file() {
            eprintln!("{} は、ファイルでもフォルダでもないので、入れません", path.display());
            return Ok(());
        }
        if skip.is_some() && path.canonicalize().ok().as_deref() == skip {
            return Ok(());
        }
        #[cfg(unix)]
        let mode = std::os::unix::fs::PermissionsExt::mode(&about.permissions());
        #[cfg(not(unix))]
        let mode = if about.is_dir() { 0o755 } else { 0o644 };
        let time = about.modified()?.duration_since(UNIX_EPOCH).map_or(0, |t| t.as_secs() as i64);
        if about.is_file() {
            items.push(Item { name, data: fs::read(path).map_err(wrong)?, time, mode });
            return Ok(());
        }
        if !name.is_empty() {
            items.push(Item { name: format!("{name}/"), data: vec![], time, mode });
        }
        let mut inside = fs::read_dir(path).map_err(wrong)?.map(|one| one.map(|one| one.file_name())).collect::<Result<Vec<_>, _>>()?;
        inside.sort();
        for one in inside {
            let Some(text) = one.to_str() else { return Err(format!("{} の中に、読めない名前があります", path.display()).into()) };
            add(&path.join(&one), if name.is_empty() { text.into() } else { format!("{name}/{text}") }, skip, items)?;
        }
        Ok(())
    }
    if Path::new(to).extension().is_none_or(|e| !e.eq_ignore_ascii_case("zip")) {
        return Err(format!("{to}: まとめる先の名前を、.zip で終わらせてください").into());
    }
    if !options.force && fs::symlink_metadata(to).is_ok() {
        return Err(format!("{to} はもうあります（-f で上書きします）").into());
    }
    let skip = Path::new(to).canonicalize().ok();
    let mut items = Vec::new();
    for file in from {
        // 「.」は、中身だけを入れる。「../a/b」は b として入れる
        let name = Path::new(file).file_name().map_or(Ok(String::new()), |name| name.to_str().map(String::from).ok_or(format!("{file} は、読めない名前です")))?;
        add(Path::new(file), name, skip.as_deref(), &mut items)?;
    }
    let mut names: Vec<_> = items.iter().map(|item| &item.name).collect();
    names.sort();
    if let Some(pair) = names.windows(2).find(|pair| pair[0] == pair[1]) {
        return Err(format!("{} が 2 つあります", pair[0]).into());
    }
    let out = zip::pack(&items, options.level)?;
    fs::write(to, &out).map_err(|e| format!("{to} を作れません: {e}"))?;
    let before: usize = items.iter().map(|item| item.data.len()).sum();
    eprintln!("{to}: {} 個、{before} → {} バイト", items.iter().filter(|item| !item.name.ends_with('/')).count(), out.len());
    Ok(())
}

/// .zip を並べる、調べる、元に戻す。戻す先は、.zip と同じ名前の新しいフォルダ。
fn scatter(file: &str, data: &[u8], options: &Options) -> Result<(), Box<dyn std::error::Error>> {
    let entries = zip::read(data)?;
    let mut room = LIMIT;
    if options.list || options.test {
        for entry in &entries {
            room -= entry.open(room).map_err(|e| format!("{}: {e}", entry.name))?.len();
            if options.list && !entry.is_folder() {
                println!("{}", row(entry.packed.len(), entry.size, &entry.name));
            }
        }
        if options.test {
            println!("{file}: 壊れていません（{} 個）", entries.iter().filter(|e| !e.is_folder()).count());
        }
        return Ok(());
    }
    if options.stdout || file == "-" {
        return Err("ZIP は、画面ではなくフォルダに戻します".into());
    }
    let root = Path::new(file).with_extension("");
    if root == Path::new(file) {
        return Err("名前が .zip で終わっていません".into());
    }
    if let Err(error) = fs::create_dir(&root) {
        if !options.force || !root.is_dir() {
            return Err(format!("{} を作れません: {error}", root.display()).into());
        }
    }
    let mut folders = Vec::new();
    for entry in &entries {
        if entry.link {
            eprintln!("{} はリンクなので、作りません", entry.name);
            continue;
        }
        let to = root.join(entry.name.trim_end_matches('/'));
        // -f で前のフォルダに戻すとき、そこにあるリンクをたどって外に書かない
        for part in to.ancestors().take_while(|part| *part != root) {
            if fs::symlink_metadata(part).is_ok_and(|about| about.is_symlink()) {
                return Err(format!("{} がリンクなので、やめました", part.display()).into());
            }
        }
        let wrong = |e: std::io::Error| format!("{} を作れません: {e}", to.display());
        if entry.is_folder() {
            fs::create_dir_all(&to).map_err(wrong)?;
            folders.push((to, entry));
            continue;
        }
        fs::create_dir_all(to.parent().unwrap_or(&root)).map_err(wrong)?;
        let inside = entry.open(room).map_err(|e| format!("{}: {e}", entry.name))?;
        room -= inside.len();
        let mut target = OpenOptions::new().write(true).create_new(!options.force).create(options.force).truncate(options.force).open(&to).map_err(wrong)?;
        target.write_all(&inside)?;
        finish(&target, entry)?;
    }
    // フォルダの日時は、中に書くと変わるので、最後に直す
    for (path, entry) in folders.iter().rev() {
        finish(&fs::File::open(path)?, entry)?;
    }
    eprintln!("{}: {} 個", root.display(), entries.iter().filter(|e| !e.is_folder() && !e.link).count());
    Ok(())
}

fn finish(target: &fs::File, entry: &zip::Entry) -> std::io::Result<()> {
    #[cfg(unix)]
    target.set_permissions(std::os::unix::fs::PermissionsExt::from_mode(entry.mode))?;
    target.set_modified(UNIX_EPOCH + Duration::from_secs(entry.time.max(0) as u64))
}
