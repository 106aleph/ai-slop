use crate::ast::*;
use crate::lexer::{lex, Token};
use crate::value::{Type, Value};
use crate::{fail, Result};
use std::rc::Rc;

const DEEP: usize = 100;

struct Parser {
    tokens: Vec<Token>,
    at: usize,
    depth: usize,
}

const RESERVED: [&str; 36] = [
    "SELECT", "FROM", "WHERE", "GROUP", "BY", "HAVING", "ORDER", "LIMIT", "OFFSET", "JOIN", "LEFT", "INNER", "ON", "AS", "AND", "OR", "NOT", "IN", "IS", "NULL", "LIKE", "BETWEEN", "CASE", "WHEN", "THEN",
    "ELSE", "END", "INSERT", "INTO", "VALUES", "SET", "DISTINCT", "OUTER", "UNION", "INTERSECT", "EXCEPT",
];

/// セミコロンで区切った文を、全部読む。
pub fn parse(source: &str) -> Result<Vec<Statement>> {
    let mut p = Parser { tokens: lex(source)?, at: 0, depth: 0 };
    let mut statements = Vec::new();
    loop {
        while p.mark(";") {}
        if p.peek().is_none() {
            return Ok(statements);
        }
        statements.push(p.statement()?);
        if p.peek().is_some() && !p.mark(";") {
            fail!("{}のところが読めません", p.here());
        }
    }
}

impl Parser {
    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.at)
    }
    fn here(&self) -> String {
        match self.peek() {
            None => "終わり".into(),
            Some(Token::Word(s) | Token::Quoted(s) | Token::Text(s)) => format!("「{s}」"),
            Some(Token::Int(n)) => format!("「{n}」"),
            Some(Token::Real(n)) => format!("「{n}」"),
            Some(Token::Mark(m)) => format!("「{m}」"),
        }
    }
    fn mark(&mut self, mark: &str) -> bool {
        let hit = matches!(self.peek(), Some(Token::Mark(m)) if *m == mark);
        self.at += usize::from(hit);
        hit
    }
    fn is(&self, word: &str) -> bool {
        matches!(self.peek(), Some(Token::Word(w)) if w.eq_ignore_ascii_case(word))
    }
    fn word(&mut self, word: &str) -> bool {
        let hit = self.is(word);
        self.at += usize::from(hit);
        hit
    }
    fn words(&mut self, words: &[&str]) -> Result<()> {
        for word in words {
            if !self.word(word) {
                fail!("{}の前に {word} が要ります", self.here());
            }
        }
        Ok(())
    }
    fn need(&mut self, mark: &str) -> Result<()> {
        if !self.mark(mark) {
            fail!("{}の前に {mark} が要ります", self.here());
        }
        Ok(())
    }
    fn name(&mut self) -> Result<String> {
        let name = match self.peek() {
            Some(Token::Quoted(name)) => name.clone(),
            Some(Token::Word(name)) if !RESERVED.iter().any(|r| r.eq_ignore_ascii_case(name)) => name.to_lowercase(),
            _ => fail!("{}は名前に使えません", self.here()),
        };
        self.at += 1;
        Ok(name)
    }
    fn list<T>(&mut self, mut one: impl FnMut(&mut Self) -> Result<T>) -> Result<Vec<T>> {
        let mut all = vec![one(self)?];
        while self.mark(",") {
            all.push(one(self)?);
        }
        Ok(all)
    }

    fn statement(&mut self) -> Result<Statement> {
        if self.is("SELECT") {
            return Ok(Statement::Select(Box::new(self.select()?)));
        }
        if self.word("EXPLAIN") {
            return Ok(Statement::Explain(Box::new(self.select()?)));
        }
        if self.word("CREATE") {
            if self.word("VIEW") {
                let if_missing = self.if_missing()?;
                let name = self.name()?;
                self.words(&["AS"])?;
                let start = self.at;
                let select = Box::new(self.select()?);
                let text = self.tokens[start..self.at].iter().map(Token::to_string).collect::<Vec<_>>().join(" ");
                return Ok(Statement::View { name, text, select, if_missing });
            }
            let unique = self.word("UNIQUE");
            if unique || self.is("INDEX") {
                self.words(&["INDEX"])?;
                let if_missing = self.if_missing()?;
                let name = self.name()?;
                self.words(&["ON"])?;
                let table = self.name()?;
                self.need("(")?;
                let column = self.name()?;
                self.need(")")?;
                return Ok(Statement::Index { name, table, column, unique, if_missing });
            }
            self.words(&["TABLE"])?;
            let if_missing = self.if_missing()?;
            let table = self.name()?;
            self.need("(")?;
            let columns = self.list(Self::column)?;
            self.need(")")?;
            return Ok(Statement::Create { table, columns, if_missing });
        }
        if self.word("DROP") {
            let view = self.word("VIEW");
            let index = !view && self.word("INDEX");
            if !view && !index {
                self.words(&["TABLE"])?;
            }
            let if_exists = self.word("IF");
            if if_exists {
                self.words(&["EXISTS"])?;
            }
            let name = self.name()?;
            return Ok(match (view, index) {
                (true, _) => Statement::DropView { name, if_exists },
                (_, true) => Statement::DropIndex { name, if_exists },
                _ => Statement::Drop { table: name, if_exists },
            });
        }
        if self.word("INSERT") {
            self.words(&["INTO"])?;
            let table = self.name()?;
            let mut columns = Vec::new();
            if self.mark("(") {
                columns = self.list(Self::name)?;
                self.need(")")?;
            }
            if self.is("SELECT") {
                return Ok(Statement::Insert { table, columns, rows: Rows::Select(Box::new(self.select()?)) });
            }
            self.words(&["VALUES"])?;
            let rows = self.list(|p| {
                p.need("(")?;
                let row = p.list(Self::expr)?;
                p.need(")")?;
                Ok(row)
            })?;
            return Ok(Statement::Insert { table, columns, rows: Rows::Values(rows) });
        }
        if self.word("UPDATE") {
            let table = self.name()?;
            self.words(&["SET"])?;
            let set = self.list(|p| {
                let column = p.name()?;
                p.need("=")?;
                Ok((column, p.expr()?))
            })?;
            return Ok(Statement::Update { table, set, filter: self.filter("WHERE")? });
        }
        if self.word("DELETE") {
            self.words(&["FROM"])?;
            return Ok(Statement::Delete { table: self.name()?, filter: self.filter("WHERE")? });
        }
        for (word, statement) in [("BEGIN", Statement::Begin), ("COMMIT", Statement::Commit), ("ROLLBACK", Statement::Rollback)] {
            if self.word(word) {
                return Ok(statement);
            }
        }
        fail!("{}で始まる文は読めません", self.here())
    }

    fn if_missing(&mut self) -> Result<bool> {
        let hit = self.word("IF");
        if hit {
            self.words(&["NOT", "EXISTS"])?;
        }
        Ok(hit)
    }

    fn column(&mut self) -> Result<Column> {
        let name = self.name()?;
        let kind = match self.peek() {
            Some(Token::Word(w)) => match w.to_uppercase().as_str() {
                "INT" | "INTEGER" | "BIGINT" => Type::Int,
                "REAL" | "FLOAT" | "DOUBLE" => Type::Real,
                "TEXT" | "VARCHAR" | "STRING" => Type::Text,
                "BOOL" | "BOOLEAN" => Type::Bool,
                _ => fail!("{}という種類はありません", self.here()),
            },
            _ => fail!("{name} の種類（INTEGER、REAL、TEXT、BOOLEAN）が要ります"),
        };
        self.at += 1;
        let mut column = Column { name, kind, not_null: false, primary: false };
        loop {
            if self.word("NOT") {
                self.words(&["NULL"])?;
                column.not_null = true;
            } else if self.word("PRIMARY") {
                self.words(&["KEY"])?;
                column.primary = true;
                column.not_null = true;
            } else {
                return Ok(column);
            }
        }
    }

    fn filter(&mut self, word: &str) -> Result<Option<Expr>> {
        if self.word(word) { self.expr().map(Some) } else { Ok(None) }
    }

    fn source(&mut self) -> Result<Source> {
        if self.mark("(") {
            let query = Some(Box::new(self.select()?));
            self.need(")")?;
            self.word("AS");
            return Ok(Source { table: String::new(), query, alias: self.name()? });
        }
        let table = self.name()?;
        let alias = if self.word("AS") || matches!(self.peek(), Some(Token::Quoted(_))) || matches!(self.peek(), Some(Token::Word(w)) if !RESERVED.iter().any(|r| r.eq_ignore_ascii_case(w))) { self.name()? } else { table.clone() };
        Ok(Source { table, query: None, alias })
    }

    fn select(&mut self) -> Result<Select> {
        self.depth += 1;
        if self.depth > DEEP {
            fail!("かっこが深すぎます");
        }
        let mut select = self.core()?;
        loop {
            let joint = if self.word("UNION") {
                if self.word("ALL") { Joint::UnionAll } else { Joint::Union }
            } else if self.word("INTERSECT") {
                Joint::Intersect
            } else if self.word("EXCEPT") {
                Joint::Except
            } else {
                break;
            };
            select.more.push((joint, self.core()?));
        }
        if self.word("ORDER") {
            self.words(&["BY"])?;
            select.order = self.list(|p| {
                let expr = p.expr()?;
                let down = p.word("DESC");
                if !down {
                    p.word("ASC");
                }
                Ok((expr, down))
            })?;
        }
        select.limit = self.filter("LIMIT")?;
        select.offset = self.filter("OFFSET")?;
        self.depth -= 1;
        Ok(select)
    }

    fn query(&mut self) -> Result<Query> {
        let select = Box::new(self.select()?);
        self.need(")")?;
        Ok(Query { select, memo: Rc::default() })
    }

    /// UNION などでつなぐ前の、1 つ分。
    fn core(&mut self) -> Result<Select> {
        self.words(&["SELECT"])?;
        let distinct = self.word("DISTINCT");
        let items = self.list(|p| {
            if p.mark("*") {
                return Ok(None);
            }
            let expr = p.expr()?;
            let alias = if p.word("AS") { Some(p.name()?) } else { None };
            Ok(Some((expr, alias)))
        })?;
        let mut select = Select { distinct, items, from: None, joins: vec![], filter: None, group: vec![], having: None, more: vec![], order: vec![], limit: None, offset: None };
        if self.word("FROM") {
            select.from = Some(self.source()?);
            loop {
                let left = self.word("LEFT");
                if left {
                    self.word("OUTER");
                } else {
                    let inner = self.word("INNER");
                    if !inner && !self.is("JOIN") {
                        break;
                    }
                }
                self.words(&["JOIN"])?;
                let source = self.source()?;
                self.words(&["ON"])?;
                select.joins.push(Join { source, left, on: self.expr()? });
            }
        }
        select.filter = self.filter("WHERE")?;
        if self.word("GROUP") {
            self.words(&["BY"])?;
            select.group = self.list(Self::expr)?;
        }
        select.having = self.filter("HAVING")?;
        Ok(select)
    }

    fn expr(&mut self) -> Result<Expr> {
        self.depth += 1;
        if self.depth > DEEP {
            fail!("かっこが深すぎます");
        }
        let expr = self.or();
        self.depth -= 1;
        expr
    }
    fn or(&mut self) -> Result<Expr> {
        let mut left = self.and()?;
        while self.word("OR") {
            left = Expr::Binary("OR", Box::new(left), Box::new(self.and()?));
        }
        Ok(left)
    }
    fn and(&mut self) -> Result<Expr> {
        let mut left = self.not()?;
        while self.word("AND") {
            left = Expr::Binary("AND", Box::new(left), Box::new(self.not()?));
        }
        Ok(left)
    }
    fn not(&mut self) -> Result<Expr> {
        let mut flips = 0;
        while self.word("NOT") {
            flips += 1;
        }
        let expr = self.compare()?;
        Ok((0..flips).fold(expr, |e, _| Expr::Unary("NOT", Box::new(e))))
    }
    fn compare(&mut self) -> Result<Expr> {
        let left = self.sum()?;
        if self.word("IS") {
            let not = self.word("NOT");
            self.words(&["NULL"])?;
            return Ok(Expr::IsNull(Box::new(left), not));
        }
        let not = self.word("NOT");
        if self.word("IN") {
            self.need("(")?;
            if self.is("SELECT") {
                return Ok(Expr::InQuery(Box::new(left), self.query()?, not));
            }
            let list = self.list(Self::expr)?;
            self.need(")")?;
            return Ok(Expr::In(Box::new(left), list, not));
        }
        if self.word("LIKE") {
            return Ok(Expr::Like(Box::new(left), Box::new(self.sum()?), not));
        }
        if self.word("BETWEEN") {
            let low = self.sum()?;
            self.words(&["AND"])?;
            let high = self.sum()?;
            let both = Expr::Binary("AND", Box::new(Expr::Binary(">=", Box::new(left.clone()), Box::new(low))), Box::new(Expr::Binary("<=", Box::new(left), Box::new(high))));
            return Ok(if not { Expr::Unary("NOT", Box::new(both)) } else { both });
        }
        if not {
            fail!("{}の前に IN、LIKE、BETWEEN のどれかが要ります", self.here());
        }
        for op in ["=", "<>", "<=", ">=", "<", ">"] {
            if self.mark(op) {
                return Ok(Expr::Binary(op, Box::new(left), Box::new(self.sum()?)));
            }
        }
        Ok(left)
    }
    fn chain(&mut self, ops: &[&'static str], next: fn(&mut Self) -> Result<Expr>) -> Result<Expr> {
        let mut left = next(self)?;
        'more: loop {
            for op in ops {
                if self.mark(op) {
                    left = Expr::Binary(op, Box::new(left), Box::new(next(self)?));
                    continue 'more;
                }
            }
            return Ok(left);
        }
    }
    fn sum(&mut self) -> Result<Expr> {
        self.chain(&["+", "-", "||"], Self::product)
    }
    fn product(&mut self) -> Result<Expr> {
        self.chain(&["*", "/", "%"], Self::sign)
    }
    fn sign(&mut self) -> Result<Expr> {
        let mut minus = false;
        loop {
            if self.mark("-") {
                minus = !minus;
            } else if !self.mark("+") {
                break;
            }
        }
        let value = self.atom()?;
        Ok(if minus { Expr::Unary("-", Box::new(value)) } else { value })
    }

    fn atom(&mut self) -> Result<Expr> {
        let value = match self.peek() {
            Some(Token::Int(n)) => Value::Int(*n),
            Some(Token::Real(n)) => Value::Real(*n),
            Some(Token::Text(s)) => Value::Text(s.clone()),
            _ if self.is("NULL") => Value::Null,
            _ if self.is("TRUE") => Value::Bool(true),
            _ if self.is("FALSE") => Value::Bool(false),
            _ => return self.compound(),
        };
        self.at += 1;
        Ok(Expr::Value(value))
    }
    fn compound(&mut self) -> Result<Expr> {
        if self.is("EXISTS") && matches!(self.tokens.get(self.at + 1), Some(Token::Mark("("))) {
            self.at += 2;
            return Ok(Expr::Exists(self.query()?));
        }
        if self.mark("(") {
            if self.is("SELECT") {
                return Ok(Expr::Query(self.query()?));
            }
            let expr = self.expr()?;
            self.need(")")?;
            return Ok(expr);
        }
        if self.word("CASE") {
            let mut arms = Vec::new();
            while self.word("WHEN") {
                let when = self.expr()?;
                self.words(&["THEN"])?;
                arms.push((when, self.expr()?));
            }
            if arms.is_empty() {
                fail!("CASE には WHEN が要ります");
            }
            let other = self.filter("ELSE")?.map(Box::new);
            self.words(&["END"])?;
            return Ok(Expr::Case(arms, other));
        }
        let name = self.name()?;
        if self.mark("(") {
            let name = name.to_uppercase();
            if name == "COUNT" && self.mark("*") {
                self.need(")")?;
                return Ok(Expr::CountAll);
            }
            let distinct = self.word("DISTINCT");
            let args = if self.mark(")") {
                vec![]
            } else {
                let args = self.list(Self::expr)?;
                self.need(")")?;
                args
            };
            return Ok(Expr::Call(name, args, distinct));
        }
        if self.mark(".") {
            return Ok(Expr::Column(Some(name), self.name()?));
        }
        Ok(Expr::Column(None, name))
    }
}
