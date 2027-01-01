// 曲で使う楽器の一覧。band.mjs が、この順に 1 音ずつ鳴らして、docs/band/band.mp3 に並べる。
// 高さは MIDI の番号（ラの 440 Hz が 69）。あいだの高さは、いちばん近い音を少しだけ速く、または遅く回して作る。

/** program は General MIDI の番号。drum なら太鼓の組の番号。long は 1 音の長さ（秒） */
export interface Part { readonly program: number; readonly drum?: boolean; readonly long: number; readonly keys: readonly number[] }
export const BAND = {
  piano: { program: 0, long: 2.6, keys: [48, 52, 56, 60, 64, 68, 72, 76, 80, 84] },
  bass: { program: 33, long: 1.5, keys: [33, 37, 41, 45, 49, 53, 57] },
  upright: { program: 32, long: 2, keys: [34, 38, 42, 46] },
  sax: { program: 65, long: 1.5, keys: [66, 69, 72, 75, 78, 81] },
  trumpet: { program: 56, long: 1.4, keys: [66, 70, 74, 78, 82] },
  brass: { program: 61, long: 0.9, keys: [52, 57, 62, 67, 72, 77] },
  guitar: { program: 28, long: 0.5, keys: [52, 57, 62, 67, 72] },
  strings: { program: 48, long: 3, keys: [45, 52, 59, 66, 73] },
  tremolo: { program: 44, long: 3, keys: [45, 52, 59, 66] },
  koto: { program: 107, long: 1.6, keys: [69, 73, 76, 80] },
  shamisen: { program: 106, long: 0.9, keys: [45, 50, 55, 60] },
  shakuhachi: { program: 77, long: 2.6, keys: [69, 74, 79] },
  taiko: { program: 116, long: 1.6, keys: [43, 52] },
  // 36 大太鼓、37 ふち、38 小太鼓、42 閉じたシンバル、46 開いたシンバル、49 大きいシンバル、51 ライド、41・45・48 タム、76 拍子木
  kit: { program: 0, drum: true, long: 0.9, keys: [36, 37, 38, 41, 42, 45, 46, 48, 51, 76] },
  crash: { program: 0, drum: true, long: 2.4, keys: [49] },
  // ブラシでたたく、静かな太鼓
  brush: { program: 40, drum: true, long: 0.8, keys: [36, 38, 39, 40, 42, 51] },
} as const satisfies Record<string, Part>;
export type Name = keyof typeof BAND;

/** 音と音のあいだのすき間と、先頭に置く合図の時刻。mp3 は、ブラウザーによって頭が少しずれるので、合図で合わせる */
export const GAP = 0.12;
export const MARK = 0.3;
/** 1 音ずつの、置き場所 */
export const slots = () => {
  const out: { name: Name; key: number; at: number; long: number }[] = [];
  let at = MARK + 0.5;
  for (const [name, { keys, long }] of Object.entries(BAND) as [Name, Part][]) for (const key of keys) { out.push({ name, key, at, long }); at += long + GAP; }
  return out;
};
