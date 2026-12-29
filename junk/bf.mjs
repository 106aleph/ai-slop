#!/usr/bin/env node
// 不要な Brainfuck インタプリタ。`node junk/bf.mjs junk/slop.bf` で動きます。
// slop.bf を動かす手段がなかったので作りました。入力（,）は受け付けません。聞く気がないためです。

import { readFileSync } from 'node:fs';

const code = readFileSync(process.argv[2], 'utf8');
const jump = new Map();
const stack = [];
[...code].forEach((char, i) => {
  if (char === '[') stack.push(i);
  if (char === ']') {
    const open = stack.pop();
    if (open === undefined) throw new Error('閉じカッコが余っています。落とし物かもしれません');
    jump.set(open, i).set(i, open);
  }
});
if (stack.length > 0) throw new Error('閉じカッコが足りません。docs/LOST_AND_FOUND.md をご確認ください');

const chars = [...code];
const tape = new Uint8Array(30000);
const output = [];
for (let pc = 0, at = 0; pc < chars.length; pc++) {
  switch (chars[pc]) {
    case '>': at += 1; break;
    case '<': at -= 1; break;
    case '+': tape[at] += 1; break;
    case '-': tape[at] -= 1; break;
    case '.': output.push(tape[at]); break;
    case '[': if (tape[at] === 0) pc = jump.get(pc); break;
    case ']': if (tape[at] !== 0) pc = jump.get(pc); break;
  }
}
process.stdout.write(Buffer.from(output));
