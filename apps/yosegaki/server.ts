#!/usr/bin/env node
// 寄せ書きのサーバー。使い方: node apps/yosegaki/server.ts を動かして、表示された URL を何人かで開く
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { WebSocketServer, WebSocket } from 'ws';
import * as Y from 'yjs';
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import { Kind, MAX, notesOf, pack } from './room.ts';

const here = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const LIMIT = 256 * 1024;

export async function start({ port = 0, host = '127.0.0.1', file = here('saved.bin') as string | null } = {}): Promise<{ server: Server; port: number; doc: Y.Doc; close(): Promise<void> }> {
  const doc = new Y.Doc();
  if (file && existsSync(file)) Y.applyUpdate(doc, readFileSync(file));

  const { outputFiles } = await build({ entryPoints: [here('client.ts')], bundle: true, format: 'esm', target: 'es2022', minify: true, write: false });
  const pages: Record<string, [string, string | Uint8Array]> = {
    '/': ['text/html; charset=utf-8', readFileSync(here('index.html'))],
    '/client.js': ['text/javascript; charset=utf-8', outputFiles[0]!.contents],
  };
  const server = createServer((request, response) => {
    const page = pages[new URL(request.url ?? '/', 'http://localhost').pathname];
    if (!page || request.method !== 'GET') { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'content-type': page[0], 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" }).end(page[1]);
  });

  const sockets = new WebSocketServer({ server, path: '/room', maxPayload: LIMIT, verifyClient: ({ origin, req }: { origin: string; req: { headers: { host?: string } } }) => {
    // ほかのサイトのページからは、書き込ませない
    try { return new URL(origin).host === req.headers.host; } catch { return false; }
  } });
  const send = (socket: WebSocket, kind: number, body: Uint8Array) => { if (socket.readyState === WebSocket.OPEN) socket.send(pack(kind, body)); };
  const others = (from: unknown, kind: number, body: Uint8Array) => { for (const socket of sockets.clients) if (socket !== from) send(socket, kind, body); };

  let timer: NodeJS.Timeout | undefined;
  const save = () => {
    clearTimeout(timer); timer = undefined;
    if (!file) return;
    // 書いている途中で止まっても、前の寄せ書きが壊れないようにする
    writeFileSync(`${file}.new`, Y.encodeStateAsUpdate(doc));
    renameSync(`${file}.new`, file);
  };
  doc.on('update', (update: Uint8Array, origin: unknown) => { others(origin, Kind.Update, update); timer ??= setTimeout(save, 500); });

  // 誰がどの接続にいるか。急に切れたときも、いなくなったことをすぐ知らせる
  const presence = new Awareness(doc);
  presence.setLocalState(null);
  const owners = new Map<number, WebSocket>();
  presence.on('update', ({ added, updated, removed }: Record<'added' | 'updated' | 'removed', number[]>, origin: unknown) => {
    if (origin instanceof WebSocket) for (const id of added) owners.set(id, origin);
    for (const id of removed) owners.delete(id);
    others(origin, Kind.Presence, encodeAwarenessUpdate(presence, [...added, ...updated, ...removed]));
  });

  sockets.on('connection', (socket) => {
    socket.on('close', () => removeAwarenessStates(presence, [...owners].filter(([, owner]) => owner === socket).map(([id]) => id), 'closed'));
    socket.on('error', () => socket.terminate());
    // 先に相手の持っているものを聞く。切れている間に書いたものも、つながったら混ざる
    send(socket, Kind.Vector, Y.encodeStateVector(doc));
    if (presence.getStates().size > 0) send(socket, Kind.Presence, encodeAwarenessUpdate(presence, [...presence.getStates().keys()]));
    socket.on('message', (data: Buffer, binary) => {
      if (!binary || data.length < 1) return;
      const body = new Uint8Array(data.subarray(1));
      try {
        if (data[0] === Kind.Vector) send(socket, Kind.Update, Y.encodeStateAsUpdate(doc, body));
        else if (data[0] === Kind.Presence) applyAwarenessUpdate(presence, body, socket);
        else if (data[0] === Kind.Update) {
          // 決まりより多く書き込むものは、本体に混ぜる前に断る
          const trial = new Y.Doc();
          Y.applyUpdate(trial, Y.encodeStateAsUpdate(doc));
          Y.applyUpdate(trial, body);
          const notes = [...notesOf(trial).values()];
          const fits = notes.length <= MAX.notes && notes.every((note) => note instanceof Y.Map && String(note.get('text') ?? '').length <= MAX.text && String(note.get('name') ?? '').length <= MAX.name);
          trial.destroy();
          if (!fits) { socket.close(1008, '書ける量を超えました'); return; }
          Y.applyUpdate(doc, body, socket);
        }
      } catch { socket.close(1003, '読めませんでした'); }
    });
  });

  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  const address = server.address();
  return {
    server, doc, port: typeof address === 'object' && address ? address.port : port,
    async close() {
      if (timer) save();
      presence.destroy();
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST ?? '127.0.0.1';
  const room = await start({ port: Number(process.env.PORT ?? 14500), host });
  console.log(`http://localhost:${room.port}/ を開いてください`);
  if (!['127.0.0.1', 'localhost'].includes(host)) console.log('ほかのマシンからも開けます。URL を知っている人は、誰でも書けます');
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void room.close().then(() => process.exit(0)); });
}
