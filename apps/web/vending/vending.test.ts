import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createActor, SimulatedClock } from 'xstate';
import { createVending, FIRST_STOCK, ITEMS, labelFrom, MAX_IN } from './machine.ts';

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
