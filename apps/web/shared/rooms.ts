// 本館の部屋と、その中の絵。入口のページと、README の看板が使う。階を足すときは、ここに足す。
// 絵は 160 × 90。ink は線の色、paper は明るい色で、壁の色は部屋ごとに違う。
export interface Room { floor: number; page: string; name: string; about: string; wall: string; art: string; /** 探すときに当たる言葉 */ words: string }

export const ink = '#1b2230';
export const paper = '#fffdf6';
export const box = (x: number, y: number, w: number, h: number, fill = paper, r = 3) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
export const dot = (x: number, y: number, r: number, fill = paper) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
export const line = (d: string, width = 5, color = ink) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
export const shape = (d: string, fill = paper) => `<path d="${d}" fill="${fill}"/>`;
const tile = (x: number, y: number, mark: string) => `<g transform="translate(${x} ${y})">${box(0, 5, 30, 42, '#e59a1b', 5)}${box(0, 0, 30, 41, paper, 5)}${mark}</g>`;

export const ROOMS: Room[] = [
  { floor: 18, page: 'failures.html', name: 'CI 落下記録', about: '落ちた理由を、全部から探せる', wall: '#2b3350', words: '調べる 探す 見る 直す データベース',
    art: box(26, 12, 20, 74, '#56708a', 1) + [20, 34, 48, 62].map((y) => box(31, y, 4, 7, '#ffd23f', 0) + box(38, y, 4, 7, '#ffd23f', 0)).join('') + line('M52 18c30 2 42 18 44 40', 4, '#ffe9a8') + line('M88 50l9 10l8-11', 4, '#ffe9a8') + `<g transform="rotate(24 118 64)">${box(104, 50, 28, 28, '#d9363e', 4)}${line('M111 57l14 14M125 57l-14 14', 5, paper)}</g>` + line('M60 86h84', 4, '#56708a') },
  { floor: 17, page: 'mahjong.html', name: '3D麻雀', about: '強い AI や、遠くの友だちと打つ。見ているだけでもいい', wall: '#17745a', words: '遊ぶ ゲーム 勝つ 眺める 麻雀 三人麻雀 全自動 友だち 対戦',
    art: tile(26, 34, dot(15, 20, 9, '#c9261f') + dot(15, 20, 4)) + tile(62, 34, line('M15 9v24M8 15h14v11H8z', 4, '#c9261f')) + tile(98, 34, line('M15 9v11M8 22v11M22 22v11', 5, '#157a45')) },
  { floor: 16, page: 'marker.html', name: 'スロップ蛍光ペン', about: 'よそのページにも線を引ける', wall: '#f2b705', words: '調べる 書く 直す 拡張機能',
    art: box(28, 14, 76, 70) + line('M38 28h54M38 56h54M38 70h32', 4) + box(36, 36, 58, 11, '#ff6fa3', 2) + `<g transform="rotate(38 118 46)">${box(110, 8, 18, 50, '#ff6fa3')}${shape('M110 58h18l-5 12h-8z', ink)}</g>` },
  { floor: 15, page: 'aquarium.html', name: 'スロップ水族館', about: 'コミットが 1 匹ずつ泳いでいる', wall: '#1a6cb8', words: '眺める 見る 魚 コミット',
    art: shape('M30 50c14-20 40-20 54 0c-14 20-40 20-54 0zM80 50l20-14v28z', '#ff8a3c') + dot(46, 46, 4, ink) + shape('M106 26c8-10 20-10 28 0c-8 10-20 10-28 0zM132 26l10-7v14z') + dot(113, 24, 2.4, ink) + dot(96, 72, 4) + dot(106, 62, 3) + dot(112, 76, 2.4) },
  { floor: 14, page: 'phone.html', name: 'スロップ糸電話', about: '2 台を、糸でじかにつなぐ', wall: '#e8643c', words: '話す 友だち 絵 送る',
    art: shape('M22 30h30l-5 34H27zM108 30h30l-5 34h-20z') + line('M50 48c18 18 42 18 60 0', 3) + line('M22 30h30M108 30h30', 5) },
  { floor: 13, page: 'language.html', name: 'スロップ語', about: '「たぶん」で動く言語', wall: '#7a4fc4', words: '作る 書く プログラム 言語',
    art: box(24, 18, 112, 58, ink, 6) + line('M38 34l12 10l-12 10', 5, '#ffd23f') + line('M60 56h26M94 56h24', 5, paper) },
  { floor: 12, page: 'stamps.html', name: 'スタンプラリー', about: '各階を回ると、印がたまる', wall: '#d9363e', words: '集める 回る 賞状',
    art: box(26, 14, 84, 64) + [0, 1, 2].flatMap((x) => [0, 1].map((y) => x + y * 3 < 4 ? dot(43 + x * 25, 33 + y * 27, 9, '#d9363e') : `<circle cx="${43 + x * 25}" cy="${33 + y * 27}" r="9" fill="none" stroke="#c6c2b8" stroke-width="3" stroke-dasharray="4 4"/>`)).join('') + box(120, 46, 24, 12, ink) + box(127, 20, 10, 26, ink) + box(116, 58, 32, 9, paper) },
  { floor: 11, page: 'culture.html', name: 'スロップ培養', about: '皿をなぞると、模様が育つ', wall: '#2d9d5f', words: '作る 眺める 育てる 模様',
    art: dot(80, 46, 37) + '<path d="M80 20c17-2 27 9 25 25s-11 27-27 26-25-12-24-26 10-23 26-25z" fill="#8fccb3"/><path d="M79 29c11-1 18 6 17 16s-8 18-18 17-16-8-16-17 7-15 17-16z" fill="#f4c98f"/><path d="M78 38c6 0 10 3 9 8s-4 8-9 8-8-4-8-8 3-8 8-8z" fill="#338c85"/>' },
  { floor: 10, page: 'handwriting.html', name: '筆跡鑑定', about: '文を見て、どの AI か当てる', wall: '#b98a4e', words: '遊ぶ ゲーム 勝つ 調べる 当てる',
    art: box(24, 18, 74, 60) + line('M34 36c8-10 10 10 18 0s10 10 18 0M34 58c8-8 12 8 20 0', 4) + `<circle cx="104" cy="44" r="20" fill="#bfe3ff" stroke="${ink}" stroke-width="6"/>` + line('M119 59l17 17', 9) },
  { floor: 9, page: 'vending.html', name: 'スロップ自販機', about: '缶に、スロップが 1 行', wall: '#1aa7b8', words: '買う 飲む 集める 缶',
    art: box(50, 8, 60, 78, '#d9363e', 5) + box(57, 15, 32, 44) + ['#1f7fd1', '#f2b705', '#2d9d5f', '#7a4fc4', '#e8643c', '#1b2230'].map((c, i) => box(61 + (i % 3) * 9, 20 + Math.floor(i / 3) * 20, 6, 13, c, 2)).join('') + box(95, 20, 9, 14) + box(57, 66, 46, 12, ink) },
  { floor: 8, page: 'radio.html', name: 'スロップ放送局', about: 'コミットが曲になって流れる', wall: '#3b4cc0', words: '聞く 音 曲 音楽',
    art: line('M80 30l-20 52M80 30l20 52M68 62h24M73 46h14', 5, paper) + dot(80, 26, 7, '#ffd23f') + line('M60 12a24 24 0 0 0 0 28M100 12a24 24 0 0 1 0 28M46 4a40 40 0 0 0 0 44M114 4a40 40 0 0 1 0 44', 5, '#ffd23f') },
  { floor: 7, page: 'game.html', name: 'スロップ落とし', about: '同じスロップをぶつけて、大きくする', wall: '#ef7fb0', words: '遊ぶ ゲーム 勝つ',
    art: line('M34 12v68h92V12', 6, paper) + dot(56, 58, 19, '#8f9a3a') + dot(50, 53, 6) + dot(63, 53, 6) + dot(52, 54, 2.6, ink) + dot(61, 51, 2.6, ink) + line('M48 66q5 5 9 1t8 0', 3) + dot(94, 60, 17, '#f7d354') + box(85, 51, 18, 18, '#22a652', 4) + line('M89 60l4 4l7-8', 3, paper) + dot(98, 21, 14, '#8a6cf0') + shape('M98 11Q99 20 108 21Q99 22 98 31Q97 22 88 21Q97 20 98 11z') },
  { floor: 6, page: 'city.html', name: 'スロップの街', about: 'ファイルが 1 棟ずつ建物になる', wall: '#8fc7e8', words: '眺める 見る 探す 建物',
    art: box(20, 46, 22, 40, '#f2b705', 1) + box(45, 22, 20, 64, '#d9363e', 1) + box(68, 36, 24, 50, paper, 1) + box(95, 10, 20, 76, '#2d9d5f', 1) + box(118, 52, 24, 34, '#3b4cc0', 1) + [28, 42, 56, 70].map((y) => box(50, y, 4, 6, paper, 0) + box(57, y, 4, 6, paper, 0)).join('') },
  { floor: 5, page: 'check.html', name: 'スロップ診断', about: '文章を貼ると、スロップ度が出る', wall: '#e9eef2', words: '調べる 書く 直す 文章',
    art: `<path d="M34 76a46 46 0 0 1 92 0" fill="none" stroke="#c9d2da" stroke-width="15"/>` + `<path d="M34 76a46 46 0 0 1 23-40" fill="none" stroke="#2d9d5f" stroke-width="15"/>` + `<path d="M103 36a46 46 0 0 1 23 40" fill="none" stroke="#d9363e" stroke-width="15"/>` + line('M80 76l24-27', 6) + dot(80, 76, 8, ink) },
  { floor: 4, page: 'search.html', name: 'スロップ検索', about: '文書を、全部から探せる', wall: '#56708a', words: '調べる 探す',
    art: box(26, 14, 34, 66) + box(64, 22, 34, 58, '#ffd23f') + line('M33 26h20M33 36h20M33 46h14M71 34h20M71 44h20', 4) + `<circle cx="104" cy="48" r="19" fill="#dff1ff" stroke="${ink}" stroke-width="6"/>` + line('M118 62l16 16', 9) },
  { floor: 3, page: 'ci.html', name: 'CI とコードの図', about: '箱を押すと、つながりだけが光る', wall: '#171d2b', words: '見る 調べる 図',
    art: line('M52 46h22M98 24h18M98 24v44h18M74 46h12v-22h12M86 46v22h12', 4, '#8fd3ff') + box(22, 34, 32, 24, '#39c5cf') + box(112, 12, 28, 22, '#ff7eb6') + box(112, 56, 28, 24, '#ffa657') + dot(86, 46, 7, '#56d364') },
  { floor: 2, page: 'admin.html', name: '監視盤', about: 'スイッチは偽物', wall: '#9aa48b', words: '見る 遊ぶ 管理',
    art: box(26, 14, 108, 66, '#4a5346', 5) + [0, 1, 2, 3].map((i) => dot(44 + i * 24, 30, 7, ['#ff4b3e', '#4fdc7c', '#ff4b3e', '#ffd23f'][i]) + box(39 + i * 24, 46, 10, 24, '#2b3128') + box(37 + i * 24, i % 2 ? 46 : 58, 14, 11)).join('') },
  { floor: 1, page: 'reserve.html', name: '動作確認の予約', about: '全日程、空いている', wall: '#f6c9a0', words: '予約 確認 人間',
    art: box(40, 16, 80, 66) + box(40, 16, 80, 16, '#d9363e') + [0, 1, 2, 3].flatMap((x) => [0, 1, 2].map((y) => box(49 + x * 17, 39 + y * 14, 10, 8, '#d8d3c6', 1))).join('') + line('M58 10v12M102 10v12', 5) },
];
/** 壁が明るい部屋では、字を濃くする */
export const dark = (wall: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(wall.slice(i, i + 2), 16) / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.24; };
export const picture = (room: Room) => `<svg viewBox="0 0 160 90" aria-hidden="true">${room.art}</svg>`;
