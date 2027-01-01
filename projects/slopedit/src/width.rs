//! 端末で何桁ぶん使うか。日本語は 2 桁。

/// 2 桁の文字の範囲（小さい順）
const WIDE: &[(u32, u32)] = &[
    (0x1100, 0x115F),
    (0x231A, 0x231B),
    (0x23E9, 0x23EC),
    (0x25FD, 0x25FE),
    (0x2614, 0x2615),
    (0x2648, 0x2653),
    (0x26A1, 0x26A1),
    (0x26BD, 0x26BE),
    (0x26C4, 0x26C5),
    (0x26D4, 0x26D4),
    (0x26EA, 0x26EA),
    (0x26F2, 0x26F5),
    (0x2705, 0x2705),
    (0x2728, 0x2728),
    (0x274C, 0x274C),
    (0x2753, 0x2757),
    (0x2795, 0x2797),
    (0x27B0, 0x27B0),
    (0x2B1B, 0x2B1C),
    (0x2B50, 0x2B55),
    (0x2E80, 0x303E),
    (0x3041, 0x33FF),
    (0x3400, 0x4DBF),
    (0x4E00, 0xA4CF),
    (0xA960, 0xA97F),
    (0xAC00, 0xD7A3),
    (0xF900, 0xFAFF),
    (0xFE30, 0xFE6F),
    (0xFF01, 0xFF60),
    (0xFFE0, 0xFFE6),
    (0x1F18E, 0x1F19A),
    (0x1F200, 0x1F320),
    (0x1F32D, 0x1F64F),
    (0x1F680, 0x1F6FF),
    (0x1F900, 0x1FAFF),
    (0x20000, 0x3FFFD),
];

/// 前の文字に重なる文字（0 桁）
const ZERO: &[(u32, u32)] = &[(0x0300, 0x036F), (0x200B, 0x200F), (0x20D0, 0x20FF), (0x3099, 0x309A), (0xFE00, 0xFE0F), (0x1F3FB, 0x1F3FF), (0xE0100, 0xE01EF)];

fn within(table: &[(u32, u32)], code: u32) -> bool {
    let after = table.partition_point(|&(_, last)| last < code);
    table.get(after).is_some_and(|&(first, _)| first <= code)
}

pub const TAB: usize = 4;

/// `column` 桁目に置いたときの幅
pub fn of(c: char, column: usize) -> usize {
    match c {
        '\t' => TAB - column % TAB,
        c if c.is_control() => 2, // ^A のように見せる
        c if within(ZERO, c as u32) => 0,
        c if within(WIDE, c as u32) => 2,
        _ => 1,
    }
}

/// 文字の列の幅
pub fn text(text: &str) -> usize {
    text.chars().fold(0, |column, c| column + of(c, column))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 幅() {
        assert_eq!(text("abc"), 3);
        assert_eq!(text("日本語、"), 8);
        assert_eq!(text("か\u{3099}"), 2);
        assert_eq!(text("a\tb"), 5);
        assert_eq!(text("ｱ🎉"), 3);
        for table in [WIDE, ZERO] {
            assert!(table.windows(2).all(|w| w[0].1 < w[1].0) && table.iter().all(|r| r.0 <= r.1));
        }
    }
}
