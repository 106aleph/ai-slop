//! 読み書き。途中で電源が落ちても、前の中身か新しい中身の、どちらかが残るようにする。

use std::fs::{self, File, OpenOptions};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// 読む。なければ、空の新しいファイル
pub fn read(path: &Path) -> io::Result<String> {
    match fs::read(path) {
        Ok(data) => String::from_utf8(data).map_err(|_| io::Error::new(ErrorKind::InvalidData, "UTF-8 ではないので、開くと壊してしまいます")),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(e),
    }
}

/// 最後に書かれた時間。なければ None
pub fn stamp(path: &Path) -> Option<SystemTime> {
    fs::metadata(path).and_then(|m| m.modified()).ok()
}

/// 隣に新しく書いてから、名前を入れかえる
pub fn write(path: &Path, text: &str) -> io::Result<()> {
    // リンクなら、リンクはそのままにして、先のファイルを書く
    let target = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let mut name = target.file_name().ok_or_else(|| io::Error::other("ファイルの名前がありません"))?.to_os_string();
    name.push(format!(".slopedit-{}", std::process::id()));
    let fresh: PathBuf = target.with_file_name(name);
    let result = (|| {
        let mut file = OpenOptions::new().write(true).create_new(true).open(&fresh)?;
        if let Ok(old) = fs::metadata(&target) {
            file.set_permissions(old.permissions())?;
        }
        file.write_all(text.as_bytes())?;
        file.sync_all()?;
        fs::rename(&fresh, &target)?;
        let folder = target.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
        File::open(folder)?.sync_all()
    })();
    if result.is_err() {
        let _ = fs::remove_file(&fresh);
    }
    result
}
