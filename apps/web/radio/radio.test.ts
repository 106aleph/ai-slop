import test from 'node:test';
import assert from 'node:assert/strict';
import { compose, kindOf, when } from './score.ts';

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

test('日時は皇紀で、日本時間', () => {
  assert.equal(when('2026-12-31T16:30:00Z'), '皇紀 2687 年 1 月 1 日 1:30');
  assert.equal(when('だめ'), '');
});
