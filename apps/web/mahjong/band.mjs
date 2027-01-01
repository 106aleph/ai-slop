#!/usr/bin/env node
// 曲で使う楽器の音を、docs/band/band.mp3 に書き出す。楽器を足したり変えたりしたときだけ動かす。できたものはコミットしてある。
// 使い方: sudo apt-get install fluidsynth fluid-soundfont-gm ffmpeg && node apps/web/mahjong/band.mjs
// 音源: FluidR3 GM（MIT License、Copyright (c) 2000-2002, 2008 Frank Wen）
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BAND, MARK, slots } from './band.ts';

const RATE = 44100;
const FONT = '/usr/share/sounds/sf2/FluidR3_GM.sf2';
const out = fileURLToPath(new URL('../../../docs/band/', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'band-'));

/** 1 音だけの MIDI ファイル。1 拍を 0.5 秒、1 拍を 500 に割るので、1 目盛りが 1 ミリ秒になる */
const midi = (channel, program, key, ms) => {
  const time = (n) => n > 127 ? [0x80 | n >> 7, n & 127] : [n];
  const track = [0, 0xc0 | channel, program, 0, 0x90 | channel, key, 104, ...time(ms), 0x80 | channel, key, 0, ...time(600), 0xff, 0x2f, 0];
  return Buffer.from([...Buffer.from('MThd'), 0, 0, 0, 6, 0, 0, 0, 1, 1, 0xf4, ...Buffer.from('MTrk'), 0, 0, 0, track.length, ...track]);
};
try {
  const all = slots();
  const last = all.at(-1);
  const wave = new Float32Array(Math.ceil((last.at + last.long + 0.5) * RATE));
  const notes = all.map(({ name, key, long }, i) => {
    const { program, drum } = BAND[name];
    const [song, sound] = [join(work, `${i}.mid`), join(work, `${i}.raw`)];
    writeFileSync(song, midi(drum ? 9 : 0, program, key, Math.round(long * 1000)));
    execFileSync('fluidsynth', ['-ni', '-q', '-R', '0', '-C', '0', '-g', '0.8', '-r', `${RATE}`, '-O', 'float', '-T', 'raw', '-F', sound, FONT, song], { stdio: 'ignore' });
    const raw = readFileSync(sound);
    const both = new Float32Array(raw.buffer, raw.byteOffset, raw.length >> 2);
    return Float32Array.from({ length: Math.round(long * RATE) }, (_, n) => ((both[n * 2] ?? 0) + (both[n * 2 + 1] ?? 0)) / 2);
  });
  // 楽器ごとに、いちばん大きい音を 0.8 にそろえる。同じ楽器の中の強弱は、そのまま残す
  const top = {};
  for (const [i, note] of notes.entries()) top[all[i].name] = Math.max(top[all[i].name] ?? 0, note.reduce((a, b) => Math.max(a, Math.abs(b)), 0));
  for (const [i, note] of notes.entries()) {
    const fade = 0.02 * RATE;
    for (const [n, x] of note.entries()) wave[Math.round(all[i].at * RATE) + n] = (x / top[all[i].name]) * 0.8 * Math.min(1, (note.length - n) / fade);
  }
  wave.fill(0.9, MARK * RATE, MARK * RATE + 40);
  writeFileSync(join(work, 'all.raw'), Buffer.from(wave.buffer));
  mkdirSync(out, { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', `${RATE}`, '-ac', '1', '-i', join(work, 'all.raw'), '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-b:a', '80k', join(out, 'band.mp3')]);
  console.log(`docs/band/band.mp3（${all.length} 音、${Math.round(wave.length / RATE)} 秒）`);
  console.log(Object.entries(top).map(([name, value]) => `${name} ${value.toFixed(2)}`).join(' / '));
} finally { rmSync(work, { recursive: true }); }
