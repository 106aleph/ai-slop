use crate::ast::*;
use crate::parser::parse;
use crate::storage::{apply, Change, Log, Row, Table, Tables};
use crate::value::{Key, Value};
use crate::{fail, Error, Result};
use std::borrow::Cow;
use std::cell::Cell;
use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};
use std::ops::Bound;
use std::path::Path;
use std::rc::Rc;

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
    /// 式の中の SELECT が、いちばん外でどこの列まで見たか
    reach: Cell<usize>,
}

/// 今見ている行の列の並び。(表の呼び名, 列の名前)
type Scope = Vec<(String, String)>;

/// 式を計算するときに見えているもの。
struct View<'a> {
    db: &'a Database,
    /// 式の中の SELECT なら、その外で見えているもの
    outer: Option<&'a View<'a>>,
    scope: &'a Scope,
    row: &'a [Value],
    /// まとめて計算するときの、組の全部の行
    group: Option<&'a [&'a Row]>,
}

impl<'a> View<'a> {
    fn new(db: &'a Database, outer: Option<&'a View<'a>>, scope: &'a Scope, row: &'a [Value]) -> Self {
        View { db, outer, scope, row, group: None }
    }

    fn level(&self) -> usize {
        self.outer.map_or(0, |outer| outer.level() + 1)
    }

    /// 近いほうから順に、列を探す。
    fn column(&self, table: Option<&str>, name: &str) -> Result<Value> {
        let mut view = self;
        loop {
            if let Some(at) = seek(table, name, view.scope)? {
                let reach = &self.db.reach;
                reach.set(reach.get().min(view.level()));
                return Ok(view.row[at].clone());
            }
            view = view.outer.ok_or_else(|| missing(table, name))?;
        }
    }

    /// 式の中の SELECT を動かす。外の列を見ていなければ、答えを覚えておく。
    fn ask(&self, query: &Query) -> Result<Rc<Answer>> {
        if let Some(answer) = query.memo.get() {
            return Ok(answer.clone());
        }
        let reach = &self.db.reach;
        let before = reach.replace(usize::MAX);
        let (names, rows) = self.db.select(&query.select, Some(self))?;
        let first = rows.iter().map(|row| Key(row[0].clone())).collect();
        let answer = Rc::new(Answer { width: names.len(), rows, first });
        if reach.get() > self.level() {
            let _ = query.memo.set(answer.clone());
        }
        reach.set(before.min(reach.get()));
        Ok(answer)
    }

    /// 1 列だけの SELECT を動かす。
    fn ask_one(&self, query: &Query) -> Result<Rc<Answer>> {
        let answer = self.ask(query)?;
        if answer.width != 1 {
            fail!("ここに書ける SELECT は 1 列だけです（{} 列あります）", answer.width);
        }
        Ok(answer)
    }
}

impl Database {
    /// ファイルに残らないデータベース。
    pub fn memory() -> Self {
        Database { tables: Tables::new(), log: None, open: None, reach: Cell::new(usize::MAX) }
    }

    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let (log, tables) = Log::open(path.as_ref())?;
        Ok(Database { tables, log: Some(log), open: None, reach: Cell::new(usize::MAX) })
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
            Statement::Select(select) => {
                let (columns, rows) = self.select(&select, None)?;
                return Ok(Output::Rows { columns, rows });
            }
            Statement::Explain(select) => {
                let mut rows = Vec::new();
                self.explain(&select, &mut rows)?;
                return Ok(Output::Rows { columns: vec!["探し方".into()], rows: rows.into_iter().map(|line| vec![Value::Text(line)]).collect() });
            }
            Statement::View { name, text, select, if_missing } => {
                if self.tables.contains_key(&name) {
                    if if_missing {
                        return Ok(Output::Done("もうあります", 0));
                    }
                    fail!("{name} という表は、もうあります");
                }
                // 動かないものは、覚える前に断る
                self.select(&select, None)?;
                ("ビューを作りました", vec![Change::View(name, text)], 0)
            }
            Statement::DropView { name, if_exists } => match self.tables.get(&name) {
                Some(table) if table.view.is_some() => ("ビューを消しました", vec![Change::Drop(name)], 0),
                Some(_) => fail!("{name} は、ビューではなく表です"),
                None if if_exists => return Ok(Output::Done("もともとありません", 0)),
                None => fail!("{name} というビューはありません"),
            },
            Statement::Index { name, table, column, unique: only, if_missing } => {
                if self.index(&name).is_some() {
                    if if_missing {
                        return Ok(Output::Done("もうあります", 0));
                    }
                    fail!("{name} という索引は、もうあります");
                }
                let found = self.table(&table)?;
                let at = column_at(found, &table, &column)?;
                let mut seen = BTreeSet::new();
                if let Some(row) = found.rows.values().find(|row| only && row[at] != Value::Null && !seen.insert(Key(row[at].clone()))) {
                    fail!("{column} が {} の行が 2 つあるので、UNIQUE にできません", row[at]);
                }
                ("索引を作りました", vec![Change::Index(table, name, at as u32, only)], 0)
            }
            Statement::DropIndex { name, if_exists } => match self.index(&name) {
                Some(table) => ("索引を消しました", vec![Change::Unindex(table.clone(), name)], 0),
                None if if_exists => return Ok(Output::Done("もともとありません", 0)),
                None => fail!("{name} という索引はありません"),
            },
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

    /// 行を持っている、本物の表。
    fn table(&self, name: &str) -> Result<&Table> {
        match self.tables.get(name) {
            Some(table) if table.view.is_some() => fail!("{name} はビューなので、中身は変えられません"),
            Some(table) => Ok(table),
            None => fail!("{name} という表はありません"),
        }
    }

    /// 索引を持っている表の名前。
    fn index(&self, name: &str) -> Option<&String> {
        self.tables.iter().find(|(_, table)| table.indexes.iter().any(|index| index.name == name)).map(|(table, _)| table)
    }

    fn insert(&self, name: String, columns: &[String], rows: &Rows) -> Result<(&'static str, Vec<Change>, usize)> {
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
        let rows = match rows {
            Rows::Select(select) => self.select(select, None)?.1,
            Rows::Values(rows) => rows.iter().map(|row| row.iter().map(|expr| eval(expr, &View::new(self, None, &vec![], &[]))).collect()).collect::<Result<_>>()?,
        };
        let count = rows.len();
        let mut last = table.keys.last_key_value().map_or(0, |(k, _)| k.0.number() as i64);
        let mut changes = Vec::new();
        for (id, row) in (table.next..).zip(rows) {
            if row.len() != places.len() {
                fail!("列は {} 個なのに、値が {} 個あります", places.len(), row.len());
            }
            let mut values = vec![Value::Null; table.columns.len()];
            for (at, value) in places.iter().zip(row) {
                values[*at] = value;
            }
            // 整数の主キーを書かなければ、次の番号が付く
            if let Some(key) = table.primary() {
                if values[key] == Value::Null && table.columns[key].kind == crate::value::Type::Int {
                    let Some(next) = last.checked_add(1) else { fail!("番号を使い切りました") };
                    values[key] = Value::Int(next);
                }
            }
            let values = checked(table, values)?;
            if let Some(key) = table.primary() {
                last = last.max(values[key].number() as i64);
            }
            changes.push(Change::Put(name.clone(), id, values));
        }
        unique(table, &changes)?;
        Ok(("入れました", changes, count))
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
                next[*at] = eval(expr, &View::new(self, None, &scope, row))?;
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
        for (id, row) in candidates(table, name, Some(filter), &View::new(self, None, &vec![], &[]))?.0 {
            if truth(&eval(filter, &View::new(self, None, &scope, row))?)? == Some(true) {
                ids.push(id);
            }
        }
        Ok(ids)
    }

    fn select(&self, select: &Select, outer: Option<&View>) -> Result<(Vec<String>, Vec<Row>)> {
        let (names, result) = if select.more.is_empty() { self.core(select, outer)? } else { self.joint(select, outer)? };
        let count = |expr: &Option<Expr>, other: usize| -> Result<usize> {
            let Some(expr) = expr else { return Ok(other) };
            match eval(expr, &View::new(self, outer, &vec![], &[]))? {
                Value::Int(n) if n >= 0 => Ok(n as usize),
                other => fail!("行の数に {other} は使えません"),
            }
        };
        Ok((names, result.into_iter().skip(count(&select.offset, 0)?).take(count(&select.limit, usize::MAX)?).collect()))
    }

    /// UNION、INTERSECT、EXCEPT。左から順に計算して、最後に並べる。
    fn joint(&self, select: &Select, outer: Option<&View>) -> Result<(Vec<String>, Vec<Row>)> {
        let keys = |row: &Row| row.iter().cloned().map(Key).collect::<Vec<_>>();
        let first = Select { more: vec![], order: vec![], ..select.clone() };
        let (names, mut all) = self.core(&first, outer)?;
        for (joint, next) in &select.more {
            let (others, rows) = self.core(next, outer)?;
            if others.len() != names.len() {
                fail!("つなぐ SELECT の列の数が違います（{} 列と {} 列）", names.len(), others.len());
            }
            if matches!(joint, Joint::Union | Joint::UnionAll) {
                all.extend(rows);
            } else {
                let there: BTreeSet<_> = rows.iter().map(keys).collect();
                all.retain(|row| there.contains(&keys(row)) == (*joint == Joint::Intersect));
            }
            if *joint != Joint::UnionAll {
                let mut seen = BTreeSet::new();
                all.retain(|row| seen.insert(keys(row)));
            }
        }
        let order = select.order.iter().map(|(expr, down)| {
            let at = match expr {
                Expr::Value(Value::Int(n)) => usize::try_from(*n - 1).ok().filter(|at| *at < names.len()),
                Expr::Column(None, name) => names.iter().position(|one| one == name),
                _ => None,
            };
            match at {
                Some(at) => Ok((at, *down)),
                None => fail!("つないだあとの ORDER BY には、出す列の名前か番号を書いてください"),
            }
        }).collect::<Result<Vec<_>>>()?;
        all.sort_by(|a, b| order.iter().map(|(at, down)| if *down { b[*at].order(&a[*at]) } else { a[*at].order(&b[*at]) }).find(|o| o.is_ne()).unwrap_or(Ordering::Equal));
        Ok((names, all))
    }

    fn core(&self, select: &Select, outer: Option<&View>) -> Result<(Vec<String>, Vec<Row>)> {
        let (scope, mut rows) = self.from(select, outer)?;
        if let Some(filter) = &select.filter {
            if filter.has_aggregate() {
                fail!("WHERE で、まとめる計算はできません（HAVING を使ってください）");
            }
            let mut kept = Vec::new();
            for row in rows {
                if truth(&eval(filter, &View::new(self, outer, &scope, &row))?)? == Some(true) {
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
                loose_column(expr, &select.group, &scope, outer)?;
            }
            let mut groups: BTreeMap<Vec<Key>, Vec<&Row>> = BTreeMap::new();
            for row in &rows {
                let key = select.group.iter().map(|e| eval(e, &View::new(self, outer, &scope, row)).map(Key)).collect::<Result<Vec<_>>>()?;
                groups.entry(key).or_default().push(row);
            }
            if select.group.is_empty() {
                groups.entry(vec![]).or_default();
            }
            let empty = vec![Value::Null; scope.len()];
            for group in groups.values() {
                let view = View { group: Some(group), ..View::new(self, outer, &scope, group.first().map_or(&empty, |row| row)) };
                let keep = select.having.as_ref().map_or(Ok(Some(true)), |having| truth(&eval(having, &view)?))?;
                if keep == Some(true) {
                    emit(&view)?;
                }
            }
        } else {
            for row in &rows {
                emit(&View::new(self, outer, &scope, row))?;
            }
        }

        if select.distinct {
            let mut seen = BTreeSet::new();
            result.retain(|(row, _)| seen.insert(row.iter().cloned().map(Key).collect::<Vec<_>>()));
        }
        result.sort_by(|(_, a), (_, b)| {
            a.iter().zip(b).zip(&order).map(|((a, b), (_, down))| if *down { b.order(a) } else { a.order(b) }).find(|o| o.is_ne()).unwrap_or(Ordering::Equal)
        });
        Ok((items.into_iter().map(|(_, title)| title).collect(), result.into_iter().map(|(row, _)| row).collect()))
    }

    /// 表ならそのまま、ビューや FROM (SELECT …) なら動かして、行をそろえる。
    fn source(&self, source: &Source, hint: Option<&Expr>, outer: Option<&View>) -> Result<(Scope, Vec<Cow<'_, Row>>)> {
        let (names, rows) = match (&source.query, self.tables.get(&source.table)) {
            (Some(query), _) => self.select(query, outer)?,
            (None, Some(Table { view: Some(text), .. })) => {
                let mut parsed = parse(text)?;
                let Some(Statement::Select(select)) = parsed.pop() else { fail!("{} というビューが壊れています", source.table) };
                self.select(&select, None).map_err(|error| Error(format!("ビュー {}: {error}", source.table)))?
            }
            _ => {
                let table = self.table(&source.table)?;
                let rows = match outer {
                    Some(outer) => candidates(table, &source.alias, hint, outer)?,
                    None => candidates(table, &source.alias, hint, &View::new(self, None, &vec![], &[]))?,
                };
                return Ok((scope_of(&source.alias, table), rows.0.into_iter().map(|(_, row)| Cow::Borrowed(row)).collect()));
            }
        };
        Ok((names.into_iter().map(|name| (source.alias.clone(), name)).collect(), rows.into_iter().map(Cow::Owned).collect()))
    }

    /// どの表を、どうやって探すか。動かさずに答える。
    fn explain(&self, select: &Select, lines: &mut Vec<String>) -> Result<()> {
        let sources = select.from.iter().chain(select.joins.iter().map(|join| &join.source));
        for (i, source) in sources.enumerate() {
            let name = &source.alias;
            match (&source.query, self.tables.get(&source.table)) {
                (Some(query), _) => {
                    lines.push(format!("{name}: かっこの中を先に動かす"));
                    self.explain(query, lines)?;
                }
                (None, Some(Table { view: Some(text), .. })) => {
                    lines.push(format!("{name}: ビューを動かす"));
                    if let Some(Statement::Select(select)) = parse(text)?.pop() {
                        self.explain(&select, lines)?;
                    }
                }
                _ => {
                    let hint = if select.joins.is_empty() { select.filter.as_ref() } else { None };
                    let (rows, how) = candidates(self.table(&source.table)?, name, hint, &View::new(self, None, &vec![], &[]))?;
                    lines.push(if i > 0 { format!("{name}: 前の行に合うものを探す") } else { format!("{name}: {how}（{} 行）", rows.len()) });
                }
            }
        }
        select.more.iter().try_for_each(|(_, next)| self.explain(next, lines))
    }

    fn from(&self, select: &Select, outer: Option<&View>) -> Result<(Scope, Vec<Row>)> {
        let Some(source) = &select.from else { return Ok((vec![], vec![vec![]])) };
        // 結合しないときだけ、主キーや索引で絞り込める
        let hint = if select.joins.is_empty() { select.filter.as_ref() } else { None };
        let (mut scope, first) = self.source(source, hint, outer)?;
        let mut rows: Vec<Row> = first.into_iter().map(Cow::into_owned).collect();
        let mut names = vec![&source.alias];
        for join in &select.joins {
            if names.contains(&&join.source.alias) {
                fail!("{} が 2 回出てきます。AS で別の名前を付けてください", join.source.alias);
            }
            names.push(&join.source.alias);
            let (right_scope, right_rows) = self.source(&join.source, None, outer)?;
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
                for row in right_rows.iter().map(|row| &**row).filter(|row| row[r] != Value::Null) {
                    index.entry(Key(row[r].clone())).or_default().push(row);
                }
            }
            let all: Vec<&Row> = right_rows.iter().map(|row| &**row).collect();
            let mut joined = Vec::new();
            for left in rows {
                let mut hit = false;
                let options: &[&Row] = match fast {
                    Some((l, _)) => index.get(&Key(left[l].clone())).map_or(&[], Vec::as_slice),
                    None => &all,
                };
                for right in options {
                    let row: Row = left.iter().chain(right.iter()).cloned().collect();
                    if truth(&eval(&join.on, &View::new(self, outer, &scope, &row))?)? == Some(true) {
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

/// 全部変え終わったあとで、主キーと UNIQUE の索引が重なっていないか見る。だから、2 つの行の鍵の入れ替えもできる。
fn unique(table: &Table, changes: &[Change]) -> Result<()> {
    let changed: BTreeMap<u64, &Row> = changes.iter().filter_map(|c| if let Change::Put(_, id, row) = c { Some((*id, row)) } else { None }).collect();
    let once = |at: usize, taken: &dyn Fn(&Key) -> bool| -> Result<()> {
        let mut seen = BTreeSet::new();
        for row in changed.values().filter(|row| row[at] != Value::Null) {
            let value = Key(row[at].clone());
            if taken(&value) || !seen.insert(value.clone()) {
                fail!("{} が {} の行は、もうあります", table.columns[at].name, value.0);
            }
        }
        Ok(())
    };
    if let Some(key) = table.primary() {
        once(key, &|value| table.keys.get(value).is_some_and(|owner| !changed.contains_key(owner)))?;
    }
    for index in table.indexes.iter().filter(|index| index.unique) {
        once(index.column, &|value| index.ids.get(value).is_some_and(|owners| owners.iter().any(|owner| !changed.contains_key(owner))))?;
    }
    Ok(())
}

/// 端の値と、端も入るか
type Edge = Option<(Key, bool)>;
type Found<'a> = (Vec<(u64, &'a Row)>, String);

/// WHERE から、主キーか索引で絞り込めるところを探す。条件に合わない行が混ざっていてもよいが、合う行は全部入れる。
/// 1 つの値に決まるものが先。なければ範囲。どちらもなければ全部。outer は、外の SELECT で見えているもの。
fn candidates<'a>(table: &'a Table, alias: &str, filter: Option<&Expr>, outer: &View) -> Result<Found<'a>> {
    fn split<'e>(expr: &'e Expr, all: &mut Vec<(&'static str, &'e Expr, &'e Expr)>) {
        match expr {
            Expr::Binary("AND", a, b) => {
                split(a, all);
                split(b, all);
            }
            Expr::Binary(op, a, b) => {
                let back = match *op {
                    "=" => "=",
                    "<" => ">",
                    ">" => "<",
                    "<=" => ">=",
                    ">=" => "<=",
                    _ => return,
                };
                all.extend([(*op, &**a, &**b), (back, &**b, &**a)]);
            }
            _ => {}
        }
    }
    let scope = scope_of(alias, table);
    let mut tests = Vec::new();
    if let Some(filter) = filter {
        split(filter, &mut tests);
    }
    // (列, 比べ方, 値)。値は、この表の行を見なくても決まるものだけ。種類が違えば使わずに、あとで比べられないと言わせる
    let mut fixed: Vec<(usize, &str, Value)> = Vec::new();
    for (op, column, value) in tests {
        let Some(at) = locate(column, &scope) else { continue };
        let value = match value {
            Expr::Value(value) => value.clone(),
            Expr::Column(t, name) if seek(t.as_deref(), name, &scope)?.is_none() => outer.column(t.as_deref(), name)?,
            _ => continue,
        };
        if value.clone().into_type(table.columns[at].kind, "").is_ok() {
            fixed.push((at, op, value));
        }
    }
    let pick = |ids: BTreeSet<u64>, how: String| Ok((ids.into_iter().map(|id| (id, &table.rows[&id])).collect(), how));
    for (at, _, value) in fixed.iter().filter(|(_, op, _)| *op == "=") {
        if *value == Value::Null {
            return pick(BTreeSet::new(), "NULL とは等しくならない".into());
        }
        let key = Key(value.clone());
        if table.primary() == Some(*at) {
            return pick(table.keys.get(&key).copied().into_iter().collect(), "主キーで引く".into());
        }
        if let Some(index) = table.indexes.iter().find(|index| index.column == *at) {
            return pick(index.ids.get(&key).cloned().unwrap_or_default(), format!("索引 {} で引く", index.name));
        }
    }
    let range = |at: usize| {
        // 下は大きいほう、上は小さいほうに狭めていく
        let (mut low, mut high): (Edge, Edge) = (None, None);
        for (_, op, value) in fixed.iter().filter(|(column, op, value)| *column == at && *op != "=" && *value != Value::Null) {
            let (side, tighter) = if op.starts_with('>') { (&mut low, Ordering::Greater) } else { (&mut high, Ordering::Less) };
            let (key, ends) = (Key(value.clone()), op.ends_with('='));
            if side.as_ref().is_none_or(|(old, _)| key.cmp(old) == tighter || key == *old && !ends) {
                *side = Some((key, ends));
            }
        }
        if low.is_none() && high.is_none() {
            return None;
        }
        let bound = |(key, ends): (Key, bool)| if ends { Bound::Included(key) } else { Bound::Excluded(key) };
        // さかさまの範囲には、何もない
        let empty = matches!((&low, &high), (Some((a, x)), Some((b, y))) if a > b || a == b && !(*x && *y));
        // いちばん小さいのは NULL。下が決まっていなくても、入れない
        Some((!empty).then(|| (bound(low.unwrap_or((Key(Value::Null), false))), high.map_or(Bound::Unbounded, bound))))
    };
    if let Some(found) = table.primary().and_then(range) {
        let ids = found.map(|range| table.keys.range(range).map(|(_, id)| *id).collect());
        return pick(ids.unwrap_or_default(), "主キーの範囲で引く".into());
    }
    for index in &table.indexes {
        if let Some(found) = range(index.column) {
            let ids = found.map(|range| index.ids.range(range).flat_map(|(_, ids)| ids).copied().collect());
            return pick(ids.unwrap_or_default(), format!("索引 {} の範囲で引く", index.name));
        }
    }
    Ok((table.rows.iter().map(|(id, row)| (*id, row)).collect(), "全部見る".into()))
}

fn locate(expr: &Expr, scope: &Scope) -> Option<usize> {
    let Expr::Column(table, name) = expr else { return None };
    seek(table.as_deref(), name, scope).ok()?
}

/// この中に列があれば、その場所。2 つあれば断る。
fn seek(table: Option<&str>, name: &str, scope: &Scope) -> Result<Option<usize>> {
    let mut found = scope.iter().enumerate().filter(|(_, (t, n))| n == name && table.is_none_or(|table| table == t));
    match (found.next(), found.next()) {
        (Some(_), Some(_)) => fail!("{} は 2 つの表にあります。表の名前も書いてください", full(table, name)),
        (first, _) => Ok(first.map(|(i, _)| i)),
    }
}

fn full(table: Option<&str>, name: &str) -> String {
    table.map_or(name.to_string(), |t| format!("{t}.{name}"))
}

fn missing(table: Option<&str>, name: &str) -> Error {
    Error(format!("{} という列はありません", full(table, name)))
}

/// まとめたあとで、どの行の値か決まらない列があれば断る。
fn loose_column(expr: &Expr, group: &[Expr], scope: &Scope, outer: Option<&View>) -> Result<()> {
    let same = |a: &Expr| a == expr || locate(a, scope).is_some_and(|i| locate(expr, scope) == Some(i));
    if expr.is_aggregate() || group.iter().any(same) {
        return Ok(());
    }
    if let Expr::Column(table, name) = expr {
        if seek(table.as_deref(), name, scope)?.is_some() {
            fail!("{name} は、GROUP BY に書くか、まとめる計算の中に入れてください");
        }
        // 外の SELECT の列なら、1 つに決まっている
        return outer.ok_or_else(|| missing(table.as_deref(), name))?.column(table.as_deref(), name).map(|_| ());
    }
    expr.children().into_iter().try_for_each(|child| loose_column(child, group, scope, outer))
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
        Expr::Column(table, name) => view.column(table.as_deref(), name)?,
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
        Expr::Query(query) => {
            let answer = view.ask_one(query)?;
            match &answer.rows[..] {
                [] => Value::Null,
                [row] => row[0].clone(),
                rows => fail!("1 つの値がほしいところに、{} 行あります", rows.len()),
            }
        }
        Expr::Exists(query) => Value::Bool(!view.ask(query)?.rows.is_empty()),
        Expr::InQuery(a, query, not) => {
            let value = eval(a, view)?;
            let first = &view.ask_one(query)?.first;
            // 種類が違えば、比べられないと言わせる
            if let Some(Key(other)) = first.last() {
                value.compare(other)?;
            }
            let unknown = !first.is_empty() && (value == Value::Null || first.contains(&Key(Value::Null)));
            wrap(match first.contains(&Key(value.clone())) {
                true if value != Value::Null => Some(!not),
                _ if unknown => None,
                _ => Some(*not),
            })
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
    let mut values = group.iter().map(|row| eval(arg, &View::new(view.db, view.outer, view.scope, row))).collect::<Result<Row>>()?;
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
