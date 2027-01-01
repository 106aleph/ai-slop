use crate::deflate::deflate;
use crate::inflate::inflate;
use crate::Broken;

const CRC: [u32; 256] = {
    let mut table = [0u32; 256];
    let mut i = 0;
    while i < 256 {
        let mut crc = i as u32;
        let mut bit = 0;
        while bit < 8 {
            crc = (crc >> 1) ^ if crc & 1 == 1 { 0xedb8_8320 } else { 0 };
            bit += 1;
        }
        table[i] = crc;
        i += 1;
    }
    table
};

pub fn crc32(data: &[u8]) -> u32 {
    !data.iter().fold(!0, |crc, byte| CRC[((crc ^ u32::from(*byte)) & 0xff) as usize] ^ (crc >> 8))
}

pub fn compress(data: &[u8], level: u8, name: Option<&str>) -> Vec<u8> {
    // 名前は Latin-1 と決まっているので、ASCII でなければ書かない
    let name = name.filter(|name| name.is_ascii() && !name.contains('\0'));
    let speed = match level { 9 => 2, 1 => 4, _ => 0 };
    let mut out = vec![0x1f, 0x8b, 8, if name.is_some() { 8 } else { 0 }, 0, 0, 0, 0, speed, 255];
    if let Some(name) = name {
        out.extend(name.as_bytes());
        out.push(0);
    }
    out.extend(deflate(data, level));
    out.extend(crc32(data).to_le_bytes());
    out.extend((data.len() as u32).to_le_bytes());
    out
}

/// いくつもつなげた gzip も、続けて戻す。
pub fn decompress(mut data: &[u8], limit: usize) -> Result<Vec<u8>, Broken> {
    let mut out = Vec::new();
    loop {
        let body = header(data)?;
        let (part, used) = inflate(body, limit - out.len())?;
        let end = body[used..].split_first_chunk::<8>().ok_or(Broken("途中で終わっています"))?;
        let (sum, size) = (u32::from_le_bytes(end.0[..4].try_into().unwrap()), u32::from_le_bytes(end.0[4..].try_into().unwrap()));
        if size != part.len() as u32 {
            return Err(Broken("大きさが合いません"));
        }
        if sum != crc32(&part) {
            return Err(Broken("中身が変わっています（CRC が合いません）"));
        }
        out.extend(part);
        data = end.1;
        // 後ろに 0 が詰めてあることがある
        if data.iter().all(|b| *b == 0) {
            return Ok(out);
        }
    }
}

fn header(data: &[u8]) -> Result<&[u8], Broken> {
    let short = Broken("途中で終わっています");
    if !data.starts_with(&[0x1f, 0x8b]) {
        return Err(Broken("gzip のファイルではありません"));
    }
    let (head, mut rest) = data.split_first_chunk::<10>().ok_or(short)?;
    let flags = head[3];
    if head[2] != 8 || flags & 0xe0 != 0 {
        return Err(Broken("知らない形の gzip です"));
    }
    if flags & 4 != 0 {
        let (length, after) = rest.split_first_chunk::<2>().ok_or(short)?;
        rest = after.get(usize::from(u16::from_le_bytes(*length))..).ok_or(short)?;
    }
    for flag in [8, 16] {
        if flags & flag != 0 {
            rest = &rest[rest.iter().position(|b| *b == 0).ok_or(short)? + 1..];
        }
    }
    if flags & 2 != 0 {
        rest = rest.get(2..).ok_or(short)?;
    }
    Ok(rest)
}
