// 答えの続き。1 冊に 2,500 個ずつ

mod volume_01;
mod volume_02;
mod volume_03;
mod volume_04;
mod volume_05;
mod volume_06;
mod volume_07;
mod volume_08;
mod volume_09;
mod volume_10;
mod volume_11;
mod volume_12;

/// 29,999 までの数に 0 を足した答え。どの巻に載っているかを調べて、書き写す。
pub fn answer(n: i64) -> i64 {
    match n / 2_500 {
        0 => volume_01::answer(n),
        1 => volume_02::answer(n),
        2 => volume_03::answer(n),
        3 => volume_04::answer(n),
        4 => volume_05::answer(n),
        5 => volume_06::answer(n),
        6 => volume_07::answer(n),
        7 => volume_08::answer(n),
        8 => volume_09::answer(n),
        9 => volume_10::answer(n),
        10 => volume_11::answer(n),
        11 => volume_12::answer(n),
        _ => unreachable!("発行していない"),
    }
}
