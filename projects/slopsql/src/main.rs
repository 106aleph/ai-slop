use slopsql::{Database, Error, Output, Value};
use std::io::{BufRead, IsTerminal, Write};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|a| a == "-h" || a == "--help") || args.len() > 2 {
        eprintln!("使い方: slopsql [ファイル] [\"SQL\"]\n\nファイルを書かなければ、終わると消えるデータベースになります。\nSQL を書かなければ、1 行ずつ打てます。");
        std::process::exit(2);
    }
    if let Err(error) = start(&args) {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

fn start(args: &[String]) -> Result<(), Error> {
    let mut db = match args.first() {
        Some(path) => Database::open(path)?,
        None => Database::memory(),
    };
    if let Some(sql) = args.get(1) {
        return db.run(sql)?.iter().try_for_each(show);
    }
    let input = std::io::stdin();
    let talking = input.is_terminal();
    let mut sql = String::new();
    let mut failed = false;
    if talking {
        println!("slopsql です。文の終わりに ; を付けてください。.help で使い方が出ます。");
    }
    loop {
        if talking {
            print!("{}", if sql.is_empty() { "slop> " } else { "  ..> " });
            std::io::stdout().flush()?;
        }
        let mut line = String::new();
        if input.lock().read_line(&mut line)? == 0 {
            break;
        }
        if sql.is_empty() && line.starts_with('.') {
            match line.trim() {
                ".quit" => break,
                command => if let Err(error) = dot(&mut db, command) { eprintln!("{error}") },
            }
            continue;
        }
        sql.push_str(&line);
        // 引用符の中の ; では、まだ終わりではない
        if !line.trim_end().ends_with(';') || slopsql::lexer::lex(&sql).is_err() && sql.matches('\'').count() % 2 == 1 {
            if sql.trim().is_empty() {
                sql.clear();
            }
            continue;
        }
        failed |= attempt(&mut db, &std::mem::take(&mut sql));
    }
    if !sql.trim().is_empty() {
        failed |= attempt(&mut db, &sql);
    }
    if db.in_transaction() {
        eprintln!("COMMIT していないので、BEGIN のあとは残りません");
    }
    if failed && !talking {
        std::process::exit(1);
    }
    Ok(())
}

/// 失敗したら true
fn attempt(db: &mut Database, sql: &str) -> bool {
    match db.run(sql).and_then(|outputs| outputs.iter().try_for_each(show)) {
        Ok(()) => false,
        Err(error) => {
            eprintln!("{error}");
            true
        }
    }
}

fn dot(db: &mut Database, command: &str) -> Result<(), Error> {
    match command {
        ".tables" => {
            for (name, table) in db.tables() {
                let columns: Vec<String> = table.columns.iter().map(|c| format!("{} {}{}", c.name, c.kind, if c.primary { " PRIMARY KEY" } else if c.not_null { " NOT NULL" } else { "" })).collect();
                println!("{name}（{} 行）: {}", table.rows.len(), columns.join(", "));
            }
        }
        ".compact" => println!("{} バイト小さくなりました", db.compact()?),
        _ => println!(".tables  表を並べる\n.compact ファイルを小さくする\n.quit    終わる"),
    }
    Ok(())
}

/// 端末での幅。全角は 2 と数える。
fn width(text: &str) -> usize {
    text.chars().map(|c| if matches!(c as u32, 0x1100..=0x115f | 0x2e80..=0xa4cf | 0xac00..=0xd7a3 | 0xf900..=0xfaff | 0xfe30..=0xfe6f | 0xff00..=0xff60 | 0xffe0..=0xffe6 | 0x1f300..=0x1faff) { 2 } else { 1 }).sum()
}

fn show(output: &Output) -> Result<(), Error> {
    let (columns, rows) = match output {
        Output::Done(word, 0) => {
            println!("{word}");
            return Ok(());
        }
        Output::Done(word, count) => {
            println!("{count} 行{word}");
            return Ok(());
        }
        Output::Rows { columns, rows } => (columns, rows),
    };
    let cells: Vec<Vec<String>> = rows.iter().map(|row| row.iter().map(|v| v.to_string().replace('\n', "⏎")).collect()).collect();
    let widths: Vec<usize> = columns.iter().enumerate().map(|(i, title)| cells.iter().map(|row| width(&row[i])).chain([width(title)]).max().unwrap()).collect();
    let mut out = std::io::stdout().lock();
    let heads: Vec<String> = columns.iter().zip(&widths).map(|(title, w)| format!("{title}{}", " ".repeat(w - width(title)))).collect();
    writeln!(out, "{}", heads.join(" | ").trim_end())?;
    writeln!(out, "{}", widths.iter().map(|w| "-".repeat(*w)).collect::<Vec<_>>().join("-+-"))?;
    for (row, values) in cells.iter().zip(rows) {
        let line: Vec<String> = row.iter().zip(values).zip(&widths).map(|((cell, value), w)| {
            let space = " ".repeat(w - width(cell));
            // 数は右にそろえる
            if matches!(value, Value::Int(_) | Value::Real(_)) { format!("{space}{cell}") } else { format!("{cell}{space}") }
        }).collect();
        writeln!(out, "{}", line.join(" | ").trim_end())?;
    }
    writeln!(out, "（{} 行）", rows.len())?;
    Ok(())
}
