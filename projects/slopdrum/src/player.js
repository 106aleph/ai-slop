// 楽譜どおりに叩くところ。音そのものは、Faust から作った WebAssembly が出す
export const TRACKS = [['kick', '大太鼓'], ['snare', '小太鼓'], ['hat', 'ハット'], ['open', '開いたハット'], ['clap', '手拍子'], ['tom', 'タム'], ['bell', 'ベル'], ['bass', 'ベース']];
export const STEPS = 16;
const LOUD = { X: 1, x: 0.7, o: 0.35 };
const NOTES = { ド: 0, レ: 2, ミ: 4, ファ: 5, ソ: 7, ラ: 9, シ: 11 };
/** 「ラ1」「ド#2」を、音の高さ（MIDI の番号）にする */
export const pitch = (name) => { const found = /^(ファ|[ドレミソラシ])(#?)([0-4])$/.exec(name); return found && NOTES[found[1]] + (found[2] ? 1 : 0) + (Number(found[3]) + 1) * 12; };
const empty = () => Object.fromEntries(TRACKS.map(([key]) => [key, Array(STEPS).fill('.')]));

/** 楽譜を読む。まちがいは、行の番号で教える */
export function read(text) {
  const song = { tempo: 120, swing: 0, loose: 0, knobs: {}, bars: [] };
  const wrong = (line, why) => Object.assign(new Error(`${line} 行目: ${why}`), { line });
  const HEAD = { 速さ: ['tempo', 40, 240], はね: ['swing', 0, 0.6], いいかげん: ['loose', 0, 1] };
  for (const [i, raw] of text.normalize('NFKC').split('\n').entries()) {
    const [name, ...rest] = raw.replace(/\/\/.*/, '').trim().split(/\s+/), line = i + 1;
    if (!name) continue;
    if (name === '小節') { song.bars.push(empty()); continue; }
    if (Object.hasOwn(HEAD, name)) { const [key, least, most] = HEAD[name], value = Number(rest[0]); if (!(value >= least && value <= most)) throw wrong(line, `${name}は、${least} から ${most} までです`); song[key] = value; continue; }
    if (name === 'つまみ') { const value = Number(rest[1]); if (!/^[a-z_]+$/.test(rest[0] ?? '') || !Number.isFinite(value)) throw wrong(line, '「つまみ room 0.3」のように書いてください'); song.knobs[rest[0]] = value; continue; }
    const key = TRACKS.find(([, title]) => title === name)?.[0];
    if (!key) throw wrong(line, `「${name}」は、ありません`);
    if (!song.bars.length) song.bars.push(empty());
    const steps = key === 'bass' ? rest : [...rest.join('')];
    if (steps.length !== STEPS) throw wrong(line, `${STEPS} 個いるのに、${steps.length} 個あります`);
    const bad = steps.find((one) => one !== '.' && (key === 'bass' ? pitch(one) === null : !Object.hasOwn(LOUD, one)));
    if (bad) throw wrong(line, `「${bad}」は、読めません`);
    song.bars.at(-1)[key] = steps;
  }
  if (!song.bars.length) song.bars.push(empty());
  return song;
}
export const write = ({ tempo, swing, loose, knobs, bars }) => [`速さ ${tempo}`, `はね ${swing}`, `いいかげん ${loose}`, ...Object.entries(knobs).map(([name, value]) => `つまみ ${name} ${value}`),
  ...bars.flatMap((bar) => ['', '小節', ...TRACKS.filter(([key]) => bar[key].some((one) => one !== '.')).map(([key, title]) => `${title} ${key === 'bass' ? bar[key].join(' ') : bar[key].join('').replace(/(....)(?=.)/g, '$1 ')}`)])].join('\n') + '\n';

export class Player {
  constructor(bytes, layout, rate) {
    this.rate = rate; this.spots = layout.spots;
    const { exports } = new WebAssembly.Instance(new WebAssembly.Module(bytes), { env: { _sinf: Math.sin, _cosf: Math.cos, _expf: Math.exp } });
    this.faust = exports;
    // 楽器の覚え書きのうしろに、できた音を置く
    const at = Math.ceil(layout.size / 16) * 16, need = at + 16 + 2 * 4 * Player.BLOCK;
    if (exports.memory.buffer.byteLength < need) exports.memory.grow(Math.ceil((need - exports.memory.buffer.byteLength) / 65536));
    this.out = at;
    new Int32Array(exports.memory.buffer, at, 2).set([at + 16, at + 16 + 4 * Player.BLOCK]);
    this.sides = [0, 1].map((side) => new Float32Array(exports.memory.buffer, at + 16 + side * 4 * Player.BLOCK, Player.BLOCK));
    exports.init(0, rate);
    this.events = []; this.now = 0; this.playing = false; this.seed = 2687;
  }
  knob(name, value) { if (Object.hasOwn(this.spots, name)) this.faust.setParamValue(0, this.spots[name], value); }
  /** 次の小節から、ではなく、次の 1 つから新しい楽譜になる */
  use(song) { this.song = song; for (const [name, value] of Object.entries(song.knobs)) this.knob(name, value); }
  start(at = 0) { this.step = at; this.next = this.now; this.playing = true; }
  stop() { this.playing = false; this.events = []; for (const [key] of TRACKS) this.knob(key, 0); }
  dice() { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0; return this.seed / 2 ** 32; }
  hit(key, loud, at = this.now, note) {
    this.events.push({ at, key, value: loud, note }, { at: at + 40, key, value: 0 });
    this.events.sort((a, b) => a.at - b.at);
  }
  plan() {
    const { song } = this, long = this.rate * 15 / song.tempo, bar = song.bars[Math.floor(this.step / STEPS) % song.bars.length], i = this.step % STEPS;
    for (const [key] of TRACKS) {
      const mark = bar[key][i];
      if (mark === '.') continue;
      const late = (i % 2 ? song.swing * long : 0) + this.dice() * song.loose * 0.03 * this.rate;
      const note = key === 'bass' ? 440 * 2 ** ((pitch(mark) - 69) / 12) : undefined;
      this.hit(key, Math.max(0.05, (LOUD[mark] ?? 0.8) * (1 - this.dice() * song.loose * 0.5)), Math.round(this.next + late), note);
    }
    this.step++; this.next += long;
  }
  /** 音を作って、左と右に書く。1 つずつ、決まった時刻ちょうどに叩く */
  render(left, right) {
    for (let done = 0; done < left.length;) {
      while (this.playing && this.next < this.now + left.length - done) this.plan();
      while (this.events.length && this.events[0].at <= this.now) { const { key, value, note } = this.events.shift(); if (note) this.knob('bass_note', note); this.knob(key, value); }
      const until = this.events.length ? Math.ceil(this.events[0].at - this.now) : Infinity;
      const size = Math.max(1, Math.min(Player.BLOCK, left.length - done, until));
      this.faust.compute(0, size, 0, this.out);
      left.set(this.sides[0].subarray(0, size), done); right.set(this.sides[1].subarray(0, size), done);
      done += size; this.now += size;
    }
  }
}
Player.BLOCK = 128;

/** 何周かして、余韻が消えるまで */
export function record(bytes, layout, song, rounds = 2, rate = 44100) {
  const player = new Player(bytes, layout, rate);
  player.use(song); player.start();
  const play = Math.round(rate * 15 / song.tempo * STEPS * song.bars.length * rounds), all = play + rate * 1.5;
  const sides = [new Float32Array(all), new Float32Array(all)];
  player.render(...sides.map((side) => side.subarray(0, play)));
  player.playing = false; player.events = player.events.filter(({ value }) => !value);
  player.render(...sides.map((side) => side.subarray(play)));
  return sides;
}
export function wav([left, right], rate = 44100) {
  const view = new DataView(new ArrayBuffer(44 + left.length * 4)), word = (at, text) => [...text].forEach((one, i) => view.setUint8(at + i, one.charCodeAt(0)));
  word(0, 'RIFF'); view.setUint32(4, 36 + left.length * 4, true); word(8, 'WAVEfmt ');
  for (const [at, value, wide] of [[16, 16, 4], [20, 1, 2], [22, 2, 2], [24, rate, 4], [28, rate * 4, 4], [32, 4, 2], [34, 16, 2]]) view[wide === 4 ? 'setUint32' : 'setUint16'](at, value, true);
  word(36, 'data'); view.setUint32(40, left.length * 4, true);
  for (let i = 0; i < left.length; i++) for (const [side, one] of [left[i], right[i]].entries()) view.setInt16(44 + i * 4 + side * 2, Math.round(Math.max(-1, Math.min(1, one)) * 32767), true);
  return new Uint8Array(view.buffer);
}

/** おまかせ。決まりは「1 拍目は大太鼓、2 拍目と 4 拍目は小太鼓。あとは、たぶん」 */
export function guess(dice = Math.random) {
  const maybe = (part) => dice() < part, any = (list) => list[Math.floor(dice() * list.length)];
  const scale = any([['ラ1', 'ド2', 'レ2', 'ミ2', 'ソ1'], ['ミ1', 'ソ1', 'ラ1', 'シ1', 'レ2'], ['ド2', 'レ#2', 'ファ1', 'ソ1', 'ラ#1']]);
  const four = maybe(0.5), busy = 0.25 + dice() * 0.6;
  const first = empty();
  for (let i = 0; i < STEPS; i++) {
    if (i === 0 || (four ? i % 4 === 0 : i % 2 === 0 && maybe(0.3))) first.kick[i] = i % 4 ? 'x' : 'X';
    if (i === 4 || i === 12) first[four && maybe(0.5) ? 'clap' : 'snare'][i] = 'X'; else if (i % 2 && maybe(busy * 0.2)) first.snare[i] = 'o';
    if (four && i % 4 === 2) first.open[i] = 'x'; else if (i % 2 === 0 || maybe(busy * 0.6)) first.hat[i] = i % 4 ? any(['x', 'o']) : 'x';
    if (maybe(i % 4 === 0 ? 0.55 : busy * 0.45)) first.bass[i] = i ? any(scale) : scale[0];
    if (maybe(0.04)) first.bell[i] = 'x';
  }
  const last = structuredClone(first);
  for (let i = 12; i < STEPS; i++) if (maybe(0.7)) { last.tom[i] = 'x'; last.hat[i] = '.'; }
  return { tempo: Math.round(88 + dice() * 52), swing: any([0, 0, 0.15, 0.3]), loose: any([0, 0.1, 0.2]), knobs: { kick_long: 0.3 + dice() * 0.5, bass_cut: Math.round(150 + dice() * 700), room: 0.1 + dice() * 0.3 }, bars: [first, structuredClone(first), structuredClone(first), last] };
}
