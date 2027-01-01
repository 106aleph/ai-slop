import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { Prolog, show } from './_build/prolog.js';
import { Case, KINDS } from './_build/case.js';

const rules = readFileSync(new URL('src/suiri.pl', import.meta.url), 'utf8');
const all = (prolog, text) => [...prolog.ask(text)].map((one) => Object.entries(one).map(([name, value]) => `${name}=${show(value)}`).join(' '));
const asks = [
  ['X = 1', ['X=1']], ['member(X, [a, b, c])', ['X=a', 'X=b', 'X=c']], ['append(X, Y, [1, 2])', ['X=[] Y=[1, 2]', 'X=[1] Y=[2]', 'X=[1, 2] Y=[]']],
  ['X is 2 + 3 * 4 - 1', ['X=13']], ['X is -7 mod 3, Y is 7 // 2', ['X=2 Y=3']], ['X = f(Y), Y = 1', ['X=f(1) Y=1']],
  ['( 1 < 2 -> X = a ; X = b )', ['X=a']], ['( 2 < 1 -> X = a ; X = b )', ['X=b']], ['( X = 1 ; X = 2 ; X = 3 )', ['X=1', 'X=2', 'X=3']], ['member(X, [1, 2, 3]), X > 1, !', ['X=2']],
  ['\\+ member(d, [a, b]), X = ok', ['X=ok']], ['\\+ member(a, [a, b])', []], ['findall(X-Y, ( member(X, [1, 2]), member(Y, [a, b]) ), L)', null],
  ['( member(X, [1, 2, 3]), X > 1 -> Y = X ; Y = no )', ['X=2 Y=2']], ['reverse([1, 2, 3], X)', ['X=[3, 2, 1]']], ['X = [1, 2|T], T = [3]', ['X=[1, 2, 3] T=[3]']], ['a @< b, 1 @< a, X = y', ['X=y']],
  ['f(X, b) = f(a, Y)', ['X=a Y=b']], ['f(X) \\= f(1)', []], ["X = 'いかがでしたか'", ['X=いかがでしたか']], ['length([a, b, c], N)', ['N=3']], ['call(member(X, [1, 2]))', ['X=1', 'X=2']],
];

test('小さな Prolog が、正しく答える', () => {
  const prolog = new Prolog();
  for (const [text, want] of asks) if (want) assert.deepEqual(all(prolog, text), want, text);
  assert.equal(show(prolog.first('findall(X-Y, ( member(X, [1, 2]), member(Y, [a, b]) ), L)').L), '[1-a, 1-b, 2-a, 2-b]');
});

test('決まりと、「!」と、途中で増える事実', () => {
  const prolog = new Prolog(`
    親(犬, 子犬). 親(子犬, 孫犬). 先祖(X, Y) :- 親(X, Y). 先祖(X, Z) :- 親(X, Y), 先祖(Y, Z).
    大きいほう(X, Y, X) :- X >= Y, !. 大きいほう(_, Y, Y).
    数(1). 数(2). 増やす :- 数(X), Y is X + 10, assertz(数(Y)), fail. 増やす.
    まわる :- まわる.`);
  assert.deepEqual(all(prolog, '先祖(犬, X)'), ['X=子犬', 'X=孫犬']);
  assert.deepEqual(all(prolog, '大きいほう(3, 2, X)'), ['X=3']);
  assert.deepEqual(all(prolog, '増やす, findall(X, 数(X), L)').map((one) => one.split(' L=')[1]), ['[1, 2, 11, 12]']);
  prolog.first('retractall(数(1))');
  assert.deepEqual(all(prolog, '数(X)'), ['X=2', 'X=11', 'X=12']);
  assert.throws(() => prolog.first('まわる'), /終わらない/);
  assert.throws(() => prolog.first('ない(1)'), /「ない」/);
  assert.throws(() => prolog.first('X is a + 1'), /計算できません/);
  assert.throws(() => prolog.first('( 1'), /おかしい|終わり/);
  assert.throws(() => new Prolog('あ(1).\nい(. '), /2 行目/);
});

// 本物の Prolog があるときは、同じ事件ができるかを比べる。手がかりの選び方まで、全部同じはず
const real = spawnSync('swipl', ['--version']).status === 0;
test('本物の Prolog（SWI-Prolog）と、同じ事件ができる', { skip: !real && 'swipl がない' }, () => {
  writeFileSync(new URL('_build/ask.pl', import.meta.url), `:- encoding(utf8).\n:- include('../src/suiri.pl').\ngo(S) :- make(S, R, C), solve(C, Steps), length(Steps, N), print(R), nl, print(C), nl, print(N), nl.\n`);
  const flat = (text) => text.replace(/[\s'()]/g, '');
  for (const seed of [3, 2687]) {
    const out = execFileSync('swipl', ['-q', '-g', `go(${seed})`, '-t', 'halt', new URL('_build/ask.pl', import.meta.url).pathname], { env: { ...process.env, LANG: 'C.UTF-8' }, encoding: 'utf8' }).trim().split('\n');
    const mine = new Prolog(rules).first(`make(${seed}, R, C), solve(C, Steps), length(Steps, N)`);
    assert.deepEqual([mine.R, mine.C, mine.N].map((one) => flat(show(one))), out.map(flat));
  }
});

test('事件の答えは、いつも 1 つだけ。推理は、1 つもまちがえない', () => {
  const orders = (list) => (list.length ? list.flatMap((one, i) => orders(list.filter((_, k) => k !== i)).map((rest) => [one, ...rest])) : [[]]);
  const perms = orders([0, 1, 2, 3]);
  for (const seed of [1, 2, 4, 6, 10]) {
    const made = new Case(rules, seed);
    const at = (world, { kind, name }) => { const value = KINDS[kind].indexOf(name); return kind === 'who' ? value : world[kind].indexOf(value); };
    const holds = (world, { name, args: [a, b, c] }) => {
      if (name === 'same') return at(world, a) === at(world, b);
      if (name === 'diff') return at(world, a) !== at(world, b);
      if (name === 'before') return world.when[at(world, a)] < world.when[at(world, b)];
      return at(world, a) === at(world, b) || at(world, a) === at(world, c);
    };
    const worlds = [];
    for (const where of perms) for (const what of perms) for (const when of perms) { const world = { where, what, when }; if (made.facts.every((fact) => holds(world, fact))) worlds.push(world); }
    assert.equal(worlds.length, 1, `事件 ${seed}`);
    for (const step of made.steps) assert.equal(at(worlds[0], step.left) === at(worlds[0], step.right), step.yes, step.text);
    assert.equal(made.steps.length, 96);
    assert.equal(made.culprit, KINDS.who[worlds[0].where.indexOf(0)]);
    assert.ok(!made.facts.some((fact) => fact.name === 'same' && fact.args.some((one) => one.name === '台所') && fact.args.some((one) => one.kind === 'who')), '犯人を、そのまま言わない');
  }
});
