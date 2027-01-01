use crate::ast::*;
use crate::parser::parse;
use crate::storage::{apply, Change, Key, Log, Row, Table, Tables};
use crate::value::Value;
use crate::{fail, Error, Result};
use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

#[derive(Debug, Clone, PartialEq)]
pub enum Output {
    Rows { columns: Vec<String>, rows: Vec<Row> },
    /// 何をしたかと、変わった行の数
    Done(&'static str, usize),
}

pub struct Database {
    tables: Tables,
    log: Option<Log>,
    /// BEGIN したときの表と、まだ書いていない変更
    open: Option<(Tables, Vec<Change>)>,
}

/// 今見ている行の列の並び。(表の呼び名, 列の名前)
type Scope = Vec<(String, String)>;

/// 式を計算するときに見えているもの。
struct View<'a> {
    scope: &'a Scope,
    row: &'a [Value],
    /// まとめて計算するときの、組の全部の行
    group: Option<&'a [&'a Row]>,
}

impl Database {
    /// ファイルに残らないデータベース。
    pub fn memory() -> Self {
        Database { tables: Tables::new(), log: None, open: None }
    }

    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let (log, tables) = Log::open(path.as_ref())?;
        Ok(Database { tables, log: Some(log), open: None })
    }

    pub fn tables(&self) -> &Tables {
        &self.tables
    }

    pub fn in_transaction(&self) -> bool {
        self.open.is_some()
    }

    /// 文を順に動かす。途中で失敗したら、そこで止まる。失敗した文は、何もしなかったことになる。
    pub fn run(&mut self, sql: &str) -> Result<Vec<Output>> {
        parse(sql)?.into_iter().map(|statement| self.execute(statement)).collect()
    }

    pub fn execute(&mut self, statement: Statement) -> Result<Output> {
        let (word, changes, count) = match statement {
            Statement::Begin => {
                if self.open.is_some() {
                    fail!("もう BEGIN しています");
                }
                self.open = Some((self.tables.clone(), vec![]));
                return Ok(Output::Done("始めました", 0));
            }
            Statement::Commit => {
                let Some((before, changes)) = self.open.take() else { fail!("BEGIN していません") };
                if let Err(error) = self.save(&changes) {
                    self.tables = before;
                    return Err(error);
                }
                return Ok(Output::Done("確定しました", 0));
            }
            Statement::Rollback => {
                let Some((before, _)) = self.open.take() else { fail!("BEGIN していません") };
                self.tables = before;
                return Ok(Output::Done("なかったことにしました", 0));
            }
            Statement::Select(select) => return self.select(&select),
            Statement::Create { table, columns, if_missing } => {
                if self.tables.contains_key(&table) {
                    if if_missing {
                        return Ok(Output::Done("もうあります", 0));
                    }
                    fail!("{table} という表は、もうあります");
                }
                let names: BTreeSet<_> = columns.iter().map(|c| &c.name).collect();
                if names.len() < columns.len() {
                    fail!("同じ名前の列が 2 つあります");
                }
                if columns.iter().filter(|c| c.primary).count() > 1 {
                    fail!("PRIMARY KEY は 1 列だけです");
                }
                ("表を作りました", vec![Change::Create(table, columns)], 0)
            }
            Statement::Drop { table, if_exists } => {
                if !self.tables.contains_key(&table) && if_exists {
                    return Ok(Output::Done("もともとありません", 0));
                }
                self.table(&table)?;
                ("表を消しました", vec![Change::Drop(table)], 0)
            }
            Statement::Insert { table, columns, rows } => self.insert(table, &columns, &rows)?,
            Statement::Update { table, set, filter } => self.update(table, &set, filter.as_ref())?,
            Statement::Delete { table, filter } => {
                let ids = self.matching(&table, filter.as_ref())?;
                let count = ids.len();
                ("消しました", ids.into_iter().map(|id| Change::Delete(table.clone(), id)).collect(), count)
            }
        };
        match &mut self.open {
            Some((_, pending)) => {
                changes.iter().for_each(|change| apply(&mut self.tables, change));
                pending.extend(changes);
            }
            None => {
                self.save(&changes)?;
                changes.iter().for_each(|change| apply(&mut self.tables, change));
            }
        }
        Ok(Output::Done(word, count))
    }

    fn save(&mut self, changes: &[Change]) -> Result<()> {
        let Some(log) = &mut self.log else { return Ok(()) };
        if changes.is_empty() {
            return Ok(());
        }
        // まとめ直すのは、次に書く前。今の表は、書いてある分と同じ中身になっている
        if log.is_fat() && self.open.is_none() && changes.len() < 1000 {
            log.compact(&self.tables)?;
        }
        log.append(changes)
    }

    /// 消した行の分だけ、ファイルを小さくする。
    pub fn compact(&mut self) -> Result<u64> {
        if self.open.is_some() {
            fail!("COMMIT してからにしてください");
        }
        let Some(log) = &mut self.log else { return Ok(0) };
        let before = log.size();
        log.compact(&self.tables)?;
        Ok(before.saturating_sub(log.size()))
    }

    fn table(&self, name: &str) -> Result<&Table> {
        self.tables.get(name).ok_or_else(|| Error(format!("{name} という表はありません")))
    }

    fn insert(&self, name: String, columns: &[String], rows: &[Vec<Expr>]) -> Result<(&'static str, Vec<Change>, usize)> {
        let table = self.table(&name)?;
        let mut places = Vec::new();
        for column in columns {
            let at = column_at(table, &name, column)?;
            if places.contains(&at) {
                fail!("{column} が 2 回書いてあります");
            }
            places.push(at);
        }
        if columns.is_empty() {
            places = (0..table.columns.len()).collect();
        }
        let mut changes = Vec::new();
        for (id, row) in (table.next..).zip(rows) {
            if row.len() != places.len() {
                fail!("列は {} 個なのに、値が {} 個あります", places.len(), row.len());
            }
            let mut values = vec![Value::Null; table.columns.len()];
            for (at, expr) in places.iter().zip(row) {
                values[*at] = eval(expr, &View { scope: &vec![], row: &[], group: None })?;
            }
            // 整数の主キーを書かなければ、次の番号が付く
            if let Some(key) = table.primary() {
                if values[key] == Value::Null && table.columns[key].kind == crate::value::Type::Int {
                    let last = table.keys.last_key_value().map_or(0, |(k, _)| k.0.number() as i64);
                    let made = changes.iter().filter_map(|c| if let Change::Put(_, _, row) = c { Some(row) } else { None }).map(|row: &Row| row[key].number() as i64).max().unwrap_or(0);
                    let Some(next) = last.max(made).checked_add(1) else { fail!("番号を使い切りました") };
                    values[key] = Value::Int(next);
                }
            }
            changes.push(Change::Put(name.clone(), id, checked(table, values)?));
        }
        unique(table, &changes)?;
        Ok(("入れました", changes, rows.len()))
    }

    fn update(&self, name: String, set: &[(String, Expr)], filter: Option<&Expr>) -> Result<(&'static str, Vec<Change>, usize)> {
        let table = self.table(&name)?;
        let scope = scope_of(&name, table);
        let set = set.iter().map(|(column, expr)| Ok((column_at(table, &name, column)?, expr))).collect::<Result<Vec<_>>>()?;
        let mut changes = Vec::new();
        for id in self.matching(&name, filter)? {
            let row = &table.rows[&id];
            let mut next = row.clone();
            for (at, expr) in &set {
                next[*at] = eval(expr, &View { scope: &scope, row, group: None })?;
            }
            changes.push(Change::Put(name.clone(), id, checked(table, next)?));
        }
        unique(table, &changes)?;
        let count = changes.len();
        Ok(("変えました", changes, count))
    }

    /// 条件に合う行の番号。主キーを名指ししていれば、全部は見ない。
    fn matching(&self, name: &str, filter: Option<&Expr>) -> Result<Vec<u64>> {
        let table = self.table(name)?;
        let Some(filter) = filter else { return Ok(table.rows.keys().copied().collect()) };
        let scope = scope_of(name, table);
        let mut ids = Vec::new();
        for (id, row) in candidates(table, name, Some(filter)) {
            if truth(&eval(filter, &View { scope: &scope, row, group: None })?)? == Some(true) {
                ids.push(id);
            }
        }
        Ok(ids)
    }

    fn select(&self, select: &Select) -> Result<Output> {
        let (scope, mut rows) = self.from(select)?;
        if let Some(filter) = &select.filter {
            if filter.has_aggregate() {
                fail!("WHERE で、まとめる計算はできません（HAVING を使ってください）");
            }
            let mut kept = Vec::new();
            for row in rows {
                if truth(&eval(filter, &View { scope: &scope, row: &row, group: None })?)? == Some(true) {
                    kept.push(row);
                }
            }
            rows = kept;
        }

        // 出す列を決める。* は全部に広げる
        let mut items: Vec<(Expr, String)> = Vec::new();
        for item in &select.items {
            match item {
                Some((expr, alias)) => items.push((expr.clone(), alias.clone().unwrap_or_else(|| title(expr)))),
                None if scope.is_empty() => fail!("* を出すには FROM が要ります"),
                None => items.extend(scope.iter().map(|(table, name)| (Expr::Column(Some(table.clone()), name.clone()), name.clone()))),
            }
        }
        // ORDER BY では、付けた別名と、列の番号も使える
        let order: Vec<(Expr, bool)> = select.order.iter().map(|(expr, down)| {
            let expr = match expr {
                Expr::Value(Value::Int(n)) => usize::try_from(*n - 1).ok().and_then(|i| items.get(i)).map(|(e, _)| e.clone()).ok_or_else(|| Error(format!("{n} 番目の列はありません")))?,
                Expr::Column(None, name) if select.items.iter().flatten().any(|(_, alias)| alias.as_ref() == Some(name)) => items.iter().find(|(_, title)| title == name).map(|(e, _)| e.clone()).unwrap(),
                other => other.clone(),
            };
            Ok((expr, *down))
        }).collect::<Result<_>>()?;

        let grouped = !select.group.is_empty() || select.having.is_some() || items.iter().map(|(e, _)| e).chain(order.iter().map(|(e, _)| e)).any(Expr::has_aggregate);
        let mut result: Vec<(Row, Row)> = Vec::new();
        let mut emit = |view: &View| -> Result<()> {
            let out = items.iter().map(|(e, _)| eval(e, view)).collect::<Result<Row>>()?;
            let keys = order.iter().map(|(e, _)| eval(e, view)).collect::<Result<Row>>()?;
            result.push((out, keys));
            Ok(())
        };
        if grouped {
            for expr in items.iter().map(|(e, _)| e).chain(&select.having).chain(order.iter().map(|(e, _)| e)) {
                loose_column(expr, &select.group, &scope)?;
            }
            let mut groups: BTreeMap<Vec<Key>, Vec<&Row>> = BTreeMap::new();
            for row in &rows {
                let key = select.group.iter().map(|e| eval(e, &View { scope: &scope, row, group: None }).map(Key)).collect::<Result<Vec<_>>>()?;
                groups.entry(key).or_default().push(row);
            }
            if select.group.is_empty() {
                groups.entry(vec![]).or_default();
            }
            let empty = vec![Value::Null; scope.len()];
            for group in groups.values() {
                let view = View { scope: &scope, row: group.first().map_or(&empty, |row| row), group: Some(group) };
                let keep = select.having.as_ref().map_or(Ok(Some(true)), |having| truth(&eval(having, &view)?))?;
                if keep == Some(true) {
                    emit(&view)?;
                }
            }
        } else {
            for row in &rows {
                emit(&View { scope: &scope, row, group: None })?;
            }
        }

        if select.distinct {
            let mut seen = BTreeSet::new();
            result.retain(|(row, _)| seen.insert(row.iter().cloned().map(Key).collect::<Vec<_>>()));
        }
        result.sort_by(|(_, a), (_, b)| {
            a.iter().zip(b).zip(&order).map(|((a, b), (_, down))| if *down { b.order(a) } else { a.order(b) }).find(|o| o.is_ne()).unwrap_or(Ordering::Equal)
        });
        let count = |expr: &Option<Expr>, other: usize| -> Result<usize> {
            let Some(expr) = expr else { return Ok(other) };
            match eval(expr, &View { scope: &vec![], row: &[], group: None })? {
                Value::Int(n) if n >= 0 => Ok(n as usize),
                other => fail!("行の数に {other} は使えません"),
            }
        };
        let rows = result.into_iter().map(|(row, _)| row).skip(count(&select.offset, 0)?).take(count(&select.limit, usize::MAX)?).collect();
        Ok(Output::Rows { columns: items.into_iter().map(|(_, title)| title).collect(), rows })
    }

    fn from(&self, select: &Select) -> Result<(Scope, Vec<Row>)> {
        let Some(source) = &select.from else { return Ok((vec![], vec![vec![]])) };
        let first = self.table(&source.table)?;
        let mut scope = scope_of(&source.alias, first);
        // 結合しないときだけ、主キーで絞り込める
        let hint = if select.joins.is_empty() { select.filter.as_ref() } else { None };
        let mut rows: Vec<Row> = candidates(first, &source.alias, hint).into_iter().map(|(_, row)| row.clone()).collect();
        let mut names = vec![&source.alias];
        for join in &select.joins {
            if names.contains(&&join.source.alias) {
                fail!("{} が 2 回出てきます。AS で別の名前を付けてください", join.source.alias);
            }
            names.push(&join.source.alias);
            let table = self.table(&join.source.table)?;
            let right_scope = scope_of(&join.source.alias, table);
            let wide = scope.len();
            scope.extend(right_scope.iter().cloned());
            // ON が「左の列 = 右の列」なら、右を先に引けるようにしておく
            let fast = match &join.on {
                Expr::Binary("=", a, b) => match (locate(a, &scope), locate(b, &scope)) {
                    (Some(l), Some(r)) if l < wide && r >= wide => Some((l, r - wide)),
                    (Some(r), Some(l)) if l < wide && r >= wide => Some((l, r - wide)),
                    _ => None,
                },
                _ => None,
            };
            let mut index: BTreeMap<Key, Vec<&Row>> = BTreeMap::new();
            if let Some((_, r)) = fast {
                for row in table.rows.values().filter(|row| row[r] != Value::Null) {
                    index.entry(Key(row[r].clone())).or_default().push(row);
                }
            }
            let all: Vec<&Row> = table.rows.values().collect();
            let mut joined = Vec::new();
            for left in rows {
                let mut hit = false;
                let options: &[&Row] = match fast {
                    Some((l, _)) => index.get(&Key(left[l].clone())).map_or(&[], Vec::as_slice),
                    None => &all,
                };
                for right in options {
                    let row: Row = left.iter().chain(right.iter()).cloned().collect();
                    if truth(&eval(&join.on, &View { scope: &scope, row: &row, group: None })?)? == Some(true) {
                        hit = true;
                        joined.push(row);
                    }
                }
                if !hit && join.left {
                    let mut row = left;
                    row.resize(scope.len(), Value::Null);
                    joined.push(row);
                }
            }
            rows = joined;
        }
        Ok((scope, rows))
    }
}

fn scope_of(alias: &str, table: &Table) -> Scope {
    table.columns.iter().map(|c| (alias.to_string(), c.name.clone())).collect()
}

fn column_at(table: &Table, name: &str, column: &str) -> Result<usize> {
    table.columns.iter().position(|c| c.name == column).ok_or_else(|| Error(format!("{name} に {column} という列はありません")))
}

fn checked(table: &Table, row: Row) -> Result<Row> {
    row.into_iter().zip(&table.columns).map(|(value, column)| {
        let value = value.into_type(column.kind, &column.name)?;
        if value == Value::Null && column.not_null {
            fail!("{} は空にできません", column.name);
        }
        Ok(value)
    }).collect()
}

/// 全部変え終わったあとで、主キーが重なっていないか見る。だから、2 つの行の鍵の入れ替えもできる。
fn unique(table: &Table, changes: &[Change]) -> Result<()> {
    let Some(key) = table.primary() else { return Ok(()) };
    let changed: BTreeMap<u64, &Row> = changes.iter().filter_map(|c| if let Change::Put(_, id, row) = c { Some((*id, row)) } else { None }).collect();
    let mut seen = BTreeSet::new();
    for row in changed.values() {
        let value = Key(row[key].clone());
        let taken = table.keys.get(&value).is_some_and(|owner| !changed.contains_key(owner));
        if taken || !seen.insert(value.clone()) {
            fail!("{} が {} の行は、もうあります", table.columns[key].name, value.0);
        }
    }
    Ok(())
}

/// WHERE に「主キー = 値」があれば、その 1 行だけ。なければ全部。
fn candidates<'a>(table: &'a Table, alias: &str, filter: Option<&Expr>) -> Vec<(u64, &'a Row)> {
    fn find<'e>(expr: &'e Expr, alias: &str, key: &str) -> Option<&'e Value> {
        let is_key = |e: &Expr| matches!(e, Expr::Column(t, c) if c == key && t.as_ref().is_none_or(|t| t == alias));
        match expr {
            Expr::Binary("AND", a, b) => find(a, alias, key).or_else(|| find(b, alias, key)),
            Expr::Binary("=", a, b) => match (&**a, &**b) {
                (column, Expr::Value(v)) | (Expr::Value(v), column) if is_key(column) => Some(v),
                _ => None,
            },
            _ => None,
        }
    }
    if let (Some(key), Some(filter)) = (table.primary(), filter) {
        let column = &table.columns[key];
        // 種類が違えば全部見て、比べられないと言わせる
        if let Some(value) = find(filter, alias, &column.name).filter(|v| (*v).clone().into_type(column.kind, "").is_ok()) {
            return table.keys.get(&Key(value.clone())).map(|id| (*id, &table.rows[id])).into_iter().collect();
        }
    }
    table.rows.iter().map(|(id, row)| (*id, row)).collect()
}

fn locate(expr: &Expr, scope: &Scope) -> Option<usize> {
    let Expr::Column(table, name) = expr else { return None };
    find_column(table.as_deref(), name, scope).ok()
}

fn find_column(table: Option<&str>, name: &str, scope: &Scope) -> Result<usize> {
    let mut found = scope.iter().enumerate().filter(|(_, (t, n))| n == name && table.is_none_or(|table| table == t));
    let full = table.map_or(name.to_string(), |t| format!("{t}.{name}"));
    match (found.next(), found.next()) {
        (Some((i, _)), None) => Ok(i),
        (Some(_), Some(_)) => fail!("{full} は 2 つの表にあります。表の名前も書いてください"),
        _ => fail!("{full} という列はありません"),
    }
}

/// まとめたあとで、どの行の値か決まらない列があれば断る。
fn loose_column(expr: &Expr, group: &[Expr], scope: &Scope) -> Result<()> {
    let same = |a: &Expr| a == expr || locate(a, scope).is_some_and(|i| locate(expr, scope) == Some(i));
    if expr.is_aggregate() || group.iter().any(same) {
        return Ok(());
    }
    if let Expr::Column(table, name) = expr {
        find_column(table.as_deref(), name, scope)?;
        fail!("{name} は、GROUP BY に書くか、まとめる計算の中に入れてください");
    }
    expr.children().into_iter().try_for_each(|child| loose_column(child, group, scope))
}

fn title(expr: &Expr) -> String {
    match expr {
        Expr::Column(_, name) => name.clone(),
        Expr::CountAll => "count".into(),
        Expr::Call(name, ..) => name.to_lowercase(),
        Expr::Value(value) => value.to_string(),
        _ => "?".into(),
    }
}

fn truth(value: &Value) -> Result<Option<bool>> {
    Ok(match value {
        Value::Null => None,
        Value::Bool(b) => Some(*b),
        other => fail!("{other} は、はいといいえのどちらでもありません"),
    })
}

fn eval(expr: &Expr, view: &View) -> Result<Value> {
    let wrap = |b: Option<bool>| b.map_or(Value::Null, Value::Bool);
    Ok(match expr {
        Expr::Value(value) => value.clone(),
        Expr::Column(table, name) => view.row[find_column(table.as_deref(), name, view.scope)?].clone(),
        Expr::Unary("NOT", a) => wrap(truth(&eval(a, view)?)?.map(|b| !b)),
        Expr::Unary(_, a) => match eval(a, view)? {
            Value::Null => Value::Null,
            Value::Int(n) => Value::Int(n.checked_neg().ok_or_else(too_big)?),
            Value::Real(n) => Value::Real(-n),
            other => fail!("{other} にマイナスは付けられません"),
        },
        // NULL は「わからない」。わからないものが混ざっていても、答えが決まることがある
        Expr::Binary("AND", a, b) => match truth(&eval(a, view)?)? {
            Some(false) => Value::Bool(false),
            left => match (left, truth(&eval(b, view)?)?) {
                (_, Some(false)) => Value::Bool(false),
                (Some(true), Some(true)) => Value::Bool(true),
                _ => Value::Null,
            },
        },
        Expr::Binary("OR", a, b) => match truth(&eval(a, view)?)? {
            Some(true) => Value::Bool(true),
            left => match (left, truth(&eval(b, view)?)?) {
                (_, Some(true)) => Value::Bool(true),
                (Some(false), Some(false)) => Value::Bool(false),
                _ => Value::Null,
            },
        },
        Expr::Binary(op, a, b) => binary(op, eval(a, view)?, eval(b, view)?)?,
        Expr::IsNull(a, not) => Value::Bool((eval(a, view)? == Value::Null) != *not),
        Expr::In(a, list, not) => {
            let value = eval(a, view)?;
            let mut answer = Some(false);
            for item in list {
                match value.compare(&eval(item, view)?)? {
                    Some(Ordering::Equal) => {
                        answer = Some(true);
                        break;
                    }
                    None => answer = None,
                    _ => {}
                }
            }
            wrap(answer.map(|b| b != *not))
        }
        Expr::Like(a, b, not) => match (eval(a, view)?, eval(b, view)?) {
            (Value::Null, _) | (_, Value::Null) => Value::Null,
            (Value::Text(text), Value::Text(pattern)) => Value::Bool(like(&text, &pattern) != *not),
            _ => fail!("LIKE は TEXT にだけ使えます"),
        },
        Expr::Case(arms, other) => {
            for (when, then) in arms {
                if truth(&eval(when, view)?)? == Some(true) {
                    return eval(then, view);
                }
            }
            other.as_ref().map_or(Ok(Value::Null), |other| eval(other, view))?
        }
        Expr::CountAll => match view.group {
            Some(group) => Value::Int(group.len() as i64),
            None => fail!("ここで COUNT は使えません"),
        },
        Expr::Call(name, args, distinct) if expr.is_aggregate() => aggregate(name, args, *distinct, view)?,
        Expr::Call(name, args, _) => call(name, args.iter().map(|arg| eval(arg, view)).collect::<Result<_>>()?)?,
    })
}

fn too_big() -> Error {
    Error("数が大きくなりすぎました".into())
}

fn binary(op: &str, a: Value, b: Value) -> Result<Value> {
    if ["=", "<>", "<", ">", "<=", ">="].contains(&op) {
        return Ok(a.compare(&b)?.map_or(Value::Null, |o| Value::Bool(match op {
            "=" => o.is_eq(),
            "<>" => o.is_ne(),
            "<" => o.is_lt(),
            ">" => o.is_gt(),
            "<=" => o.is_le(),
            _ => o.is_ge(),
        })));
    }
    Ok(match (a, b) {
        (Value::Null, _) | (_, Value::Null) => Value::Null,
        (a, b) if op == "||" => Value::Text(format!("{a}{b}")),
        (Value::Int(_) | Value::Real(_), Value::Int(0)) if op == "/" || op == "%" => fail!("0 では割れません"),
        (Value::Int(a), Value::Int(b)) => Value::Int(match op {
            "+" => a.checked_add(b),
            "-" => a.checked_sub(b),
            "*" => a.checked_mul(b),
            "/" => a.checked_div(b),
            _ => a.checked_rem(b),
        }.ok_or_else(too_big)?),
        (a @ (Value::Int(_) | Value::Real(_)), b @ (Value::Int(_) | Value::Real(_))) => {
            let (a, b) = (a.number(), b.number());
            let answer = match op {
                "+" => a + b,
                "-" => a - b,
                "*" => a * b,
                "/" => a / b,
                _ => a % b,
            };
            if !answer.is_finite() {
                fail!("数として表せない答えになりました");
            }
            Value::Real(answer)
        }
        (a, b) => fail!("{a} {op} {b} は計算できません"),
    })
}

fn aggregate(name: &str, args: &[Expr], distinct: bool, view: &View) -> Result<Value> {
    let Some(group) = view.group else { fail!("ここで {name} は使えません") };
    let [arg] = args else { fail!("{name} に渡すものは 1 つです") };
    if arg.has_aggregate() {
        fail!("まとめる計算の中で、もう一度まとめることはできません");
    }
    let mut values = group.iter().map(|row| eval(arg, &View { scope: view.scope, row, group: None })).collect::<Result<Row>>()?;
    values.retain(|v| *v != Value::Null);
    if distinct {
        let mut seen = BTreeSet::new();
        values.retain(|v| seen.insert(Key(v.clone())));
    }
    if name == "COUNT" {
        return Ok(Value::Int(values.len() as i64));
    }
    if matches!(name, "SUM" | "AVG") {
        if let Some(bad) = values.iter().find(|v| !matches!(v, Value::Int(_) | Value::Real(_))) {
            fail!("{name} は数にだけ使えます（{bad} がありました）");
        }
    }
    let count = values.len() as f64;
    Ok(match name {
        _ if values.is_empty() => Value::Null,
        "AVG" => Value::Real(values.iter().map(Value::number).sum::<f64>() / count),
        "SUM" => values.into_iter().map(Ok).reduce(|a, b| binary("+", a?, b?)).unwrap()?,
        "MIN" => values.into_iter().min_by(Value::order).unwrap(),
        _ => values.into_iter().max_by(Value::order).unwrap(),
    })
}

fn call(name: &str, args: Row) -> Result<Value> {
    if name == "COALESCE" {
        return Ok(args.into_iter().find(|v| *v != Value::Null).unwrap_or(Value::Null));
    }
    if args.contains(&Value::Null) {
        return Ok(Value::Null);
    }
    Ok(match (name, args.as_slice()) {
        ("LENGTH", [Value::Text(s)]) => Value::Int(s.chars().count() as i64),
        ("UPPER", [Value::Text(s)]) => Value::Text(s.to_uppercase()),
        ("LOWER", [Value::Text(s)]) => Value::Text(s.to_lowercase()),
        ("ABS", [Value::Int(n)]) => Value::Int(n.checked_abs().ok_or_else(too_big)?),
        ("ABS", [Value::Real(n)]) => Value::Real(n.abs()),
        ("ROUND", [v @ (Value::Int(_) | Value::Real(_))]) => Value::Real(v.number().round()),
        ("SUBSTR", [Value::Text(s), Value::Int(from), Value::Int(length)]) => Value::Text(s.chars().skip((*from - 1).max(0) as usize).take((*length).max(0) as usize).collect()),
        // どんな文字列にも「たぶん」を付ける
        ("TABUN", [v]) => Value::Text(format!("たぶん{v}")),
        _ => fail!("{name} は、その渡し方では使えません"),
    })
}

/// % は何文字でも、_ は 1 文字。大文字と小文字は区別する。
fn like(text: &str, pattern: &str) -> bool {
    let (text, pattern): (Vec<char>, Vec<char>) = (text.chars().collect(), pattern.chars().collect());
    let (mut t, mut p, mut star) = (0, 0, None);
    while t < text.len() {
        match pattern.get(p) {
            Some('%') => {
                star = Some((p, t));
                p += 1;
            }
            Some(c) if *c == '_' || *c == text[t] => {
                t += 1;
                p += 1;
            }
            // 合わなければ、最後の % に 1 文字多く食べさせてやり直す
            _ => match star {
                Some((at, ate)) => {
                    star = Some((at, ate + 1));
                    p = at + 1;
                    t = ate + 1;
                }
                None => return false,
            },
        }
    }
    pattern[p..].iter().all(|c| *c == '%')
}
