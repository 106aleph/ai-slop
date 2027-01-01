// Yosys が作った回路を、部品の一覧にする。使い方: node tools/netlist.mjs 回路.json 出力.json
import { readFileSync, writeFileSync } from 'node:fs';

const [, , from, to] = process.argv;
const { ports, cells, netnames } = JSON.parse(readFileSync(from, 'utf8')).modules.cpu;
const KINDS = { $_NOT_: 0, $_AND_: 1, $_OR_: 2, $_XOR_: 3, $_NAND_: 4, $_NOR_: 5, $_XNOR_: 6, $_MUX_: 7, $_ANDNOT_: 8, $_ORNOT_: 9 };
const wires = new Map([['0', 0], ['1', 1], ['x', 0]]);
const wire = (bit) => { const key = String(bit); if (!wires.has(key)) wires.set(key, wires.size - 1); return wires.get(key); };
const clock = ports.clk.bits[0];
const place = (name) => name.match(/^(?:\$flatten)?\\?(alu|shelf|reader|counter)\./)?.[1] ?? 'cpu';

const memory = [], gates = [];
for (const [name, { type, connections: c }] of Object.entries(cells)) {
  if (type.startsWith('$_DFF_P_')) { if (c.C[0] !== clock) throw new Error(`${name} が、別の拍で動いています`); memory.push({ d: c.D[0], q: c.Q[0], place: place(name) }); continue; }
  if (!(type in KINDS)) throw new Error(`知らない部品です: ${type}`);
  gates.push({ kind: KINDS[type], a: c.A[0], b: c.B?.[0] ?? '0', s: c.S?.[0] ?? '0', y: c.Y[0], place: place(name) });
}
// 前の部品が決まってから、次を決める。その順に並べる
const ready = new Set(['0', '1', 'x', ...Object.values(ports).filter(({ direction }) => direction === 'input').flatMap(({ bits }) => bits), ...memory.map(({ q }) => q)].map(String));
const order = [];
let left = gates.map((gate) => ({ ...gate, depth: 0 }));
for (let depth = 1; left.length; depth++) {
  const now = left.filter(({ a, b, s }) => [a, b, s].every((bit) => ready.has(String(bit))));
  if (!now.length) throw new Error('輪になっているところがあります');
  for (const gate of now) { gate.depth = depth; order.push(gate); }
  for (const { y } of now) ready.add(String(y));
  left = left.filter((gate) => !now.includes(gate));
}
const pins = Object.fromEntries(Object.entries(ports).filter(([name]) => name !== 'clk').map(([name, { bits }]) => [name, bits.map(wire)]));
const out = {
  pins, places: [...memory, ...order].map((one) => one.place), depth: Math.max(...order.map((one) => one.depth)),
  memory: memory.map(({ d, q }) => [wire(d), wire(q)]), gates: order.map(({ kind, a, b, s, y }) => [kind, wire(a), wire(b), wire(s), wire(y)]),
};
out.wires = wires.size;
writeFileSync(to, JSON.stringify(out));
console.log(`部品 ${order.length} 個、覚えておくところ ${memory.length} 個、いちばん長い道は ${out.depth} 個ぶん`);
