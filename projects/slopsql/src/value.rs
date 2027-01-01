use crate::{fail, Result};
use std::cmp::Ordering;
use std::fmt;

#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Null,
    Bool(bool),
    Int(i64),
    Real(f64),
    Text(String),
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Type {
    Bool,
    Int,
    Real,
    Text,
}

impl fmt::Display for Type {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Type::Bool => "BOOLEAN",
            Type::Int => "INTEGER",
            Type::Real => "REAL",
            Type::Text => "TEXT",
        })
    }
}

impl fmt::Display for Value {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Value::Null => f.write_str("NULL"),
            Value::Bool(b) => write!(f, "{b}"),
            Value::Int(n) => write!(f, "{n}"),
            Value::Real(n) => write!(f, "{n:?}"),
            Value::Text(s) => f.write_str(s),
        }
    }
}

impl Value {
    /// 表に入れられる形に直す。整数は小数の列にも入る。
    pub fn into_type(self, kind: Type, column: &str) -> Result<Value> {
        Ok(match (self, kind) {
            (Value::Null, _) => Value::Null,
            (Value::Int(n), Type::Real) => Value::Real(n as f64),
            (v @ Value::Int(_), Type::Int) | (v @ Value::Real(_), Type::Real) | (v @ Value::Bool(_), Type::Bool) | (v @ Value::Text(_), Type::Text) => v,
            (v, _) => fail!("{column} は {kind} なので、{v} は入りません"),
        })
    }

    /// NULL はどれとも比べられない。種類が違うものも比べられない。
    pub fn compare(&self, other: &Value) -> Result<Option<Ordering>> {
        Ok(match (self, other) {
            (Value::Null, _) | (_, Value::Null) => None,
            (Value::Int(a), Value::Int(b)) => Some(a.cmp(b)),
            (Value::Int(a), Value::Real(b)) => (*a as f64).partial_cmp(b),
            (Value::Real(a), Value::Int(b)) => a.partial_cmp(&(*b as f64)),
            (Value::Real(a), Value::Real(b)) => a.partial_cmp(b),
            (Value::Text(a), Value::Text(b)) => Some(a.cmp(b)),
            (Value::Bool(a), Value::Bool(b)) => Some(a.cmp(b)),
            (a, b) => fail!("{a} と {b} は種類が違うので、比べられません"),
        })
    }

    /// 並べ替えと GROUP BY のための順番。NULL がいちばん前で、どれにも必ず順番が付く。
    pub fn order(&self, other: &Value) -> Ordering {
        let rank = |v: &Value| match v {
            Value::Null => 0,
            Value::Bool(_) => 1,
            Value::Int(_) | Value::Real(_) => 2,
            Value::Text(_) => 3,
        };
        match (self, other) {
            (Value::Int(a), Value::Int(b)) => a.cmp(b),
            (Value::Int(_) | Value::Real(_), Value::Int(_) | Value::Real(_)) => self.number().total_cmp(&other.number()),
            (Value::Text(a), Value::Text(b)) => a.cmp(b),
            (Value::Bool(a), Value::Bool(b)) => a.cmp(b),
            _ => rank(self).cmp(&rank(other)),
        }
    }

    pub fn number(&self) -> f64 {
        match self {
            Value::Int(n) => *n as f64,
            Value::Real(n) => *n,
            _ => 0.0,
        }
    }

    pub fn encode(&self, out: &mut Vec<u8>) {
        match self {
            Value::Null => out.push(0),
            Value::Bool(b) => out.extend([1, u8::from(*b)]),
            Value::Int(n) => {
                out.push(2);
                out.extend(n.to_le_bytes());
            }
            Value::Real(n) => {
                out.push(3);
                out.extend(n.to_le_bytes());
            }
            Value::Text(s) => {
                out.push(4);
                out.extend((s.len() as u32).to_le_bytes());
                out.extend(s.as_bytes());
            }
        }
    }

    pub fn decode(data: &mut &[u8]) -> Option<Value> {
        let (kind, rest) = data.split_first()?;
        *data = rest;
        Some(match kind {
            0 => Value::Null,
            1 => Value::Bool(take::<1>(data)?[0] != 0),
            2 => Value::Int(i64::from_le_bytes(take(data)?)),
            3 => Value::Real(f64::from_le_bytes(take(data)?)),
            4 => {
                let length = u32::from_le_bytes(take(data)?) as usize;
                let (text, rest) = data.split_at_checked(length)?;
                *data = rest;
                Value::Text(String::from_utf8(text.to_vec()).ok()?)
            }
            _ => return None,
        })
    }
}

pub fn take<const N: usize>(data: &mut &[u8]) -> Option<[u8; N]> {
    let (head, rest) = data.split_first_chunk::<N>()?;
    *data = rest;
    Some(*head)
}

/// Value を BTreeMap の鍵にするための包み。1 と 1.0 は同じ鍵になる。
#[derive(Debug, Clone)]
pub struct Key(pub Value);
impl PartialEq for Key {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other).is_eq()
    }
}
impl Eq for Key {}
impl PartialOrd for Key {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for Key {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.0.order(&other.0)
    }
}
