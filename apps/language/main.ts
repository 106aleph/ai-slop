#!/usr/bin/env node
// 使い方: node apps/language/main.ts ファイル.slop（- なら標準入力から読む）
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { explain, report, run, SlopError, type Node } from '../web/language/interpret.ts';
import { parse } from '../web/language/parser.ts';

const [path] = process.argv.slice(2);
if (!path) { console.error('使い方: node apps/language/main.ts ファイル.slop'); process.exit(2); }

const fail = (error: unknown): never => {
  if (!(error instanceof SlopError)) throw error;
  console.error(`${error.line} 行目: ${error.message}`);
  process.exit(1);
};
let source = '';
try { source = readFileSync(path === '-' ? 0 : path, 'utf8'); } catch { console.error(`${path} を読めません`); process.exit(2); }
let program: Node[] = [];
try { program = parse(source); } catch (error) { fail(explain(error, source)); }
// プログラムを標準入力から読んだときは、もう聞くところがないので、返事は空になる
const ear = path === '-' ? null : createInterface({ input: process.stdin });
const lines = ear?.[Symbol.asyncIterator]();
try {
  const running = run(program);
  let reply: string | undefined;
  for (let next = running.next(); ; next = running.next(reply)) {
    reply = undefined;
    if (next.done) { console.error(report(next.value)); break; }
    if (next.value.type === 'say') console.log(next.value.text);
    if (next.value.type === 'ask') { process.stderr.write(`${next.value.text} `); reply = (await lines?.next())?.value ?? ''; }
  }
} catch (error) { fail(error); } finally { ear?.close(); }
