//! 1 つのファイルに、変更を後ろへ書き足していく。
//! 1 回の確定が 1 かたまりで、長さと CRC-32 が付く。途中で電源が落ちても、半端なかたまりは捨てられるだけで、前の分は残る。
use crate::ast::Column;
use crate::value::{take, Type, Value};
use crate::{fail, Result};
use std::collections::BTreeMap;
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
}

#[derive(Debug, Clone, Default)]
pub struct Table {
    pub columns: Vec<Column>,
    pub rows: BTreeMap<u64, Row>,
    pub next: u64,
    /// 主キー → 行の番号
    pub keys: BTreeMap<Key, u64>,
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
        Change::Put(name, id, row) => {
            let Some(table) = tables.get_mut(name) else { return };
            let old = table.rows.insert(*id, row.clone());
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
            if let (Some(row), Some(key)) = (table.rows.remove(id), table.primary()) {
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
        _ => return None,
    })
}

pub fn crc32(data: &[u8]) -> u32 {
    !data.iter().fold(!0u32, |crc, byte| (0..8).fold(crc ^ u32::from(*byte), |crc, _| (crc >> 1) ^ (0xedb8_8320 & (crc & 1).wrapping_neg())))
}
