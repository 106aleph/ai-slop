use crate::Broken;

/// 下のビットから詰めていく。
#[derive(Default)]
pub struct Writer {
    pub out: Vec<u8>,
    hold: u64,
    count: u32,
}

impl Writer {
    pub fn put(&mut self, value: u32, bits: u32) {
        self.hold |= u64::from(value) << self.count;
        self.count += bits;
        while self.count >= 8 {
            self.out.push(self.hold as u8);
            self.hold >>= 8;
            self.count -= 8;
        }
    }
    /// 次のバイトの頭まで、0 で埋める。
    pub fn align(&mut self) {
        if self.count > 0 {
            self.put(0, 8 - self.count);
        }
    }
}

pub struct Reader<'a> {
    data: &'a [u8],
    at: usize,
    hold: u64,
    count: u32,
}

impl<'a> Reader<'a> {
    pub fn new(data: &'a [u8]) -> Self {
        Reader { data, at: 0, hold: 0, count: 0 }
    }
    fn fill(&mut self) {
        while self.count <= 56 && self.at < self.data.len() {
            self.hold |= u64::from(self.data[self.at]) << self.count;
            self.at += 1;
            self.count += 8;
        }
    }
    /// 先を見るだけ。終わりの先は 0 に見える。
    pub fn peek(&mut self, bits: u32) -> u32 {
        if self.count < bits {
            self.fill();
        }
        (self.hold & ((1 << bits) - 1)) as u32
    }
    pub fn skip(&mut self, bits: u32) -> Result<(), Broken> {
        if self.count < bits {
            return Err(Broken("途中で終わっています"));
        }
        self.hold >>= bits;
        self.count -= bits;
        Ok(())
    }
    pub fn take(&mut self, bits: u32) -> Result<u32, Broken> {
        let value = self.peek(bits);
        self.skip(bits)?;
        Ok(value)
    }
    pub fn align(&mut self) {
        let extra = self.count % 8;
        self.hold >>= extra;
        self.count -= extra;
    }
    /// 今読んでいるところが、もとのデータの何バイト目か。
    pub fn position(&self) -> usize {
        self.at - self.count as usize / 8
    }
}
