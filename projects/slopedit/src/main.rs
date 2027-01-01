mod buffer;
mod editor;
mod file;
mod terminal;
mod width;

use std::io::{self, Write};
use std::path::PathBuf;
use std::process::ExitCode;

fn run(path: Option<PathBuf>) -> io::Result<()> {
    let text = path.as_deref().map_or(Ok(String::new()), file::read)?;
    let mut editor = editor::Editor::new(&text, path, terminal::size());
    let raw = terminal::Raw::start()?;
    let mut keys = terminal::Keys::default();
    let mut fresh = true;
    let mut idle = false;
    while !editor.done {
        while let Some(key) = keys.next(idle) {
            editor.press(key);
            fresh = true;
            if editor.done {
                break;
            }
        }
        if terminal::resized() {
            editor.size = terminal::size();
            fresh = true;
        }
        if std::mem::take(&mut fresh) {
            let mut out = io::stdout().lock();
            out.write_all(editor.draw().as_bytes())?;
            out.flush()?;
        }
        let before = keys.waiting();
        if !editor.done && !keys.fill() {
            break; // 端末がなくなった
        }
        idle = keys.waiting() == before;
    }
    drop(raw);
    Ok(())
}

fn main() -> ExitCode {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    if args.len() > 1 || args.first().is_some_and(|a| a == "--help") {
        eprintln!("使い方: slopedit [ファイル]");
        return ExitCode::from(2);
    }
    match run(args.into_iter().next().map(PathBuf::from)) {
        Ok(()) => ExitCode::SUCCESS,
        Err(why) => {
            eprintln!("{why}");
            ExitCode::FAILURE
        }
    }
}
