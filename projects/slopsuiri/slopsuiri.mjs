// 端末で、事件と、機械の推理を読む。使い方: node slopsuiri.mjs [事件の番号]
import { readFileSync } from 'node:fs';
import { Case } from './_build/case.js';

const seed = Number(process.argv[2] ?? 2687);
if (!Number.isInteger(seed) || seed < 1 || seed > 2e9) { console.error('使い方: node slopsuiri.mjs [事件の番号]'); process.exit(2); }
const made = new Case(readFileSync(new URL('src/suiri.pl', import.meta.url), 'utf8'), seed);
console.log('台所のプリンが、なくなった。食べたのは、だれか。\n');
made.clues.forEach((text, i) => console.log(`手がかり ${i + 1}: ${text}`));
console.log();
made.steps.forEach((step, i) => console.log(`${String(i + 1).padStart(3)}. ${step.text}`));
console.log(`\n犯人: ${made.culprit}`);
