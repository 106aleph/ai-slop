import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createActor, SimulatedClock } from 'xstate';
import { createVending, FIRST_STOCK, ITEMS, labelFrom, MAX_IN, receipt } from './machine.ts';

const begin = (options = {}) => { const clock = new SimulatedClock(); const actor = createActor(createVending({ lucky: () => false, ...options }), { clock }); actor.start(); return { actor, clock, now: () => actor.getSnapshot() }; };
type Machine = ReturnType<typeof begin>;
const finish = ({ actor, clock }: Machine) => { clock.increment(2000); actor.send({ type: 'TAKE' }); clock.increment(2000); };
const all = ({ now }: Machine) => now().context.inside + now().context.wallet;

test('買うと、代金が引かれて 1 本減り、お釣りが返る', () => {
  const machine = begin();
  const { actor, now } = machine;
  actor.send({ type: 'INSERT', money: 500 });
  actor.send({ type: 'PRESS', item: 0 });
  assert.equal(now().value, '落ちてくる');
  finish(machine);
  actor.send({ type: 'RETURN' });
  assert.equal(now().value, '待っている');
  assert.deepEqual([now().context.inside, now().context.wallet, now().context.stock[0]], [0, 1500 - ITEMS[0]!.price, FIRST_STOCK - 1]);
});

test('足りないと買えず、お金は減らない', () => {
  const machine = begin();
  machine.actor.send({ type: 'INSERT', money: 50 });
  machine.actor.send({ type: 'PRESS', item: 0 });
  assert.equal(machine.now().value, '待っている');
  assert.equal(machine.now().context.message, `あと ${ITEMS[0]!.price - 50} 円です`);
  assert.equal(all(machine), 1500);
});

test('落ちてくる間に何を押しても、2 本は出ない', () => {
  const machine = begin();
  const { actor, now } = machine;
  actor.send({ type: 'INSERT', money: 1000 });
  actor.send({ type: 'PRESS', item: 2 });
  for (const event of [{ type: 'PRESS', item: 2 }, { type: 'RETURN' }, { type: 'INSERT', money: 100 }, { type: 'TAKE' }] as const) actor.send(event);
  assert.deepEqual([now().value, now().context.inside, now().context.stock[2]], ['落ちてくる', 900, FIRST_STOCK - 1]);
});

test('売り切れると買えず、補充すると買える', () => {
  const machine = begin({ wallet: 5000 });
  const { actor, now } = machine;
  for (let i = 0; i < FIRST_STOCK; i++) { actor.send({ type: 'INSERT', money: 100 }); actor.send({ type: 'PRESS', item: 2 }); finish(machine); }
  actor.send({ type: 'INSERT', money: 100 });
  actor.send({ type: 'PRESS', item: 2 });
  assert.match(now().context.message, /^売り切れ/);
  assert.equal(now().context.inside, 100);
  actor.send({ type: 'REFILL' });
  actor.send({ type: 'PRESS', item: 2 });
  assert.equal(now().value, '落ちてくる');
});

test('当たると、お金を入れなくても 1 本だけ出る', () => {
  const machine = begin({ lucky: () => true });
  const { actor, now } = machine;
  actor.send({ type: 'INSERT', money: 100 });
  actor.send({ type: 'PRESS', item: 2 });
  finish(machine);
  assert.equal(now().context.free, true);
  actor.send({ type: 'PRESS', item: 5 });
  assert.deepEqual([now().value, now().context.inside, now().context.free], ['落ちてくる', 0, false]);
});

test('レシートは、払った額だけを足して、右がそろう', () => {
  const machine = begin({ lucky: () => true });
  machine.actor.send({ type: 'INSERT', money: 500 });
  machine.actor.send({ type: 'PRESS', item: 0 });
  finish(machine);
  machine.actor.send({ type: 'PRESS', item: 1 });
  const { log } = machine.now().context;
  assert.deepEqual(log, [{ item: 0, paid: 130 }, { item: 1, paid: 0 }]);
  const sheet = receipt(log, new Date('2026-12-31T16:05:00Z'));
  assert.match(sheet, /皇紀 2687 年 1 月 1 日 1:05/);
  assert.match(sheet, /^慎重な緑茶 +130円$/m);
  assert.match(sheet, /^Tab 炭酸 +当たり$/m);
  assert.match(sheet, /^合計 2 本 +130円$/m);
  const wide = (line: string) => [...line].reduce((sum, letter) => sum + (letter.charCodeAt(0) > 255 ? 2 : 1), 0);
  for (const line of sheet.split('\n').filter((one) => /円$|当たり$/.test(one))) assert.equal(wide(line), 32, line);
});

test('おかしなお金と、入れすぎは断る', () => {
  const machine = begin({ wallet: 10_000 });
  for (const money of [0, -100, 1, 30, Number.NaN]) machine.actor.send({ type: 'INSERT', money });
  assert.equal(machine.now().context.inside, 0);
  for (let i = 0; i < 5; i++) machine.actor.send({ type: 'INSERT', money: 1000 });
  assert.equal(machine.now().context.inside, MAX_IN);
  assert.equal(all(machine), 10_000);
});

test('どの缶にも、本物のスロップの言葉が書いてある', () => {
  for (const { file } of ITEMS) {
    const text = readFileSync(new URL(`../../../slop/${file}.md`, import.meta.url), 'utf8');
    for (let i = 0; i < 20; i++) {
      const label = labelFrom(text, () => i / 20);
      assert.ok(!/^[#|]|^何も/.test(label) && text.replace(/[`*]/g, '').includes(label), `${file}: ${label}`);
    }
  }
});
