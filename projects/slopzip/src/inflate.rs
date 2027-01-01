use crate::bits::Reader;
use crate::huffman::Decoder;
use crate::{Broken, DISTANCES, LENGTHS, ORDER};

/// 元に戻して、(中身, 読んだバイト数) を返す。limit を超えて膨らんだら、そこで止める。
pub fn inflate(data: &[u8], limit: usize) -> Result<(Vec<u8>, usize), Broken> {
    let mut reader = Reader::new(data);
    let mut out = Vec::new();
    loop {
        let last = reader.take(1)? == 1;
        match reader.take(2)? {
            0 => stored(data, &mut reader, &mut out, limit)?,
            1 => {
                let letters: Vec<u8> = (0..288).map(|i| match i { 0..144 => 8, 144..256 => 9, 256..280 => 7, _ => 8 }).collect();
                packed(&mut reader, &mut out, limit, &Decoder::new(&letters)?, &Decoder::new(&[5; 32])?)?;
            }
            2 => {
                let (letters, distances) = tables(&mut reader)?;
                packed(&mut reader, &mut out, limit, &letters, &distances)?;
            }
            _ => return Err(Broken("知らない縮め方です")),
        }
        if last {
            reader.align();
            return Ok((out, reader.position()));
        }
    }
}

const FAT: Broken = Broken("膨らみすぎるので、やめました");

fn stored(data: &[u8], reader: &mut Reader, out: &mut Vec<u8>, limit: usize) -> Result<(), Broken> {
    reader.align();
    let (length, check) = (reader.take(16)?, reader.take(16)?);
    if length != !check & 0xffff {
        return Err(Broken("長さが合いません"));
    }
    let from = reader.position();
    let part = data.get(from..from + length as usize).ok_or(Broken("途中で終わっています"))?;
    if out.len() + part.len() > limit {
        return Err(FAT);
    }
    out.extend_from_slice(part);
    (0..length).try_for_each(|_| reader.take(8).map(drop))
}

fn tables(reader: &mut Reader) -> Result<(Decoder, Decoder), Broken> {
    let (letters, distances, runs) = (reader.take(5)? as usize + 257, reader.take(5)? as usize + 1, reader.take(4)? as usize + 4);
    if letters > 286 || distances > 30 {
        return Err(Broken("符号の表が大きすぎます"));
    }
    let mut run_lengths = [0u8; 19];
    for i in &ORDER[..runs] {
        run_lengths[*i] = reader.take(3)? as u8;
    }
    let decoder = Decoder::new(&run_lengths)?;
    let mut lengths: Vec<u8> = Vec::new();
    while lengths.len() < letters + distances {
        let (value, count) = match decoder.read(reader)? {
            16 => (*lengths.last().ok_or(Broken("くり返すものがありません"))?, reader.take(2)? + 3),
            17 => (0, reader.take(3)? + 3),
            18 => (0, reader.take(7)? + 11),
            length => (length as u8, 1),
        };
        lengths.extend(std::iter::repeat_n(value, count as usize));
    }
    if lengths.len() > letters + distances || lengths[256] == 0 {
        return Err(Broken("符号の表が壊れています"));
    }
    Ok((Decoder::new(&lengths[..letters])?, Decoder::new(&lengths[letters..])?))
}

fn packed(reader: &mut Reader, out: &mut Vec<u8>, limit: usize, letters: &Decoder, distances: &Decoder) -> Result<(), Broken> {
    loop {
        let symbol = letters.read(reader)?;
        if symbol == 256 {
            return Ok(());
        }
        if symbol < 256 {
            out.push(symbol as u8);
        } else {
            let (low, bits) = *LENGTHS.get(symbol - 257).ok_or(Broken("知らない長さです"))?;
            let length = usize::from(low) + reader.take(u32::from(bits))? as usize;
            let (low, bits) = *DISTANCES.get(distances.read(reader)?).ok_or(Broken("知らない距離です"))?;
            let distance = usize::from(low) + reader.take(u32::from(bits))? as usize;
            let from = out.len().checked_sub(distance).ok_or(Broken("始まりより前を指しています"))?;
            // 自分がこれから書くところまで写すことがある（同じ文字の連続）ので、1 つずつ
            (from..from + length).for_each(|i| out.push(out[i]));
        }
        if out.len() > limit {
            return Err(FAT);
        }
    }
}
