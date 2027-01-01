use crate::{fail, Result};

#[derive(Debug, Clone, PartialEq)]
pub enum Token {
    Word(String),
    /// "囲んだ名前"。予約語と同じでも、名前として扱う
    Quoted(String),
    Text(String),
    Int(i64),
    Real(f64),
    Mark(&'static str),
}

/// もう一度 lex すると、同じものに戻る形。ビューを覚えておくのに使う
impl std::fmt::Display for Token {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Token::Word(word) => f.write_str(word),
            Token::Quoted(name) => write!(f, "\"{}\"", name.replace('"', "\"\"")),
            Token::Text(text) => write!(f, "'{}'", text.replace('\'', "''")),
            Token::Int(n) => write!(f, "{n}"),
            Token::Real(n) if n.fract() == 0.0 => write!(f, "{n}.0"),
            Token::Real(n) => write!(f, "{n}"),
            Token::Mark(mark) => f.write_str(mark),
        }
    }
}

const MARKS: [&str; 18] = ["<>", "!=", "<=", ">=", "||", "(", ")", ",", ";", "*", "+", "-", "/", "%", "=", "<", ">", "."];

pub fn lex(source: &str) -> Result<Vec<Token>> {
    let mut tokens = Vec::new();
    let mut rest = source;
    while let Some(c) = rest.chars().next() {
        if c.is_whitespace() {
            rest = &rest[c.len_utf8()..];
        } else if rest.starts_with("--") {
            rest = rest.find('\n').map_or("", |end| &rest[end..]);
        } else if c == '\'' || c == '"' {
            let (text, after) = quoted(&rest[1..], c)?;
            tokens.push(if c == '"' { Token::Quoted(text) } else { Token::Text(text) });
            rest = after;
        } else if c.is_ascii_digit() {
            let end = rest.find(|c: char| !c.is_ascii_digit() && c != '.').unwrap_or(rest.len());
            let (digits, after) = rest.split_at(end);
            let token = if digits.contains('.') { digits.parse().ok().map(Token::Real) } else { digits.parse().ok().map(Token::Int) };
            match token {
                Some(token) => tokens.push(token),
                None => fail!("{digits} は数として読めません"),
            }
            rest = after;
        } else if c.is_alphabetic() || c == '_' {
            let end = rest.find(|c: char| !c.is_alphanumeric() && c != '_').unwrap_or(rest.len());
            tokens.push(Token::Word(rest[..end].to_string()));
            rest = &rest[end..];
        } else if let Some(mark) = MARKS.iter().find(|mark| rest.starts_with(**mark)) {
            tokens.push(Token::Mark(if *mark == "!=" { "<>" } else { mark }));
            rest = &rest[mark.len()..];
        } else {
            fail!("「{c}」は読めません");
        }
    }
    Ok(tokens)
}

/// 2 つ続けて書いた引用符は、引用符 1 つのこと。
fn quoted(source: &str, quote: char) -> Result<(String, &str)> {
    let mut text = String::new();
    let mut rest = source;
    loop {
        let Some(end) = rest.find(quote) else { fail!("{quote} が閉じていません") };
        text.push_str(&rest[..end]);
        rest = &rest[end + 1..];
        match rest.strip_prefix(quote) {
            Some(after) => {
                text.push(quote);
                rest = after;
            }
            None => return Ok((text, rest)),
        }
    }
}
