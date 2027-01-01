import test from 'node:test';
import assert from 'node:assert/strict';
import { compose, kindOf, when } from './score.ts';
import { numberOf, toMidi, variable } from './midi.ts';

const commit = (sha: string, title = 'feat: 何か') => ({ sha: sha.padEnd(40, '7'), title, date: '' });

test('題名の頭で、楽器が決まる', () => {
  assert.deepEqual(['feat(apps): a', 'fix: b', 'docs(x)!: c', 'test: d', 'chore: e', 'Initial commit'].map(kindOf), ['feat', 'fix', 'docs', 'test', 'other', 'other']);
});

test('同じコミットは同じ曲、違うコミットは違う曲になる', () => {
  assert.deepEqual(compose(commit('a1b2c3d4e5f6'), 3), compose(commit('a1b2c3d4e5f6'), 3));
  assert.notDeepEqual(compose(commit('a1b2c3d4e5f6'), 3).melody, compose(commit('a3b2c3d4e5f6'), 3).melody);
});

test('どのコミットも、1 小節に収まって、無音にならない', () => {
  for (let i = 0; i < 400; i++) {
    const { melody, bass, drums } = compose(commit((i * 2654435761 % 4294967296).toString(16).padStart(8, '0').repeat(5)), i);
    assert.ok(melody.length >= 1);
    for (const { pitch, beat, length } of [...melody, ...bass]) {
      assert.match(pitch, /^[A-G][2-5]$/);
      assert.ok(beat >= 0 && beat + length <= 4.01, `${beat} ${length}`);
    }
    for (const { beat } of drums) assert.ok(beat >= 0 && beat < 4);
    for (let n = 1; n < melody.length; n++) assert.ok(melody[n]!.beat > melody[n - 1]!.beat);
  }
});

test('MIDI ファイルにすると、音が全部入っていて、鳴りっぱなしにならない', () => {
  assert.deepEqual([variable(0), variable(127), variable(128), variable(480), variable(0x200000)], [[0], [127], [0x81, 0], [0x83, 0x60], [0x81, 0x80, 0x80, 0]]);
  assert.deepEqual(['C4', 'A4', 'F2'].map(numberOf), [60, 69, 41]);
  const commits = Array.from({ length: 40 }, (_, i) => commit((i * 2654435761 % 4294967296).toString(16).padStart(8, '0').repeat(5), `${['feat', 'fix', 'docs', 'test', 'chore'][i % 5]}: ${i} 番`));
  const bytes = toMidi(commits, 5, 30, 112);
  const text = (at: number) => String.fromCharCode(...bytes.slice(at, at + 4));
  const size = (at: number) => new DataView(bytes.buffer).getUint32(at);
  assert.equal(text(0), 'MThd');
  const count = bytes[11]!;
  let [at, notes] = [14, 0];
  for (let n = 0; n < count; n++) {
    assert.equal(text(at), 'MTrk');
    const end = at + 8 + size(at + 4);
    at += 8;
    let [time, last] = [0, -1];
    const sounding = new Set<number>();
    const read = () => { let value = 0; for (;;) { const byte = bytes[at++]!; value = value * 128 + (byte & 127); if (byte < 128) return value; } };
    while (at < end) {
      time += read();
      const status = bytes[at++]!;
      if (status === 255) { last = bytes[at++]!; const skip = read(); at += skip; } else if (status >> 4 === 12) at++;
      else { const key = bytes[at]!; at += 2; if (status >> 4 === 9) { assert.ok(!sounding.has(key), '同じ音が重なる'); sounding.add(key); notes++; } else assert.ok(sounding.delete(key), '鳴っていない音を止める'); }
    }
    assert.deepEqual([at, last, sounding.size], [end, 47, 0]);
    assert.ok(time <= 30 * 4 * 480 + 20);
  }
  assert.equal(at, bytes.length);
  const expected = commits.slice(5, 35).reduce((sum, one, i) => { const { melody, bass, chord, drums } = compose(one, i + 5); return sum + melody.length + bass.length + chord.length + drums.length; }, 0);
  assert.equal(notes, expected);
});

test('日時は皇紀で、日本時間', () => {
  assert.equal(when('2026-12-31T16:30:00Z'), '皇紀 2687 年 1 月 1 日 1:30');
  assert.equal(when('だめ'), '');
});
