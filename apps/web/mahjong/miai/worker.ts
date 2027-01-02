// Miai を動かす裏方。卓が止まらないように、別のスレッドで考える。docs/miai/worker.js になる。
import { Engine, type Bot, type Mikiri } from './engine.ts';
import type { Mjai } from './mjai.ts';
import type { Guess } from './study.ts';

declare const self: DedicatedWorkerGlobalScope & { Mikiri(): Promise<Mikiri> };
declare function importScripts(...urls: string[]): void;
export type Ask = { id: number } & ({ kind: 'load'; url: string; hash: string } | { kind: 'start'; eastOnly: boolean; bots: Bot[]; top?: number } | { kind: 'weigh'; seat: number; event: Mjai } | { kind: 'feed'; seat: number; events: Mjai[] });
export type Reply = { id: number; part: number } | { id: number; done: Mjai | Guess[] | null } | { id: number; error: string };

const SHELF = 'ai-slop-miai';
let engine: Engine | null = null;
const digest = async (bytes: Uint8Array<ArrayBuffer>) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** 重みを持ってくる。1 度読んだら、このブラウザーの中に取っておく。中身が違っていたら、使わない */
async function weights(url: string, hash: string, tell: (part: number) => void): Promise<Uint8Array> {
  const shelf = await caches.open(SHELF).catch(() => null);
  const kept = await shelf?.match(url);
  if (kept) { const bytes = new Uint8Array(await kept.arrayBuffer()); if (await digest(bytes) === hash) return bytes; await shelf!.delete(url); }
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`重みを読めませんでした（${response.status}）`);
  const size = Number(response.headers.get('content-length')) || 51_487_700;
  const parts: Uint8Array[] = [];
  let got = 0;
  const reader = response.body.getReader();
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; tell(Math.min(1, got / size)); }
  const bytes = new Uint8Array(got);
  let at = 0;
  for (const part of parts) { bytes.set(part, at); at += part.length; }
  if (await digest(bytes) !== hash) throw new Error('重みの中身が、決めたものと違います');
  // 同じ人数の、前の版は消す。入りきらなくても、遊べる
  const players = (one: string) => /-\dp-/.exec(one)?.[0];
  if (shelf) try { for (const old of await shelf.keys()) if (players(old.url) === players(url)) await shelf.delete(old); await shelf.put(url, new Response(bytes)); } catch { /* 次も読み直すだけ */ }
  return bytes;
}

self.onmessage = async ({ data }: MessageEvent<Ask>) => {
  const say = (reply: Reply) => self.postMessage(reply);
  try {
    if (data.kind === 'load') {
      importScripts('mikiri.js');
      const [core, bytes] = await Promise.all([self.Mikiri(), weights(data.url, data.hash, (part) => say({ id: data.id, part }))]);
      engine = new Engine(core, bytes);
    } else if (data.kind === 'start') engine!.start(data.eastOnly, data.bots, data.top);
    say({ id: data.id, done: data.kind === 'feed' ? engine!.feed(data.seat, data.events) : data.kind === 'weigh' ? engine!.weigh(data.seat, data.event) : null });
  } catch (error) { say({ id: data.id, error: error instanceof Error ? error.message : String(error) }); }
};
