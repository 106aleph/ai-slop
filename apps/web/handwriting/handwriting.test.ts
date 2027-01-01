import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { best, divide, features, hide, linesOf, train, WRITERS } from './model.ts';

const samples = WRITERS.flatMap(({ files }, writer) => files.flatMap((file) => linesOf(readFileSync(new URL(`../../../slop/${file}.md`, import.meta.url), 'utf8'), writer)));
const { study, exam } = divide(samples);

test('問題の文に、書いた AI の名前が残っていない', () => {
  assert.equal(hide('Claude Opus と GPT-5 と Qwen-Max'), '○○ ○○ と ○○ と ○○');
  for (const { text } of samples) assert.doesNotMatch(text, /claude|codex|copilot|gemini|qwen/i, text);
});

test('学習に使った文は、試験に出ない', () => {
  const known = new Set(study.map(({ text }) => text));
  assert.ok(exam.length >= 50);
  assert.deepEqual(exam.filter(({ text }) => known.has(text)).map(({ text }) => text), []);
});

test('同じ文の特徴は同じで、大きさがそろっている', () => {
  assert.deepEqual(features('あいう'), features('あいう'));
  assert.ok(Math.abs(Math.hypot(...features('たぶん、いい感じです。')) - 1) < 1e-5);
});

test('学習すると、いちばん多い AI を答え続けるより、ずっと当たる', async () => {
  const steps: number[] = [];
  const judge = await train(study, exam, (done) => steps.push(done));
  assert.ok(judge.accuracy > judge.chance + 0.1, `${judge.accuracy} と ${judge.chance}`);
  assert.equal(steps.at(-1), 1);
  for (const { text, writer } of exam.slice(0, 40)) {
    const parts = judge.why(text, writer);
    assert.ok(parts.length <= 3);
    for (const part of parts) assert.ok(hide(text).replace(/\d+/g, '0').includes(part.replace(/（文の(頭|終わり)）/g, '')), `${text}: ${part}`);
  }
  const chances = judge.guess('テストを書きました。');
  assert.ok(Math.abs(chances.reduce((a, b) => a + b, 0) - 1) < 1e-6);
  assert.ok(best(chances) >= 0);
});
