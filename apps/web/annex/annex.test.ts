import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { DOORS } from './doors.ts';
import type { Engine } from './live/c.mjs';

const root = new URL('../../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
// Emscripten の出力は、ブラウザーの中かどうかを window で見分ける
Object.assign(globalThis, { window: globalThis });
const engine: Engine = await (await import('./live/c.mjs')).default();

test('projects/ のフォルダが、全部、別館の部屋になっている', () => {
  const folders = readdirSync(new URL('projects/', root), { withFileTypes: true }).filter((one) => one.isDirectory()).map(({ name }) => name);
  assert.deepEqual(DOORS.map(({ name }) => name).sort(), folders.sort());
});

test('ここで動かない部屋には、本当に動かしたときの記録がある', () => {
  for (const { name, live } of DOORS) {
    const file = new URL(`live/records/${name}.txt`, import.meta.url);
    assert.equal(existsSync(file), !live, name);
    if (live) continue;
    const text = readFileSync(file, 'utf8');
    assert.ok(text.split('\n').length > 6, name);
    assert.doesNotMatch(text, /Traceback|TypeError|command not found|No such file|\/tmp\//, name);
  }
});

test('ゲーム機: 組み立てて、動いて、間違いは行の番号で教える', () => {
  const start = (source: string) => engine.ccall('slop8_start', 'number', ['string', 'number'], [source, 1]);
  assert.ok(start(read('projects/slop8/games/yoke.asm')) > 100);
  for (let i = 0; i < 30; i++) assert.ok(engine._slop8_frame(0, 12) > 0);
  const at = engine._slop8_screen();
  assert.ok(engine.HEAPU8.slice(at, at + 64 * 32).some(Boolean), '何か映る');
  assert.equal(start('cls\nほげ\n'), 0);
  assert.equal(engine._why_line(0), 2);
});

test('シンセサイザー: 楽譜が音になる', () => {
  const frames = engine.ccall('synth_make', 'number', ['string'], [read('projects/slopsynth/songs/slop.mml')]);
  assert.ok(frames > 44100 * 20 && engine._synth_notes() > 100);
  const at = engine._synth_samples() / 4;
  const loud = engine.HEAPF32.slice(at, at + 44100).reduce((most, one) => Math.max(most, Math.abs(one)), 0);
  assert.ok(loud > 0.1 && loud <= 1, String(loud));
  assert.equal(engine.ccall('synth_make', 'number', ['string'], ['A: c d ほ']), 0);
  assert.notEqual(engine.UTF8ToString(engine._why_text(1)), '');
});

test('部屋の名前が、壁の色の上で読める', async () => {
  const { dark, ROOMS } = await import('../shared/rooms.ts');
  const light = (color: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (const { name, wall } of [...ROOMS, ...DOORS]) { const [high, low] = [light(wall), light(dark(wall) ? '#fffdf6' : '#1b2230')].sort((a, b) => b - a) as [number, number]; assert.ok((high + 0.05) / (low + 0.05) >= 4.5, `${name} ${wall}`); }
});

test('壁打ち: 玉を追いかければ、続けられる。何もしなければ、終わって 0 が出る', () => {
  const play = (follow: boolean) => {
    assert.ok(engine.ccall('slop8_start', 'number', ['string', 'number'], [read('projects/slop8/games/kabe.asm'), 5]));
    const at = engine._slop8_screen();
    let keys = 0;
    for (let frame = 0; frame < 3000; frame++) {
      assert.ok(engine._slop8_frame(keys, 60) > 0);
      const lit = Array.from({ length: 64 * 32 }, (_, i) => engine.HEAPU8[at + i] ? i : -1).filter((i) => i >= 0);
      const board = lit.filter((i) => i >= 30 * 64 && i < 31 * 64).map((i) => i % 64);
      // 終わると、板がなくなって、数が出る
      if (!board.length) return frame;
      const ball = lit.find((i) => i < 30 * 64);
      if (ball === undefined || !follow) continue;
      const middle = board.reduce((sum, x) => sum + x, 0) / board.length;
      keys = ball % 64 < middle - 1 ? 1 << 4 : ball % 64 > middle + 1 ? 1 << 6 : 0;
    }
    return 3000;
  };
  assert.ok(play(false) < 300);
  assert.equal(play(true), 3000);
});
