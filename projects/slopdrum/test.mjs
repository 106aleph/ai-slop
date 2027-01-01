// できた音を数で調べて、楽譜どおりに鳴っているか確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { guess, pitch, Player, read, record, STEPS, TRACKS, wav, write } from './src/player.js';

const near = (name) => readFileSync(new URL(name, import.meta.url));
const wasm = near('_build/drum.wasm'), layout = JSON.parse(near('_build/drum.json')), RATE = 44100;
const loud = (sound, from, size) => Math.sqrt(sound.subarray(from, from + size).reduce((sum, one) => sum + one * one, 0) / size);
/** その高さの音が、どれだけ入っているか（ゲーツェル法） */
const tone = (sound, hz) => { const w = 2 * Math.cos(2 * Math.PI * hz / RATE); let a = 0, b = 0; for (const one of sound) [a, b] = [one + w * a - b, a]; return Math.sqrt(a * a + b * b - w * a * b) / sound.length; };
const only = (key, steps, more = '') => read(`速さ 120\nつまみ room 0\n${more}\n小節\n${TRACKS.find(([one]) => one === key)[1]} ${steps}`);

test('どの見本も、鳴って、割れず、最後は静かになる', () => {
  for (const name of readdirSync(new URL('songs/', import.meta.url))) {
    const [left, right] = record(wasm, layout, read(near(`songs/${name}`).toString()));
    for (const side of [left, right]) {
      assert.ok(side.every((one) => Math.abs(one) < 1), name);
      assert.ok(loud(side, 0, side.length) > 0.03, name);
      assert.ok(loud(side, side.length - 2000, 2000) < 0.003, name);
      assert.ok(Math.abs(side.reduce((sum, one) => sum + one, 0) / side.length) < 0.01, '片方に寄っていない');
    }
  }
});

test('叩いた時刻ちょうどに鳴りはじめる。はねると、偶数番目だけ遅れる', () => {
  for (const [swing, late] of [[0, 0], [0.5, 0.5]]) {
    const [sound] = record(wasm, layout, only('hat', '.x..............', `はね ${swing}`), 1);
    const want = Math.round(RATE * 0.125 * (1 + late)), first = sound.findIndex((one) => Math.abs(one) > 1e-4);
    assert.ok(Math.abs(first - want) < 30, `${first} と ${want}`);
  }
});

test('楽器は、どれも音が違い、強く叩くと大きい', () => {
  for (const [key] of TRACKS) {
    const [strong, weak] = key === 'bass' ? [1, 1] : ['X', 'o'].map((mark) => loud(record(wasm, layout, only(key, `${mark}...............`), 1)[0], 0, 8000));
    if (key !== 'bass') assert.ok(strong > weak * 1.3, key);
  }
  const [kick, hat] = ['kick', 'hat'].map((key) => record(wasm, layout, only(key, 'X...............'), 1)[0].subarray(0, 8000));
  assert.ok(tone(kick, 55) > tone(kick, 5000) * 20 && loud(hat, 0, 2000) > 0.01 && tone(hat, 55) < tone(kick, 55) / 50, [tone(kick, 55), tone(kick, 5000), loud(hat, 0, 2000), tone(hat, 55)].join());
});

test('ベースは、楽譜の高さで鳴る', () => {
  for (const name of ['ラ1', 'ド2', 'ファ#1']) {
    const [sound] = record(wasm, layout, only('bass', `${name} ${Array(15).fill('.').join(' ')}`), 1), hz = 440 * 2 ** ((pitch(name) - 69) / 12), piece = sound.subarray(1000, 16000);
    assert.ok(tone(piece, hz) > 2 * tone(piece, hz * 1.12) && tone(piece, hz) > 2 * tone(piece, hz * 0.89), name);
  }
});

test('閉じたハットが、開いたハットを止める', () => {
  const song = (closed) => read(`速さ 120\nつまみ room 0\n小節\n開いたハット X...............\nハット ${closed ? '..o.............' : '................'}`);
  const [cut, free] = [true, false].map((closed) => loud(record(wasm, layout, song(closed), 1)[0], 14500, 2000));
  assert.ok(cut < free * 0.3, `${cut} と ${free}`);
});

test('小さく分けて作っても、まとめて作っても、同じ音になる', () => {
  const make = (size) => { const player = new Player(wasm, layout, 48000), out = [new Float32Array(24000), new Float32Array(24000)]; player.use(read(near('songs/break.txt').toString())); player.start(); for (let i = 0; i < 24000; i += size) player.render(...out.map((side) => side.subarray(i, i + size))); return out[0]; };
  const [a, b] = [128, 6000].map(make);
  assert.ok(a.every((one, i) => Math.abs(one - b[i]) < 1e-3));
});

test('楽譜は、書いて読むと元に戻る。まちがいは、行の番号で教える', () => {
  let seed = 1;
  const dice = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 50; i++) { const song = guess(dice); assert.deepEqual(read(write(song)), song); assert.ok(song.bars.every(({ kick }) => kick[0] === 'X' && kick.length === STEPS)); }
  for (const [text, line] of [['速さ 1000', 1], ['小節\n大太鼓 x', 2], ['\n\nラッパ x', 3], ['ベース ド9 . . . . . . . . . . . . . . .', 1], ['constructor 1', 1], ['つまみ room', 1]]) assert.throws(() => read(text), (error) => error.line === line, text);
});

test('WAV の長さが、中身と合っている', () => {
  const bytes = wav([new Float32Array(100).fill(2), new Float32Array(100)]), view = new DataView(bytes.buffer);
  assert.equal(bytes.length, 444); assert.equal(view.getUint32(40, true), 400); assert.equal(view.getInt16(44, true), 32767);
});
