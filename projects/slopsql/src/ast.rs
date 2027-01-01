use crate::value::{Key, Type, Value};
use std::cell::OnceCell;
use std::collections::BTreeSet;
use std::rc::Rc;

#[derive(Debug, Clone, PartialEq)]
pub struct Column {
    pub name: String,
    pub kind: Type,
    pub not_null: bool,
    pub primary: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Statement {
    Create { table: String, columns: Vec<Column>, if_missing: bool },
    Drop { table: String, if_exists: bool },
    Insert { table: String, columns: Vec<String>, rows: Rows },
    /// ビュー。中身は、書いた文のまま覚えておく
    View { name: String, text: String, select: Box<Select>, if_missing: bool },
    DropView { name: String, if_exists: bool },
    Index { name: String, table: String, column: String, unique: bool, if_missing: bool },
    DropIndex { name: String, if_exists: bool },
    Explain(Box<Select>),
    Select(Box<Select>),
    Update { table: String, set: Vec<(String, Expr)>, filter: Option<Expr> },
    Delete { table: String, filter: Option<Expr> },
    Begin,
    Commit,
    Rollback,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Select {
    pub distinct: bool,
    /// None は *
    pub items: Vec<Option<(Expr, Option<String>)>>,
    pub from: Option<Source>,
    pub joins: Vec<Join>,
    pub filter: Option<Expr>,
    pub group: Vec<Expr>,
    pub having: Option<Expr>,
    /// UNION などでつないだもの。左から順に
    pub more: Vec<(Joint, Select)>,
    pub order: Vec<(Expr, bool)>,
    pub limit: Option<Expr>,
    pub offset: Option<Expr>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Rows {
    Values(Vec<Vec<Expr>>),
    Select(Box<Select>),
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Joint {
    Union,
    UnionAll,
    Intersect,
    Except,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Source {
    pub table: String,
    /// FROM (SELECT …) のとき。table は空になる
    pub query: Option<Box<Select>>,
    pub alias: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Join {
    pub source: Source,
    pub left: bool,
    pub on: Expr,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Expr {
    Value(Value),
    Column(Option<String>, String),
    Unary(&'static str, Box<Expr>),
    Binary(&'static str, Box<Expr>, Box<Expr>),
    IsNull(Box<Expr>, bool),
    In(Box<Expr>, Vec<Expr>, bool),
    Like(Box<Expr>, Box<Expr>, bool),
    Call(String, Vec<Expr>, bool),
    /// COUNT(*)
    CountAll,
    Case(Vec<(Expr, Expr)>, Option<Box<Expr>>),
    /// 1 つの値になる (SELECT …)
    Query(Query),
    Exists(Query),
    InQuery(Box<Expr>, Query, bool),
}

/// 式の中の SELECT。外の列を見ていなければ答えは変わらないので、1 回だけ動かして覚えておく。
#[derive(Debug, Clone, PartialEq)]
pub struct Query {
    pub select: Box<Select>,
    pub memo: Rc<OnceCell<Rc<Answer>>>,
}

#[derive(Debug, PartialEq)]
pub struct Answer {
    pub width: usize,
    pub rows: Vec<Vec<Value>>,
    /// 1 列目。IN で引く
    pub first: BTreeSet<Key>,
}

pub const AGGREGATES: [&str; 5] = ["COUNT", "SUM", "AVG", "MIN", "MAX"];

impl Expr {
    pub fn is_aggregate(&self) -> bool {
        matches!(self, Expr::CountAll) || matches!(self, Expr::Call(name, ..) if AGGREGATES.contains(&name.as_str()))
    }

    pub fn has_aggregate(&self) -> bool {
        self.is_aggregate() || self.children().into_iter().any(Expr::has_aggregate)
    }

    pub fn children(&self) -> Vec<&Expr> {
        match self {
            // 中の SELECT でまとめる計算は、中だけの話
            Expr::Value(_) | Expr::Column(..) | Expr::CountAll | Expr::Query(_) | Expr::Exists(_) => vec![],
            Expr::Unary(_, a) | Expr::IsNull(a, _) | Expr::InQuery(a, ..) => vec![a],
            Expr::Binary(_, a, b) | Expr::Like(a, b, _) => vec![a, b],
            Expr::In(a, list, _) => std::iter::once(&**a).chain(list).collect(),
            Expr::Call(_, args, _) => args.iter().collect(),
            Expr::Case(arms, other) => arms.iter().flat_map(|(a, b)| [a, b]).chain(other.as_deref()).collect(),
        }
    }
}
