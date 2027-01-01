import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DX, NX, NY, open } from './kuki.js';

const room = await open(readFileSync(new URL('_build/kuki.wasm', import.meta.url))); const { see } = room;
const people = [[2, 1.5], [3, 1.5], [4, 1.5], [2, 3.2], [3, 3.2], [4, 3.2]];
const run = (more, minutes = 10) => { room.set({ people, outside: 24, ...more }); room.ready(); room.step(minutes * 300); return room; };
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const air = (want, angle = 0) => ({ want, x: 0.4, y: 2.4, angle }); const fan = { x: 1, y: 4, angle: -0.6 };
const leak = () => { let worst = 0; for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) if (!see.solid[j * NX + i]) worst = Math.max(worst, Math.abs(see.u[j * (NX + 1) + i + 1] - see.u[j * (NX + 1) + i] + see.v[(j + 1) * NX + i] - see.v[j * NX + i])); return worst; };

test('入った空気の分だけ、出ていく', () => {
  for (const more of [{ fan }, { air: air(26) }, { windows: [true, true], vent: true, fan }, { screens: [[30, 10, 2, 24]], fan, door: true }]) { run(more, 2); assert.ok(leak() < 0.02, `${leak()} m/s`); }
});

test('閉めきった部屋では、吐いた息の分だけ、二酸化炭素が増える', () => {
  run({ fan }, 15); const more = (mean(see.c) - 420) * NX * NY * DX * DX * 2.5; assert.ok(Math.abs(more / see.gave[0] - 1) < 0.1, `${more} と ${see.gave[0]}`);
  // 6 人で 15 分。1 人 1 時間 20 L なので、30 L を部屋の大きさで割る
  assert.ok(Math.abs(see.gave[0] - 30000) < 1);
});

test('窓を 2 つ開けて換気扇を回すと、空気がきれいになる', () => {
  run({}, 12); const closed = mean(see.c); run({ windows: [true, true], vent: true }, 12); assert.ok(mean(see.c) < 420 + (closed - 420) * 0.75, `${mean(see.c)} と ${closed}`);
});

test('エアコンは、設定温度に近づける。外が暑くても寒くても', () => {
  for (const [outside, want] of [[34, 20], [4, 27]]) { run({ outside, air: air(want) }, 12); assert.ok(Math.abs(mean(see.t) - want) < 1.5, `${outside} 度のとき ${mean(see.t)} 度`); run({ outside }, 12); assert.ok(Math.abs(mean(see.t) - want) > 1.5); }
});

test('風は、吹いた向きに強く、ついたての向こうでは弱い', () => {
  const at = { x: 1, y: 2.4, angle: 0 }; run({ fan: at }, 2); const open_ = room.feel(4, 2.4).wind; run({ fan: at, screens: [[25, 14, 2, 20]] }, 2); assert.ok(room.feel(4, 2.4).wind < open_ * 0.6, `${room.feel(4, 2.4).wind} と ${open_}`);
});

test('途中で何を変えても、数がおかしくならない', () => {
  let seed = 5; const dice = (n) => (seed = (seed * 48271) % 2147483647) / 2147483647 * n; room.set({ people, outside: 34 }); room.ready();
  for (let k = 0; k < 120; k++) { room.set({ people: people.map(() => [dice(7.2), dice(4.8)]), screens: [[Math.floor(dice(70)), Math.floor(dice(40)), 2, 18]], windows: [dice(1) > 0.5, dice(1) > 0.5], door: dice(1) > 0.5, vent: dice(1) > 0.5, outside: dice(40), air: { want: 18 + dice(12), x: dice(7.2), y: dice(4.8), angle: dice(6) }, fan: { x: dice(7.2), y: dice(4.8), angle: dice(6) } }); room.step(40); assert.ok(see.t.every((t) => t > -15 && t < 70) && see.c.every((c) => c > 0 && c < 20000) && see.u.every((u) => Math.abs(u) < 12), `${k}: ${Math.min(...see.t)} ${Math.max(...see.t)} ${Math.min(...see.c)} ${Math.max(...see.c)} ${Math.max(...see.u)}`); }
});
