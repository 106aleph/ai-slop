//! ZIP（APPNOTE 6.3）。1 つずつ縮めて並べ、最後に目次を置く。目次だけを信じて読む。
use crate::deflate::deflate;
use crate::gzip::crc32;
use crate::inflate::inflate;
use crate::Broken;

/// 入れるもの 1 つ。フォルダは、名前が / で終わり、中身がない。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Item {
    pub name: String,
    pub data: Vec<u8>,
    /// 1970 年からの秒数
    pub time: i64,
    /// 実行できるか、など（Unix の下 9 ビット）
    pub mode: u32,
}

/// 目次の 1 行。中身は、まだ戻していない。
#[derive(Debug, Clone)]
pub struct Entry<'a> {
    pub name: String,
    pub size: usize,
    pub time: i64,
    pub mode: u32,
    pub link: bool,
    method: u16,
    sum: u32,
    pub packed: &'a [u8],
}

const SHORT: Broken = Broken("途中で終わっています");
const UTF8: u16 = 1 << 11;

/// 1970 年 1 月 1 日からの日数と、年月日を行き来する。
fn date(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let day = z.rem_euclid(146_097);
    let year = (day - day / 1460 + day / 36_524 - day / 146_096) / 365;
    let rest = day - (365 * year + year / 4 - year / 100);
    let month = (5 * rest + 2) / 153;
    let m = if month < 10 { month + 3 } else { month - 9 };
    (year + era * 400 + i64::from(m <= 2), m, rest - (153 * month + 2) / 5 + 1)
}
fn days(year: i64, month: i64, day: i64) -> i64 {
    let y = year - i64::from(month <= 2);
    let era = y.div_euclid(400);
    let of_year = (153 * (if month > 2 { month - 3 } else { month + 9 }) + 2) / 5 + day - 1;
    let y = y.rem_euclid(400);
    era * 146_097 + y * 365 + y / 4 - y / 100 + of_year - 719_468
}

/// ZIP の日時は 2 秒きざみで、1980 年から 2107 年まで。皇紀 2640 年より前のものは、2640 年にする。
fn stamp(time: i64) -> u32 {
    let time = time.clamp(315_532_800, 4_354_819_199);
    let ((year, month, day), second) = (date(time.div_euclid(86_400)), time.rem_euclid(86_400));
    ((year - 1980) << 25 | month << 21 | day << 16 | (second / 3600) << 11 | (second / 60 % 60) << 5 | ((second % 60) / 2)) as u32
}
fn unstamp(stamp: u32) -> i64 {
    let part = |from: u32, bits: u32| i64::from(stamp >> from & ((1 << bits) - 1));
    days(1980 + part(25, 7), part(21, 4).clamp(1, 12), part(16, 5).max(1)) * 86_400 + part(11, 5) * 3600 + part(5, 6) * 60 + part(0, 5) * 2
}

pub fn pack(items: &[Item], level: u8) -> Result<Vec<u8>, Broken> {
    let large = Broken("大きすぎます（4 GiB か 65,535 個まで）");
    let fits = |n: usize| u32::try_from(n).ok().filter(|n| *n != u32::MAX).ok_or(large);
    let (mut out, mut index) = (Vec::new(), Vec::new());
    for item in items {
        let small = deflate(&item.data, level);
        // 縮まなければ、そのまま入れる
        let (method, body): (u16, &[u8]) = if small.len() < item.data.len() { (8, &small) } else { (0, &item.data) };
        let name = u16::try_from(item.name.len()).map_err(|_| Broken("名前が長すぎます"))?;
        let at = fits(out.len())?;
        // ここから目次と同じ並び
        let mut head = Vec::new();
        for n in [20, UTF8, method] {
            head.extend(u16::to_le_bytes(n));
        }
        for n in [stamp(item.time), crc32(&item.data), fits(body.len())?, fits(item.data.len())?] {
            head.extend(n.to_le_bytes());
        }
        head.extend(name.to_le_bytes());
        // 日時は 2 秒きざみで、どこの時刻かも書けない。本当の秒数を、おまけの欄に書く
        let mut extra = Vec::new();
        if let Ok(time) = i32::try_from(item.time) {
            extra.extend([b'U', b'T', 5, 0, 1]);
            extra.extend(time.to_le_bytes());
        }
        head.extend((extra.len() as u16).to_le_bytes());

        out.extend(b"PK\x03\x04");
        out.extend(&head);
        out.extend(item.name.as_bytes());
        out.extend(&extra);
        out.extend(body);

        let folder = item.name.ends_with('/');
        let mode = (if folder { 0o040_000 } else { 0o100_000 } | item.mode & 0o777) << 16 | u32::from(folder) << 4;
        index.extend(b"PK\x01\x02");
        index.extend([20, 3]); // 3 は Unix
        index.extend(&head);
        index.extend([0; 6]); // 注釈の長さ、何枚目のディスクか、文字かどうか
        index.extend(mode.to_le_bytes());
        index.extend(at.to_le_bytes());
        index.extend(item.name.as_bytes());
        index.extend(&extra);
    }
    let count = u16::try_from(items.len()).ok().filter(|n| *n != u16::MAX).ok_or(large)?;
    let (size, at) = (fits(index.len())?, fits(out.len())?);
    out.extend(index);
    out.extend(b"PK\x05\x06\0\0\0\0");
    out.extend(count.to_le_bytes());
    out.extend(count.to_le_bytes());
    out.extend(size.to_le_bytes());
    out.extend(at.to_le_bytes());
    out.extend([0, 0]);
    Ok(out)
}

fn two(data: &[u8], at: usize) -> Result<u16, Broken> {
    Ok(u16::from_le_bytes(data.get(at..).and_then(|d| d.first_chunk()).copied().ok_or(SHORT)?))
}
fn four(data: &[u8], at: usize) -> Result<u32, Broken> {
    Ok(u32::from_le_bytes(data.get(at..).and_then(|d| d.first_chunk()).copied().ok_or(SHORT)?))
}

/// 昔の ZIP には、どの文字の表で書いたか分からない名前がある。読めないところは %82 のように書く。
fn readable(raw: &[u8]) -> String {
    raw.utf8_chunks().map(|part| part.valid().to_string() + &part.invalid().iter().map(|b| format!("%{b:02X}")).collect::<String>()).collect()
}

/// 目次を読む。外に書き出そうとする名前が 1 つでもあれば、全部断る。
pub fn read(data: &[u8]) -> Result<Vec<Entry<'_>>, Broken> {
    // 目次の場所は、いちばん後ろに書いてある。その後ろに、64 KiB までの注釈が付くことがある
    let end = (0..=data.len().saturating_sub(22)).rev().take(1 << 16).find(|at| data[*at..].starts_with(b"PK\x05\x06") && two(data, at + 20).is_ok_and(|n| at + 22 + usize::from(n) == data.len()));
    let end = end.ok_or(Broken("ZIP の目次がありません"))?;
    let (count, start) = (two(data, end + 10)?, four(data, end + 16)? as usize);
    if count == u16::MAX || start == u32::MAX as usize {
        return Err(Broken("4 GiB を超える形の ZIP は読めません"));
    }
    let mut entries = Vec::new();
    let mut at = start;
    for _ in 0..count {
        let head = data.get(at..end).ok_or(SHORT)?;
        if !head.starts_with(b"PK\x01\x02") {
            return Err(Broken("目次が壊れています"));
        }
        let (flags, method) = (two(head, 8)?, two(head, 10)?);
        let (sum, packed, size) = (four(head, 16)?, four(head, 20)? as usize, four(head, 24)? as usize);
        let [name, extra, note] = [two(head, 28)?, two(head, 30)?, two(head, 32)?].map(usize::from);
        let (made, outer, body) = (head[5], four(head, 38)?, four(head, 42)? as usize);
        if flags & 1 != 0 {
            return Err(Broken("合言葉のかかった ZIP は読めません"));
        }
        if method != 0 && method != 8 {
            return Err(Broken("知らない縮め方をしています"));
        }
        let text = readable(head.get(46..46 + name).ok_or(SHORT)?);
        if text.is_empty() || text.starts_with('/') || text.contains(['\\', '\0', ':']) || text.trim_end_matches('/').split('/').any(|part| matches!(part, "" | "." | "..")) {
            return Err(Broken("外に書き出そうとする名前が入っています"));
        }
        let mut time = unstamp(four(head, 12)?);
        let mut more = head.get(46 + name..46 + name + extra).ok_or(SHORT)?;
        while more.len() >= 4 {
            let (kind, length) = (two(more, 0)?, usize::from(two(more, 2)?));
            let Some(inner) = more.get(4..4 + length) else { break };
            if kind == 0x5455 && length >= 5 && inner[0] & 1 == 1 {
                time = i64::from(four(inner, 1)? as i32);
            }
            more = &more[4 + length..];
        }
        // 中身の手前にも、同じような見出しがある。長さだけを使う
        let local = data.get(body..start).filter(|d| d.starts_with(b"PK\x03\x04")).ok_or(Broken("目次と中身の場所が合いません"))?;
        let from = 30 + usize::from(two(local, 26)?) + usize::from(two(local, 28)?);
        let packed = local.get(from..from.saturating_add(packed)).ok_or(SHORT)?;
        let unix = if made == 3 { outer >> 16 } else { 0 };
        let mode = if unix & 0o777 == 0 { 0o644 } else { unix & 0o777 };
        entries.push(Entry { name: text, size, time, mode, link: unix & 0o170_000 == 0o120_000, method, sum, packed });
        at += 46 + name + extra + note;
    }
    Ok(entries)
}

impl Entry<'_> {
    pub fn is_folder(&self) -> bool {
        self.name.ends_with('/')
    }

    /// limit は、あとどのくらい膨らんでよいか。
    pub fn open(&self, limit: usize) -> Result<Vec<u8>, Broken> {
        if self.size > limit {
            return Err(Broken("大きくなりすぎるので、やめました"));
        }
        let data = if self.method == 0 { self.packed.to_vec() } else { inflate(self.packed, self.size)?.0 };
        if data.len() != self.size {
            return Err(Broken("大きさが合いません"));
        }
        if crc32(&data) != self.sum {
            return Err(Broken("中身が変わっています（CRC が合いません）"));
        }
        Ok(data)
    }
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn calendar() {
        assert_eq!(date(0), (1970, 1, 1));
        assert_eq!(date(days(2000, 2, 29)), (2000, 2, 29));
        for day in -800_000..800_000 {
            let (y, m, d) = date(day);
            assert!(days(y, m, d) == day && (1..=12).contains(&m) && (1..=31).contains(&d));
        }
        // 2027-01-01 00:00:00 UTC
        assert_eq!(unstamp(stamp(1_798_761_600)), 1_798_761_600);
        assert_eq!(unstamp(stamp(0)), 315_532_800);
    }
}
