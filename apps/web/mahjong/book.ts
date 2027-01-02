// 役の一覧。始めたばかりの人のためのもの。見本の牌は、点の計算に通して確かめている（mahjong.test.ts）。
import type { Rules } from './rules.ts';

export interface Page {
  name: string;
  /** 鳴かないときの翻と、鳴いたときの翻。0 なら、鳴くと付かない */
  han: readonly [number, number];
  /** 役になるところの牌。離して見せるところで、区切る */
  tiles?: string;
  /** 牌を見ても分からないことだけ */
  note?: string;
}
export const BOOK: readonly { title: string; pages: readonly Page[] }[] = [
  { title: '1 翻', pages: [
    { name: '立直', han: [1, 0], note: '聴牌したら、1,000 点を出して宣言する' },
    { name: '一発', han: [1, 0], note: '立直から 1 巡のうちに、あがる。誰かが鳴いたら消える' },
    { name: '門前清自摸和', han: [1, 0], note: '鳴かずに、自分で引いてあがる' },
    { name: '断幺九', han: [1, 1], tiles: '234m 567m 345p 678s 88s', note: '2 から 8 だけ' },
    { name: '平和', han: [1, 0], tiles: '234m 567m 345p 678s 99s', note: '順子だけ。両面待ちで、雀頭は役牌以外' },
    { name: '役牌', han: [1, 1], tiles: '555z', note: '白、發、中と、場の風、自分の風' },
    { name: '一盃口', han: [1, 0], tiles: '223344m' },
    { name: '海底撈月', han: [1, 1], note: '最後の牌を引いて、あがる' },
    { name: '河底撈魚', han: [1, 1], note: '最後に切られた牌で、ロンする' },
    { name: '嶺上開花', han: [1, 1], note: '槓や北抜きの代わりに引いた牌で、あがる' },
    { name: '槍槓', han: [1, 1], note: 'ポンに足してカンする牌で、ロンする' },
  ] },
  { title: '2 翻', pages: [
    { name: 'ダブル立直', han: [2, 0], note: '最初の番で立直する' },
    { name: '七対子', han: [2, 0], tiles: '11m 44m 77m 33p 88p 55s 22z' },
    { name: '三色同順', han: [2, 1], tiles: '234m 234p 234s' },
    { name: '一気通貫', han: [2, 1], tiles: '123p 456p 789p' },
    { name: '混全帯幺九', han: [2, 1], tiles: '123m 789p 123s 111z 99s', note: 'どの組にも、1 か 9 か字牌が入る' },
    { name: '対々和', han: [2, 2], tiles: '222m 555p 888s 333z 99p' },
    { name: '三暗刻', han: [2, 2], tiles: '222m 555p 888s', note: '自分で引いてそろえる' },
    { name: '三色同刻', han: [2, 2], tiles: '555m 555p 555s' },
    { name: '三槓子', han: [2, 2], tiles: '2222m 4444p 8888s' },
    { name: '小三元', han: [2, 2], tiles: '555z 666z 77z' },
    { name: '混老頭', han: [2, 2], tiles: '111m 999p 111s 333z 99s' },
  ] },
  { title: '3 翻', pages: [
    { name: '二盃口', han: [3, 0], tiles: '223344m 667788p' },
    { name: '純全帯幺九', han: [3, 2], tiles: '123m 789m 123p 789s 99p', note: 'どの組にも、1 か 9 が入る' },
    { name: '混一色', han: [3, 2], tiles: '123p 567p 999p 222z 55z' },
  ] },
  { title: '6 翻', pages: [{ name: '清一色', han: [6, 5], tiles: '123s 345s 678s 999s 55s' }] },
  { title: '役満', pages: [
    { name: '国士無双', han: [13, 0], tiles: '19m 19p 19s 1234567z 1m' },
    { name: '四暗刻', han: [13, 0], tiles: '222m 555p 888s 333z 99p', note: '自分で引いてそろえる' },
    { name: '大三元', han: [13, 13], tiles: '555z 666z 777z' },
    { name: '小四喜', han: [13, 13], tiles: '111z 222z 333z 44z' },
    { name: '大四喜', han: [13, 13], tiles: '111z 222z 333z 444z' },
    { name: '字一色', han: [13, 13], tiles: '111z 222z 555z 666z 77z' },
    { name: '緑一色', han: [13, 13], tiles: '234s 234s 666s 888s 66z' },
    { name: '清老頭', han: [13, 13], tiles: '111m 999m 111p 999s 11s' },
    { name: '九蓮宝燈', han: [13, 0], tiles: '1112345678999m 5m' },
    { name: '四槓子', han: [13, 13], tiles: '1111m 4444p 7777s 2222z' },
    { name: '天和', han: [13, 0], note: '親が、配られた牌であがっている' },
    { name: '地和', han: [13, 0], note: '子が、最初に引いた牌であがる' },
    { name: '数え役満', han: [13, 13], note: '役とドラを合わせて、13 翻から' },
  ] },
];
/** この卓で付く役だけ。喰いタンなしなら、断幺九は鳴くと付かない */
export const bookFor = ({ tanyao, lucky }: Rules) => BOOK.map(({ title, pages }) => ({
  title, pages: pages.filter(({ name }) => lucky || name !== '一発').map((page): Page => page.name === '断幺九' && !tanyao ? { ...page, han: [1, 0] } : page),
}));
