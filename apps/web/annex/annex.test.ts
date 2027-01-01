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

test('動かない部屋の見本は、本当に動かしたときの記録と合っている', () => {
  const source = readFileSync(new URL('story.ts', import.meta.url), 'utf8').split('export const STORY')[1]!;
  const rooms = [...source.matchAll(/^ {2}'?([\w-]+)'?: \(\) => \[\n([^]*?)^ {2}\],/gm)].map(([, name, body]) => [name!, body!] as const);
  assert.deepEqual(rooms.map(([name]) => name).sort(), DOORS.filter(({ live }) => !live).map(({ name }) => name).sort());
  // 出てきたものとして見せる言葉のうち、数や名前など、記録にそのままあるはずのもの
  const proof: Record<string, string[]> = { slopgit: ['3dcd75d', '0443329', 'たぶん、もう動かない'], slopsql: ['手元では動いた', '仕様です', 'たぶん DNS'], slopzip: ['49105', '15554'], slopreversi: ['38 個差'], slopssg: ['hajimemashite', '3 ページ作りました', 'お知らせ'], slopgpt: ['念のためること', 'レビューは短加です。'], slopproxy: ['9002 番が答えました', '止まっています'], slopirc: ['だれか動作確認した？', 'CI がしました', '!さっき'], slopregex: ['念のため|たぶん', 'もう一度確認しました。'], slopwiki: ['26 文字', '22 文字'], slopqueue: ['あとでやった'], slopdns: ['www.slop', '127.0.0.1', 'いまは皇紀 2687 年です', '40'], slopedit: ['本番では、まだ見ていません。', 'もう一度確認することをおすすめします。', '保存しました'], 'slop-action': ['89 点', '確かめて、言い切れます', '読んだ人が決めます'], 'slop-vscode': ['83 点（2 か所）', '速くなりました。'] };
  for (const [name, body] of rooms) {
    const record = readFileSync(new URL(`live/records/${name}.txt`, import.meta.url), 'utf8');
    for (const text of proof[name]!) { assert.ok(body.includes(text), `${name} の見本に「${text}」がない`); assert.ok(record.includes(text), `${name} の記録に「${text}」がない`); }
  }
});

test('自分のページを持っている部屋は、projects/ の画面と同じものを公開している', () => {
  for (const { name, live } of DOORS) {
    if (!live || !existsSync(new URL(`projects/${name}/page/`, root))) continue;
    const shown = read(`docs/annex/${name}.html`);
    // 部品を読みこむ main.js は、まとめるときに縮む。main.js がない部屋もある。どちらも、見た目だけをくらべる
    const parts = existsSync(new URL(`projects/${name}/page/main.js`, root)) && !/^import /m.test(read(`projects/${name}/page/main.js`)) ? ['main.js', 'style.css'] : ['style.css'];
    for (const part of parts) assert.ok(shown.includes(read(`projects/${name}/page/${part}`).trim()), `${name} の ${part} が古い。bash apps/web/annex/live/page.sh ${name} で直る`);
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

test('ゲーム機: 戻すと、前の画面になる。ヘビは大きい画面を使う', () => {
  assert.ok(engine.ccall('slop8_start', 'number', ['string', 'number'], [read('projects/slop8/games/hebi.asm'), 1]));
  const look = () => { const at = engine._slop8_dots(); return Buffer.from(engine.HEAPU8.slice(at, at + 128 * 64)).toString('base64'); };
  const seen: string[] = [];
  for (let i = 0; i < 40; i++) { engine._slop8_frame(0, 60); seen.push(look()); }
  assert.equal(engine._slop8_big(), 1);
  for (let i = 0; i < 10; i++) assert.equal(engine._slop8_back(), 1);
  assert.equal(look(), seen[19]);
  for (let i = 0; i < 10; i++) engine._slop8_back();
  assert.equal(engine._slop8_back(), 0, 'これより前はない');
});

test('シンセサイザー: てきとうな曲と、曲の絵', () => {
  const song = engine.UTF8ToString(engine._synth_any(7));
  assert.match(song, /^# .*（種 7）/);
  assert.ok(engine.ccall('synth_make', 'number', ['string'], [song]) > 44100 * 10);
  assert.match(engine.UTF8ToString(engine._synth_picture()), /^<svg [^]*<rect [^]*<\/svg>\s*$/);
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
    let keys = 0;
    for (let frame = 0; frame < 3000; frame++) {
      assert.ok(engine._slop8_frame(keys, 60) > 0);
      const at = engine._slop8_screen();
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
