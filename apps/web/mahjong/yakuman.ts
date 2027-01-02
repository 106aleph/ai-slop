// 役満の演出の、長さと音。役ごとに違う。動きは legends.ts にあって、3D の卓の中で動く。
import type { Win } from './score.ts';
import type { Sound } from './sound.ts';
import { kindOf, parse, type Meld, type MeldType } from './tiles.ts';

export interface Cue { at: number; play(sound: Sound): void }
/** hit は、名前が出る時刻。still は、動きを減らす設定で見せる時刻 */
export interface Legend { life: number; hit: number; still: number; cues: readonly Cue[] }

const TURN = Math.PI * 2;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const dice = (n: number) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

/** 四暗刻の刻子が裏返る時刻、四槓子の塔が落ちる時刻、清老頭の門をたたく時刻、数え役満の牌が跳ぶ時刻。動きと音を合わせる */
export const TURNS = [1.3, 2.3, 3.3, 5];
export const DROPS = [0.7, 1.7, 2.7, 4.2];
export const KNOCKS = [0.9, 1.9, 2.9];
/** 何段めに、いつ着くか。上ほど、間が空く */
export const HOPS = range(13).map((i) => 0.5 + i * 0.3 + (i === 12 ? 0.7 : 0));

// ---- 役と演出の組 ----

/** 名前が出るときの、低い一撃 */
const land = (sound: Sound, notes: readonly number[], power = 1.1) => { sound.impact(power); sound.drop(power * 0.9); sound.crash(1); sound.stab(notes, 1.8, 0.14); sound.kyuin('発表', 1.1, sound.now + 0.06, Math.max(0, notes.at(-1)! % 5), 4); };
const cue = (at: number, play: Cue['play']): Cue => ({ at, play });

/** 名前が出たあと、消えるまで鳴らし続ける。gap 秒ごとに、n 番めを鳴らす */
const tail = (hit: number, gap: number, count: number, play: (sound: Sound, n: number) => void): Cue[] => range(count).map((n) => cue(hit + 0.5 + n * gap, (sound) => play(sound, n)));

/** 役満の名前から、その役だけの演出 */
export const LEGENDS: Readonly<Record<string, Legend>> = {
  国士無双: { life: 9.2, hit: 6, still: 8.4, cues: [
    cue(0.3, (s) => s.wind(3.6, 0.5)),
    ...range(13).map((i) => cue(0.78 + i * 0.27, (s) => { s.clack(1.2, Math.sin((i / 13) * TURN) * 0.8); s.taiko(0.45 + i * 0.04, -i % 2 * 3); s.fx('十三枚', 0.34, s.now, { way: i, pan: Math.sin((i / 13) * TURN) * 0.6 }); })),
    cue(4.55, (s) => { s.clack(1.8); s.gong(0.7); }),
    // 斬る前に、一度だけ、静かになる
    cue(5.5, (s) => s.slash(1.2)),
    cue(6, (s) => { land(s, [-24, -12, -5, 0, 3, 7]); s.fx('一閃', 0.56); for (const i of range(4)) s.taiko(1, 0, s.now + i * 0.13); }),
    ...tail(6, 0.16, 15, (s, n) => { s.taiko(n % 4 ? 0.5 : 1.1, n % 4 ? 3 : 0); if (n % 8 === 0) s.stab([-12, -5, 0, 3 + n / 4], 0.9, 0.11); }),
  ] },
  四暗刻: { life: 9.2, hit: 6, still: 8.4, cues: [
    ...[0.4, 1, 1.8, 2.8, 3.8, 4.4].map((at) => cue(at, (s) => s.heart(1))),
    ...TURNS.map((at, i) => cue(at, (s) => { s.clack(1.3); s.voices([-21 + i, -14 + i, -9 + i * 2], 1.5, 0.12); s.bell(6 + i * 3, 1.4, 0.12); if (i === 3) s.impact(0.8); s.fx('裏返り', 0.44, s.now, { way: i }); })),
    cue(6, (s) => { land(s, [-21, -9, -2, 3, 6]); s.fx('月夜', 0.54); s.voices([-9, -2, 3, 10], 2.8, 0.18); }),
    ...tail(6, 0.3, 8, (s, n) => { s.heart(0.8); s.bell([18, 15, 10, 6][n % 4]!, 1.1, 0.14, s.now, n % 2 ? 0.6 : -0.6); if (n % 4 === 0) s.voices([-21, -9, -2, 3 + n / 4], 1.6, 0.17); }),
  ] },
  大三元: { life: 9.6, hit: 6.3, still: 8.8, cues: [
    ...range(3).map((i) => cue(0.3 + i * 1.3, (s) => { s.roar(1, [0, 4, -3][i]!); s.stab([-12 + [0, 4, 7][i]!, [0, 4, 7][i]!], 0.9, 0.12); s.fx('昇り竜', 0.34, s.now, { way: i, pan: [-0.5, 0.5, 0][i] }); })),
    cue(4, (s) => s.riser(1.3, 0.9)),
    ...range(3).map((i) => cue(5.35 + i * 0.16, (s) => { s.impact(0.7 + i * 0.15); s.clack(1.8, i - 1); s.bell([12, 16, 19][i]!, 1.2, 0.18); })),
    cue(6.3, (s) => { land(s, [-12, 0, 4, 7, 12, 16]); s.fx('三元', 0.58); }),
    ...tail(6.3, 0.22, 11, (s, n) => { s.kick(0.9); if (n % 2) s.clap(0.8); s.stab([0, 4, 7].map((one) => one + [0, 0, 5, 7, 12, 12][n % 6]!), 0.3, 0.13); if (n % 4 === 0) s.roar(0.6, n); }),
  ] },
  大四喜: { life: 9.4, hit: 6.3, still: 8.6, cues: [
    cue(0.1, (s) => s.wind(6, 1)),
    ...range(4).map((i) => cue(0.6 + i * 0.95, (s) => { s.wind(0.9, 1.3, [0.9, 0, -0.9, 0][i]!); s.taiko(1, -i); s.stab([-24 + i * 2, -12 + i * 2, -5 + i * 2], 0.5, 0.13); s.fx('四方の風', 0.44, s.now, { way: i, pan: [0.7, 0, -0.7, 0][i] }); })),
    cue(4.3, (s) => s.riser(1.3, 1.1)),
    // 目に入ると、風が止まる
    cue(5.7, (s) => { s.voices([0, 7, 12, 16], 2.6, 0.13); s.fx('嵐の目', 0.4); }),
    cue(6.3, (s) => { land(s, [-12, -5, 0, 7, 14]); s.fx('四喜', 0.56); }),
    ...tail(6.3, 0.2, 11, (s, n) => { s.bell([7, 12, 14, 19][n % 4]! + (n > 5 ? 5 : 0), 0.9, 0.16, s.now, [0.8, 0, -0.8, 0][n % 4]); s.taiko(0.7, -(n % 4)); if (n % 5 === 0) s.voices([-5, 0, 7, 14], 1.5, 0.14); }),
  ] },
  小四喜: { life: 8.6, hit: 5.9, still: 7.8, cues: [
    ...range(4).map((i) => cue([0.4, 1.3, 2.2, 3.6][i]!, (s) => { s.pluck([3, 7, 10, 22][i]!, 0.5); s.pluck([10, 14, 15, 27][i]!, 0.4, s.now + 0.12); s.clap(0.5); s.fx('風車', 0.38, s.now, { way: i, pan: [-0.5, 0.5, 0, 0.2][i] }); })),
    ...range(8).map((i) => cue(2.6 + i * 0.25, (s) => s.pluck([10, 12, 15, 12, 19, 15, 22, 24][i]!, 0.22))),
    cue(4.5, (s) => s.wind(2.4, 0.9)),
    ...range(10).map((i) => cue(4.7 + i * 0.09, (s) => s.pluck(3 + [0, 2, 4, 7, 9][i % 5]! + 12 * Math.floor(i / 5), 0.3))),
    cue(5.9, (s) => { s.crash(0.9); s.kick(1); s.stab([-9, 3, 7, 10, 15, 19], 1.6, 0.13); s.pearl(0.9, s.now + 0.1, 3); s.fx('花吹雪', 0.54); }),
    ...tail(5.9, 0.14, 14, (s, n) => { s.pluck([15, 19, 22, 27, 22, 19][n % 6]!, 0.34, s.now, Math.sin(n) * 0.7); if (n % 2 === 0) s.kick(0.7); else s.clap(0.5); }),
  ] },
  字一色: { life: 9, hit: 6.6, still: 8.2, cues: [
    ...range(18).map((i) => cue(0.2 + i * 0.15, (s) => { s.pluck([-9, -8, -4, -2, 3, 4][(i * 5) % 6]! + (i % 3) * 12, 0.28, s.now, Math.sin(i * 2) * 0.8); if (i % 4 === 0) s.taiko(0.5, -4); })),
    ...range(7).map((i) => cue(3.45 + i * 0.14, (s) => s.clack(1.5, i * 0.25 - 0.75))),
    cue(4.5, (s) => { s.gong(1); s.wind(1.2, 0.4); }),
    // 1 画ずつ書く
    ...range(3).map((i) => cue(5.5 + i * 0.38, (s) => { s.slash(0.45, s.now, 0.4); s.taiko(0.9 + i * 0.15, -i * 2); s.fx('筆', 0.46, s.now, { way: i }); })),
    cue(6.6, (s) => { land(s, [-24, -12, -8, -5, 4, 16]); s.fx('金の書', 0.56); }),
    ...tail(6.6, 0.3, 6, (s, n) => { s.pluck([16, 15, 11, 8, 4, 16][n]!, 0.4); s.pluck([4, 3, -1, -4, -8, -8][n]!, 0.35); s.taiko(0.9, -4); }),
  ] },
  清老頭: { life: 9.4, hit: 6.1, still: 8.6, cues: [
    ...KNOCKS.map((at, i) => cue(at, (s) => { s.taiko(1.3, -6); s.impact(0.45 + i * 0.12); s.fx('門をたたく', 0.48, s.now, { way: i }); })),
    cue(3.9, (s) => { s.creak(1.9); s.riser(2, 0.7); s.fx('開門', 0.32); }),
    cue(5, (s) => s.voices([-12, -5, 0, 4, 7], 3.4, 0.17)),
    cue(6.1, (s) => { land(s, [-12, 0, 4, 7, 12]); s.gong(1); s.fx('一と九', 0.56); }),
    ...tail(6.1, 0.36, 8, (s, n) => { s.stab([[0, 4, 7], [5, 9, 12], [7, 11, 14], [12, 16, 19]][n % 4]!, 0.5, 0.13); s.taiko(0.9, 0); if (n % 4 === 0) s.voices([0, 4, 7, 12], 1.8, 0.17); }),
  ] },
  緑一色: { life: 9.2, hit: 5.9, still: 8.4, cues: [
    cue(0.2, (s) => s.wind(4, 0.35)),
    cue(0.4, (s) => s.fx('草原', 0.34)),
    ...range(16).map((i) => cue(0.4 + i * 0.21, (s) => { s.knock(0.6 + dice(i) * 0.5, i % 7, s.now, Math.sin(i * 1.9) * 0.9); if (i % 3 === 0) s.pluck([-4, 0, 3, 7, 10, 12][i / 3 % 6]!, 0.3); })),
    cue(3.7, (s) => { s.voices([-7, 0, 5, 9], 2.4, 0.13); s.pearl(0.5, s.now + 0.5); }),
    cue(5.9, (s) => { land(s, [-19, -7, 0, 5, 9, 12], 0.95); s.fx('緑の風', 0.52); for (const i of range(6)) s.pluck([5, 9, 12, 17, 21, 24][i]!, 0.3, s.now + 0.15 + i * 0.08); }),
    ...tail(5.9, 0.15, 18, (s, n) => { s.knock(0.9, [0, 7, 4, 9][n % 4]!, s.now, n % 2 ? 0.6 : -0.6); if (n % 2 === 0) s.pluck([17, 21, 24, 29, 24, 21][n / 2 % 6]!, 0.32); if (n % 4 === 0) s.taiko(0.8); }),
  ] },
  九蓮宝燈: { life: 10.4, hit: 6.9, still: 9.6, cues: [
    cue(0.1, (s) => s.voices([-21, -14], 3, 0.1)),
    ...range(9).map((i) => cue(0.75 + i * 0.44, (s) => { s.bell([3, 5, 7, 10, 12, 15, 17, 19, 22][i]!, 1.8, 0.2, s.now, i / 4 - 1); s.pluck([3, 5, 7, 10, 12, 15, 17, 19, 22][i]! - 12, 0.3); s.fx('灯り', 0.36, s.now, { way: i, pan: i / 5 - 0.8 }); })),
    cue(4.9, (s) => { s.pearl(0.7); s.voices([-9, -2, 3, 7, 10], 3.6, 0.17); }),
    cue(6.9, (s) => { land(s, [-9, 3, 7, 10, 15], 0.9); s.gong(0.8); s.pearl(1, s.now + 0.3, 3); s.fx('蓮', 0.54); }),
    ...tail(6.9, 0.18, 15, (s, n) => { s.bell([15, 19, 22, 27, 31, 27, 22, 19][n % 8]!, 1, 0.15, s.now, Math.sin(n * 1.3) * 0.8); if (n % 4 === 0) s.voices([-9, 3, 7, 10], 1.5, 0.16); if (n % 2 === 0) s.pluck([3, 7, 10][n / 2 % 3]!, 0.3); }),
  ] },
  四槓子: { life: 8.9, hit: 5.9, still: 8.1, cues: [
    cue(0.1, (s) => s.rumble(5, 0.6)),
    ...DROPS.flatMap((at, i) => [cue(at, (s) => s.fx('塔', 0.46, s.now, { way: i, pan: [-0.5, 0.5, -0.3, 0.3][i] })), ...range(4).map((n) => cue(at + 0.2 + n * 0.09, (s) => { s.clack(1.7); s.taiko(0.6 + n * 0.15, -5 - i); })), cue(at + 0.5, (s) => s.impact(0.7 + i * 0.15))]),
    cue(4.9, (s) => { s.rumble(3.6, 1.2); s.boom(); s.boom(s.now + 0.25, -0.6); s.boom(s.now + 0.5, 0.6); s.fx('噴火', 0.6); }),
    cue(5.9, (s) => land(s, [-24, -12, -6, 0, 6], 1.3)),
    ...tail(5.9, 0.24, 10, (s, n) => { s.taiko(1.1, -7 + (n % 2) * 2); s.stab([-24, -12, -6 + (n % 4)], 0.3, 0.13); if (n % 3 === 0) s.boom(s.now, n % 2 ? 0.6 : -0.6); }),
  ] },
  天和: { life: 9.8, hit: 6.3, still: 9, cues: [
    cue(0.2, (s) => s.rumble(1.4, 0.5)),
    cue(1, (s) => { s.voices([-12, 0, 7], 2.6, 0.15); s.wind(2, 0.35); s.fx('雲間', 0.38); }),
    ...range(14).map((i) => cue(2.3 + i * 0.16, (s) => s.bell([24, 21, 19, 16, 14, 12, 9, 7, 9, 12, 14, 16, 19, 24][i]!, 1.3, 0.13, s.now, i / 6.5 - 1))),
    cue(3.4, (s) => s.voices([-7, 0, 5, 9, 12], 2.4, 0.18)),
    cue(5.6, (s) => s.voices([-12, 0, 4, 7, 12, 16], 3.6, 0.22)),
    cue(6.3, (s) => { land(s, [-12, 0, 4, 7, 12, 16], 0.9); s.gong(0.6); s.pearl(1, s.now + 0.2, 4); s.fx('天の光', 0.56); }),
    ...tail(6.3, 0.2, 14, (s, n) => { s.bell([24, 28, 31, 36, 31, 28][n % 6]!, 1.2, 0.12, s.now, Math.sin(n) * 0.9); if (n % 5 === 0) s.voices([0, 4, 7, 12, 16 + n / 5], 1.8, 0.21); }),
  ] },
  地和: { life: 9.8, hit: 5.9, still: 9, cues: [
    cue(0.3, (s) => { s.rumble(3.8, 0.7); s.voices([-33, -21], 4, 0.16); s.fx('地球', 0.28); }),
    cue(1.8, (s) => s.voices([-21, -14, -9], 2.8, 0.14)),
    cue(3, (s) => s.voices([-9, -2, 3, 6], 2.6, 0.15)),
    ...range(14).map((i) => cue(3.2 + i * 0.1, (s) => s.bell(10 + (i % 7) * 2, 0.9, 0.09, s.now, Math.sin(i) * 0.9))),
    cue(5.9, (s) => { land(s, [-21, -9, -2, 3, 7, 15], 1.2); s.voices([-9, 3, 7, 10], 3, 0.18); s.fx('星めぐり', 0.56); }),
    ...tail(5.9, 0.4, 8, (s, n) => { s.taiko(0.9, -8); s.voices([[-9, -2, 3], [-5, 2, 7], [-2, 5, 10], [3, 10, 15]][n % 4]!, 0.9, 0.2); s.bell([15, 19, 22, 27][n % 4]!, 1.1, 0.14); }),
  ] },
  数え役満: { life: 8.9, hit: 5.9, still: 8.1, cues: [
    ...HOPS.map((at, i) => cue(at + 0.24, (s) => { const up = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 24][i]!; s.coin(s.now, i / 6 - 1, 0.16); s.bell(up, 0.5, 0.2); s.stab([up - 12, up - 24], 0.24, 0.12); s.kick(0.9); s.fx('階段', 0.36, s.now, { way: i, pan: i / 10 - 0.6 }); if ([4, 5, 7, 10].includes(i)) { s.crash(0.5); s.clap(1); } })),
    cue(4.2, (s) => s.riser(0.84, 1)),
    cue(5.9, (s) => { land(s, [-12, 0, 4, 7, 12, 16]); s.fx('金の山', 0.58); for (const i of range(4)) s.boom(s.now + 0.3 + i * 0.4, i / 1.5 - 1); }),
    ...tail(5.9, 0.13, 18, (s, n) => { s.coin(s.now, Math.sin(n) * 0.8, 0.16); if (n % 2 === 0) s.kick(0.9); if (n % 4 === 2) s.clap(1); if (n % 4 === 0) s.stab([0, 4, 7, 12].map((one) => one + n / 4), 0.4, 0.12); }),
  ] },
};

// ---- 見本 ----

const melds = (type: MeldType, ...texts: string[]): Meld[] => texts.map((text) => ({ type, tiles: parse(text) }));
const SAMPLES: Record<string, { hand: string; tile: string; more?: Partial<Win> }> = {
  国士無双: { hand: '119m19p19s1234567z', tile: '1m' },
  四暗刻: { hand: '111m444p777s22299p', tile: '9p' },
  大三元: { hand: '234m99p555666777z', tile: '7z' },
  大四喜: { hand: '55m111222333444z', tile: '5m' },
  小四喜: { hand: '678p11122233344z', tile: '8p' },
  字一色: { hand: '11223344556677z', tile: '7z' },
  清老頭: { hand: '11m999p111999s', tile: '9s', more: { melds: melds('pon', '999m') } },
  緑一色: { hand: '22334466888s666z', tile: '6z' },
  九蓮宝燈: { hand: '11123455678999m', tile: '5m' },
  四槓子: { hand: '44s', tile: '4s', more: { melds: [...melds('ankan', '2222m'), ...melds('minkan', '0555p', '8888p', '7777s')] } },
  天和: { hand: '123m456p789s11222z', tile: '2z', more: { first: true, seat: 0, tsumo: true } },
  地和: { hand: '234m567p345s22888m', tile: '8m', more: { first: true, seat: 1, tsumo: true } },
  数え役満: { hand: '22334455667788m', tile: '8m', more: { riichi: 1, ippatsu: true, tsumo: true } },
};
/** その役満であがった手の見本。役満の名前でなければ null */
export function sampleOf(yaku: string): Win | null {
  if (!Object.hasOwn(SAMPLES, yaku)) return null;
  const { hand, tile, more } = SAMPLES[yaku]!;
  const tiles = parse(hand);
  const kind = kindOf(parse(tile)[0]!);
  return { hand: tiles, melds: [], tile: tiles.filter((one) => kindOf(one) === kind).at(-1)!, tsumo: false, round: 0, seat: 0, ...more };
}
/** ダブロンの見本。自分と対面が、同じ五筒であがる。その名前でなければ null */
export function togetherOf(name: string): Win[] | null {
  if (name !== 'ダブロン') return null;
  const tiles = parse('5p 34p678m234s567s99s 46p123m456m789s11s');
  const tile = tiles[0]!;
  return [0, 2].map((seat, i) => ({ hand: [...tiles.slice(1 + i * 13, 14 + i * 13), tile], melds: [], tile, tsumo: false, round: 0, seat, riichi: 1 }));
}
