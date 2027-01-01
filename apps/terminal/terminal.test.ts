import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { setTimeout as sleep } from 'node:timers/promises';
import { render } from 'ink-testing-library';
import { App, wrap } from './app.ts';

const until = async (check: () => boolean, what: string) => { for (let i = 0; i < 300; i++) { if (check()) return; await sleep(20); } assert.fail(what); };

test('全角は 2 文字分として折り返す', () => {
  assert.deepEqual(wrap('あいうab', 5), ['あい', 'うab']);
  assert.deepEqual(wrap('\na', 5), ['', 'a']);
});

test('選んで、読んで、探して、戻れる', async () => {
  const { lastFrame, stdin, unmount } = render(createElement(App));
  const screen = () => lastFrame() ?? '';
  const press = async (keys: string) => { stdin.write(keys); await sleep(60); };
  await until(() => /❯ akeome/.test(screen()), '一覧が出ない');
  await until(() => /[█░]{20}\s+\d+/.test(screen()), '診断が出ない');
  await press('\u001b[B');
  assert.match(screen(), /❯ amazon-q/);
  await press('\r');
  assert.match(screen(), /Amazon Q Developer のスロップ/);
  const first = screen();
  await press(' ');
  assert.notEqual(screen(), first);
  await press('/');
  await press('AWS');
  assert.match(screen(), /探す: AWS▏/);
  const found = Number(screen().match(/　(\d+) 行/)![1]);
  assert.ok(found > 1);
  await press('\r');
  const here = screen();
  assert.match(here.split('\n')[3]!, /AWS/i);
  await press('n');
  assert.notEqual(screen(), here);
  await press('N');
  assert.equal(screen(), here);
  await press('q');
  assert.match(screen(), /端末版/);
  await until(() => !/診断中/.test(screen()), '全部の診断が終わらない');
  const scores = () => [...screen().matchAll(/[█░]{20}\s+(\d+)/g)].map(([, score]) => Number(score));
  await press('s');
  assert.match(screen(), /スロップ度の高い順/);
  assert.deepEqual(scores(), scores().toSorted((a, b) => b - a));
  await press('s');
  assert.match(screen(), /❯ akeome/);
  await press('/');
  await press('縦読み');
  await until(() => /❯ akeome/.test(screen()) && !/amazon-q/.test(screen()), '探せない');
  await press('\u001b');
  await until(() => /amazon-q/.test(screen()), '一覧に戻らない');
  unmount();
});
