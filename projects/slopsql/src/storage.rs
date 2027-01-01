//! 1 つのファイルに、変更を後ろへ書き足していく。
//! 1 回の確定が 1 かたまりで、長さと CRC-32 が付く。途中で電源が落ちても、半端なかたまりは捨てられるだけで、前の分は残る。
use crate::ast::Column;
use crate::value::{take, Key, Type, Value};
use crate::{fail, Result};
use std::collections::{BTreeMap, BTreeSet};
use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

pub type Row = Vec<Value>;

#[derive(Debug, Clone, PartialEq)]
pub enum Change {
    Create(String, Vec<Column>),
    Drop(String),
    Put(String, u64, Row),
    Delete(String, u64),
    /// 名前と、SELECT の文
    View(String, String),
    /// 表、索引の名前、列の番号、重なってはいけないか
    Index(String, String, u32, bool),
    /// 表と、索引の名前
    Unindex(String, String),
}

/// 主キー以外の列から、行を引くもの。中身はファイルに書かず、開くたびに作る。
#[derive(Debug, Clone)]
pub struct Index {
    pub name: String,
    pub column: usize,
    pub unique: bool,
    pub ids: BTreeMap<Key, BTreeSet<u64>>,
}

impl Index {
    fn put(&mut self, id: u64, row: &Row) {
        self.ids.entry(Key(row[self.column].clone())).or_default().insert(id);
    }
    fn remove(&mut self, id: u64, row: &Row) {
        let key = Key(row[self.column].clone());
        if let Some(ids) = self.ids.get_mut(&key) {
            ids.remove(&id);
            if ids.is_empty() {
                self.ids.remove(&key);
            }
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct Table {
    pub columns: Vec<Column>,
    pub rows: BTreeMap<u64, Row>,
    pub next: u64,
    /// 主キー → 行の番号
    pub keys: BTreeMap<Key, u64>,
    pub indexes: Vec<Index>,
    /// ビューなら、その SELECT の文。行は持たない
    pub view: Option<String>,
}

impl Table {
    pub fn primary(&self) -> Option<usize> {
        self.columns.iter().position(|c| c.primary)
    }
}

pub type Tables = BTreeMap<String, Table>;

pub fn apply(tables: &mut Tables, change: &Change) {
    match change {
        Change::Create(name, columns) => {
            tables.insert(name.clone(), Table { columns: columns.clone(), next: 1, ..Table::default() });
        }
        Change::Drop(name) => {
            tables.remove(name);
        }
        Change::View(name, text) => {
            tables.insert(name.clone(), Table { view: Some(text.clone()), ..Table::default() });
        }
        Change::Index(name, index, column, unique) => {
            let Some(table) = tables.get_mut(name) else { return };
            let mut index = Index { name: index.clone(), column: *column as usize, unique: *unique, ids: BTreeMap::new() };
            table.rows.iter().for_each(|(id, row)| index.put(*id, row));
            table.indexes.push(index);
        }
        Change::Unindex(name, index) => {
            let Some(table) = tables.get_mut(name) else { return };
            table.indexes.retain(|one| one.name != *index);
        }
        Change::Put(name, id, row) => {
            let Some(table) = tables.get_mut(name) else { return };
            let old = table.rows.insert(*id, row.clone());
            for index in &mut table.indexes {
                if let Some(old) = &old {
                    index.remove(*id, old);
                }
                index.put(*id, row);
            }
            if let Some(key) = table.primary() {
                // 鍵を入れ替える途中では、ほかの行がもうその鍵を持っていることがある
                if let Some(old) = old {
                    let old = Key(old[key].clone());
                    if table.keys.get(&old) == Some(id) {
                        table.keys.remove(&old);
                    }
                }
                table.keys.insert(Key(row[key].clone()), *id);
            }
            table.next = table.next.max(id + 1);
        }
        Change::Delete(name, id) => {
            let Some(table) = tables.get_mut(name) else { return };
            let old = table.rows.remove(id);
            if let Some(row) = &old {
                table.indexes.iter_mut().for_each(|index| index.remove(*id, row));
            }
            if let (Some(row), Some(key)) = (old, table.primary()) {
                let old = Key(row[key].clone());
                if table.keys.get(&old) == Some(id) {
                    table.keys.remove(&old);
                }
            }
        }
    }
}

const MAGIC: &[u8; 8] = b"SLOPSQL1";

pub struct Log {
    file: File,
    path: PathBuf,
    size: u64,
    /// まとめ直したときの大きさ。ここから何倍も太ったら、またまとめる
    base: u64,
}

impl Log {
    pub fn open(path: &Path) -> Result<(Log, Tables)> {
        let mut file = OpenOptions::new().read(true).write(true).create(true).truncate(false).open(path)?;
        if file.try_lock().is_err() {
            fail!("{} は、ほかで使っています", path.display());
        }
        let mut data = Vec::new();
        file.read_to_end(&mut data)?;
        let mut tables = Tables::new();
        let mut good = MAGIC.len();
        if data.len() < MAGIC.len() && MAGIC.starts_with(&data) {
            file.set_len(0)?;
            file.seek(SeekFrom::Start(0))?;
            file.write_all(MAGIC)?;
            file.sync_all()?;
        } else if !data.starts_with(MAGIC) {
            fail!("{} は slopsql のファイルではありません", path.display());
        } else {
            while let Some((changes, next)) = read_block(&data, good) {
                changes.iter().for_each(|change| apply(&mut tables, change));
                good = next;
            }
            // 書きかけで終わっていたら、そこから先を捨てる
            file.set_len(good as u64)?;
        }
        file.seek(SeekFrom::Start(good as u64))?;
        Ok((Log { file, path: path.to_path_buf(), size: good as u64, base: 4096 }, tables))
    }

    /// 全部ディスクに届いてから戻る。
    pub fn append(&mut self, changes: &[Change]) -> Result<()> {
        let block = write_block(changes);
        if let Err(error) = self.file.write_all(&block).and_then(|()| self.file.sync_data()) {
            // 半端に書けた分を残すと、次の確定がその後ろに付いて読めなくなる
            let _ = self.file.set_len(self.size);
            let _ = self.file.seek(SeekFrom::Start(self.size));
            return Err(error.into());
        }
        self.size += block.len() as u64;
        Ok(())
    }

    pub fn is_fat(&self) -> bool {
        self.size > self.base.max(1 << 20) * 4
    }

    /// 今ある行だけを新しいファイルに書いて、入れ替える。
    pub fn compact(&mut self, tables: &Tables) -> Result<()> {
        let temporary = self.path.with_extension("compact");
        let mut file = OpenOptions::new().read(true).write(true).create(true).truncate(true).open(&temporary)?;
        file.write_all(MAGIC)?;
        let mut size = MAGIC.len() as u64;
        for (name, table) in tables {
            let mut changes = vec![Change::Create(name.clone(), table.columns.clone())];
            if let Some(text) = &table.view {
                changes = vec![Change::View(name.clone(), text.clone())];
            }
            changes.extend(table.indexes.iter().map(|one| Change::Index(name.clone(), one.name.clone(), one.column as u32, one.unique)));
            changes.extend(table.rows.iter().map(|(id, row)| Change::Put(name.clone(), *id, row.clone())));
            for part in changes.chunks(1000) {
                let block = write_block(part);
                file.write_all(&block)?;
                size += block.len() as u64;
            }
        }
        file.sync_all()?;
        if file.try_lock().is_err() {
            fail!("まとめ直したファイルを押さえられませんでした");
        }
        std::fs::rename(&temporary, &self.path)?;
        self.file = file;
        self.size = size;
        self.base = size;
        Ok(())
    }

    pub fn size(&self) -> u64 {
        self.size
    }
}

fn text(out: &mut Vec<u8>, s: &str) {
    Value::Text(s.to_string()).encode(out);
}

fn write_block(changes: &[Change]) -> Vec<u8> {
    let mut body = Vec::new();
    for change in changes {
        match change {
            Change::Create(name, columns) => {
                body.push(1);
                text(&mut body, name);
                body.extend((columns.len() as u32).to_le_bytes());
                for c in columns {
                    text(&mut body, &c.name);
                    body.extend([c.kind as u8, u8::from(c.not_null), u8::from(c.primary)]);
                }
            }
            Change::Drop(name) => {
                body.push(2);
                text(&mut body, name);
            }
            Change::Put(name, id, row) => {
                body.push(3);
                text(&mut body, name);
                body.extend(id.to_le_bytes());
                body.extend((row.len() as u32).to_le_bytes());
                row.iter().for_each(|value| value.encode(&mut body));
            }
            Change::Delete(name, id) => {
                body.push(4);
                text(&mut body, name);
                body.extend(id.to_le_bytes());
            }
            Change::View(name, select) => {
                body.push(5);
                text(&mut body, name);
                text(&mut body, select);
            }
            Change::Index(name, index, column, unique) => {
                body.push(6);
                text(&mut body, name);
                text(&mut body, index);
                body.extend(column.to_le_bytes());
                body.push(u8::from(*unique));
            }
            Change::Unindex(name, index) => {
                body.push(7);
                text(&mut body, name);
                text(&mut body, index);
            }
        }
    }
    let mut block = (body.len() as u32).to_le_bytes().to_vec();
    block.extend(crc32(&body).to_le_bytes());
    block.extend(body);
    block
}

fn read_block(data: &[u8], at: usize) -> Option<(Vec<Change>, usize)> {
    let mut rest = data.get(at..)?;
    let length = u32::from_le_bytes(take(&mut rest)?) as usize;
    let sum = u32::from_le_bytes(take(&mut rest)?);
    let mut body = rest.get(..length)?;
    if crc32(body) != sum {
        return None;
    }
    let mut changes = Vec::new();
    while !body.is_empty() {
        changes.push(read_change(&mut body)?);
    }
    Some((changes, at + 8 + length))
}

fn read_change(body: &mut &[u8]) -> Option<Change> {
    let [kind] = take(body)?;
    let Value::Text(name) = Value::decode(body)? else { return None };
    Some(match kind {
        1 => {
            let count = u32::from_le_bytes(take(body)?);
            let mut columns = Vec::new();
            for _ in 0..count {
                let Value::Text(name) = Value::decode(body)? else { return None };
                let [kind, not_null, primary] = take(body)?;
                let kind = *[Type::Bool, Type::Int, Type::Real, Type::Text].get(kind as usize)?;
                columns.push(Column { name, kind, not_null: not_null != 0, primary: primary != 0 });
            }
            Change::Create(name, columns)
        }
        2 => Change::Drop(name),
        3 => {
            let id = u64::from_le_bytes(take(body)?);
            let count = u32::from_le_bytes(take(body)?);
            Change::Put(name, id, (0..count).map(|_| Value::decode(body)).collect::<Option<Row>>()?)
        }
        4 => Change::Delete(name, u64::from_le_bytes(take(body)?)),
        5..=7 => {
            let Value::Text(text) = Value::decode(body)? else { return None };
            match kind {
                5 => Change::View(name, text),
                6 => {
                    let column = u32::from_le_bytes(take(body)?);
                    let [unique] = take(body)?;
                    Change::Index(name, text, column, unique != 0)
                }
                _ => Change::Unindex(name, text),
            }
        }
        _ => return None,
    })
}

pub fn crc32(data: &[u8]) -> u32 {
    !data.iter().fold(!0u32, |crc, byte| (0..8).fold(crc ^ u32::from(*byte), |crc, _| (crc >> 1) ^ (0xedb8_8320 & (crc & 1).wrapping_neg())))
}
