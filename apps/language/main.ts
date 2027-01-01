#!/usr/bin/env node
// 使い方: node apps/language/main.ts ファイル.slop（- なら標準入力から読む）
import { readFileSync } from 'node:fs';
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
try {
  const running = run(program);
  for (let next = running.next(); ; next = running.next()) {
    if (next.done) { console.error(report(next.value)); break; }
    if (next.value.type === 'say') console.log(next.value.text);
  }
} catch (error) { fail(error); }
