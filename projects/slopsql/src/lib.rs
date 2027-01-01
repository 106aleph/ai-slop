//! ファイル 1 つに入る、小さな SQL データベース。
pub mod ast;
pub mod exec;
pub mod lexer;
pub mod parser;
pub mod storage;
pub mod value;

pub use exec::{Database, Output};
pub use value::Value;

/// 何がだめだったかを、そのまま人に見せられる言葉で持つ。
#[derive(Debug, Clone, PartialEq)]
pub struct Error(pub String);

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for Error {}
impl From<std::io::Error> for Error {
    fn from(error: std::io::Error) -> Self {
        Error(format!("ファイルを扱えませんでした: {error}"))
    }
}

pub type Result<T> = std::result::Result<T, Error>;

#[macro_export]
macro_rules! fail {
    ($($arg:tt)*) => { return Err($crate::Error(format!($($arg)*))) };
}
