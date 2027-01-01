import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import { addNote, Kind, MAX, notesOf, pack, retype, undoer } from './room.ts';
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';
import { start } from './server.ts';

const file = join(mkdtempSync(join(tmpdir(), 'yosegaki-')), 'saved.bin');
let room = await start({ file });
test.after(() => room.close());

/** ブラウザーの代わり。切ったりつないだりできる */
async function join_(doc: Y.Doc, port = room.port, origin = `http://localhost:${port}`) {
  const socket = new WebSocket(`ws://localhost:${port}/room`, { origin });
  socket.on('message', (data: Buffer) => {
    const body = new Uint8Array(data.subarray(1));
    if (data[0] === Kind.Vector) { socket.send(pack(Kind.Update, Y.encodeStateAsUpdate(doc, body))); socket.send(pack(Kind.Vector, Y.encodeStateVector(doc))); }
    if (data[0] === Kind.Update) Y.applyUpdate(doc, body, 'server');
  });
  const listen = (update: Uint8Array, from: unknown) => { if (from !== 'server' && socket.readyState === WebSocket.OPEN) socket.send(pack(Kind.Update, update)); };
  doc.on('update', listen);
  await once(socket, 'open');
  return { socket, async leave() { doc.off('update', listen); socket.close(); await once(socket, 'close'); } };
}
const textOf = (doc: Y.Doc, id: string) => notesOf(doc).get(id)?.get('text') as Y.Text;
async function until(check: () => boolean) { for (let i = 0; i < 200; i++) { if (check()) return; await sleep(10); } assert.fail('そろいませんでした'); }

const [a, b] = [new Y.Doc(), new Y.Doc()];
let id = '';

test('同時に書いても、両方の文字が残る', async () => {
  const [first] = [await join_(a), await join_(b)];
  id = addNote(a, { name: 'A', x: 20, y: 30, color: 0 })!;
  retype(textOf(a, id), 'おめでとう');
  await until(() => textOf(b, id)?.toString() === 'おめでとう');
  // お互いの変更を知らないまま、同じ瞬間に書く
  retype(textOf(a, id), '新年おめでとう');
  retype(textOf(b, id), 'おめでとうございます');
  await until(() => textOf(a, id).toString() === textOf(b, id).toString() && textOf(a, id).length === 12);
  assert.equal(textOf(a, id).toString(), '新年おめでとうございます');
  await first.leave();
});

test('切れている間に書いたものも、つながると混ざる', async () => {
  const mine = addNote(a, { name: 'A', x: 50, y: 50, color: 1 })!;
  retype(textOf(a, mine), '電車の中で書きました');
  assert.equal(notesOf(b).has(mine), false);
  await join_(a);
  await until(() => textOf(b, mine)?.toString() === '電車の中で書きました');
});

test('止めて動かし直しても、残っている', async () => {
  await room.close();
  room = await start({ file });
  const c = new Y.Doc();
  await join_(c);
  await until(() => textOf(c, id)?.toString() === '新年おめでとうございます');
});

test('元に戻しても、ほかの人の言葉は消えない', () => {
  const [mine, yours] = [new Y.Doc(), new Y.Doc()];
  const share = () => { Y.applyUpdate(yours, Y.encodeStateAsUpdate(mine), 'server'); Y.applyUpdate(mine, Y.encodeStateAsUpdate(yours), 'server'); };
  const undo = undoer(mine);
  const id = addNote(mine, { name: 'a', x: 10, y: 10, color: 0 })!;
  undo.stopCapturing();
  retype(textOf(mine, id), 'あけまして');
  share();
  retype(textOf(yours, id), 'あけましておめでとう');
  const other = addNote(yours, { name: 'b', x: 20, y: 20, color: 1 })!;
  share();
  undo.undo();
  share();
  assert.equal(textOf(yours, id).toString(), 'おめでとう');
  undo.redo();
  share();
  assert.match(textOf(yours, id).toString(), /あけまして/);
  undo.undo(); undo.undo();
  share();
  assert.deepEqual([...notesOf(yours).keys()], [other]);
  assert.equal(undo.undo(), null);
});

test('急に切れた人は、すぐにいなくなる', async () => {
  const [stays, goes] = [new Y.Doc(), new Y.Doc()];
  const seen = new Awareness(stays);
  const { socket } = await join_(stays);
  socket.on('message', (data: Buffer) => { if (data[0] === Kind.Presence) applyAwarenessUpdate(seen, new Uint8Array(data.subarray(1)), 'server'); });
  const other = new Awareness(goes);
  other.setLocalState({ name: '途中で消える人' });
  const leaving = await join_(goes);
  leaving.socket.send(pack(Kind.Presence, encodeAwarenessUpdate(other, [goes.clientID])));
  await until(() => seen.getStates().has(goes.clientID));
  leaving.socket.terminate();
  await until(() => !seen.getStates().has(goes.clientID));
  seen.destroy();
  other.destroy();
});

test('ほかのサイトからは、つながらない', async () => {
  await assert.rejects(join_(new Y.Doc(), room.port, 'https://evil.example'));
});

test('書きすぎと、壊れたデータは断り、寄せ書きは無事', async () => {
  const before = notesOf(room.doc).size;
  const greedy = new Y.Doc();
  const long = addNote(greedy, { name: 'x', x: 1, y: 1, color: 0 })!;
  textOf(greedy, long).insert(0, 'あ'.repeat(MAX.text + 1));
  const { socket } = await join_(greedy);
  const [code] = await once(socket, 'close');
  assert.equal(code, 1008);
  const broken = await join_(new Y.Doc());
  broken.socket.send(Buffer.from([Kind.Update, 255, 255, 255, 255, 255, 255]));
  await once(broken.socket, 'close');
  assert.equal(notesOf(room.doc).size, before);
});
