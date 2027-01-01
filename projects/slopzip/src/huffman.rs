use crate::bits::Reader;
use crate::Broken;

/// 回数から、よく出るものほど短い符号の長さを決める。limit ビットを超えないことも守る（package-merge）。
pub fn lengths(counts: &[u32], limit: usize) -> Vec<u8> {
    let mut lengths = vec![0u8; counts.len()];
    let mut leaves: Vec<(u64, Vec<u16>)> = counts.iter().enumerate().filter(|(_, n)| **n > 0).map(|(i, n)| (u64::from(*n), vec![i as u16])).collect();
    if leaves.len() < 2 {
        // 1 種類だけでも、1 ビットは使う
        leaves.iter().for_each(|(_, symbols)| lengths[symbols[0] as usize] = 1);
        return lengths;
    }
    leaves.sort();
    let wanted = 2 * leaves.len() - 2;
    let mut row = leaves.clone();
    for _ in 1..limit {
        let pairs = row.chunks_exact(2).map(|pair| (pair[0].0 + pair[1].0, [&pair[0].1[..], &pair[1].1[..]].concat()));
        let mut next: Vec<_> = leaves.iter().cloned().chain(pairs).collect();
        next.sort_by_key(|(weight, _)| *weight);
        row = next;
    }
    for (_, symbols) in row.iter().take(wanted) {
        symbols.iter().for_each(|symbol| lengths[*symbol as usize] += 1);
    }
    lengths
}

/// 長さから符号を作る。短いものから順に、同じ長さなら番号の順に割り当てる決まり。書くときのために、ビットを逆さにしておく。
pub fn codes(lengths: &[u8]) -> Vec<u32> {
    let mut next = first_codes(lengths);
    lengths.iter().map(|length| {
        if *length == 0 {
            return 0;
        }
        let code = next[*length as usize];
        next[*length as usize] += 1;
        code.reverse_bits() >> (32 - u32::from(*length))
    }).collect()
}

fn first_codes(lengths: &[u8]) -> [u32; 17] {
    let mut counts = [0u32; 17];
    lengths.iter().filter(|l| **l > 0).for_each(|l| counts[*l as usize] += 1);
    let mut next = [0u32; 17];
    for length in 1..16 {
        next[length + 1] = (next[length] + counts[length]) << 1;
    }
    next
}

/// 先の 15 ビットを見て、一度に 1 文字わかる表。
pub struct Decoder {
    table: Vec<(u16, u8)>,
    bits: u32,
}

impl Decoder {
    pub fn new(lengths: &[u8]) -> Result<Decoder, Broken> {
        let bits = u32::from(lengths.iter().copied().max().unwrap_or(0)).max(1);
        let used: u32 = lengths.iter().filter(|l| **l > 0).map(|l| 1 << (bits - u32::from(*l))).sum();
        if used > 1 << bits {
            return Err(Broken("符号の表が重なっています"));
        }
        // 1 種類しかないときだけは、半端でもよい決まり
        if used < 1 << bits && lengths.iter().filter(|l| **l > 0).count() > 1 {
            return Err(Broken("符号の表に穴があります"));
        }
        let mut table = vec![(0, 0); 1 << bits];
        for (symbol, (code, length)) in codes(lengths).into_iter().zip(lengths).enumerate() {
            if *length > 0 {
                (code as usize..table.len()).step_by(1 << length).for_each(|at| table[at] = (symbol as u16, *length));
            }
        }
        Ok(Decoder { table, bits })
    }

    pub fn read(&self, reader: &mut Reader) -> Result<usize, Broken> {
        let (symbol, length) = self.table[reader.peek(self.bits) as usize];
        if length == 0 {
            return Err(Broken("知らない符号があります"));
        }
        reader.skip(u32::from(length))?;
        Ok(symbol as usize)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_longer_than_the_limit_and_leaves_no_hole() {
        // フィボナッチ数の回数は、ふつうに作るといちばん長くなる
        let mut counts = vec![1u32, 1];
        while counts.len() < 40 {
            counts.push(counts[counts.len() - 1] + counts[counts.len() - 2]);
        }
        for limit in [6, 7, 15] {
            let lengths = lengths(&counts, limit);
            assert!(lengths.iter().all(|l| *l > 0 && usize::from(*l) <= limit));
            assert_eq!(lengths.iter().map(|l| 1u32 << (15 - l)).sum::<u32>(), 1 << 15);
            assert!(Decoder::new(&lengths).is_ok());
        }
        assert_eq!(super::lengths(&[0, 5, 0], 15), [0, 1, 0]);
        assert_eq!(super::lengths(&[10, 1, 1, 2], 15), [1, 3, 3, 2]);
    }

    #[test]
    fn refuses_bad_tables() {
        assert!(Decoder::new(&[1, 1, 1]).is_err());
        assert!(Decoder::new(&[2, 2, 2]).is_err());
    }
}
