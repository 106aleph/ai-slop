// 寄せ書きの中身。サーバーとブラウザーの両方で使う。同時に書いても、Yjs が全員分を残す。
import * as Y from 'yjs';

export const COLORS = ['#1f2f6b', '#b3261e', '#17693f', '#7a3e9d', '#a35200'] as const;
export const MAX = { notes: 60, text: 200, name: 20 };
/** 1 通に何が入っているか。先頭の 1 バイトで見分ける */
export const Kind = { Update: 0, Presence: 1, Vector: 2 } as const;

export type Note = Y.Map<unknown>;
export const notesOf = (doc: Y.Doc) => doc.getMap<Note>('notes');

export function addNote(doc: Y.Doc, { name, x, y, color }: { name: string; x: number; y: number; color: number }): string | null {
  const notes = notesOf(doc);
  if (notes.size >= MAX.notes) return null;
  const id = `${doc.clientID}-${Date.now().toString(36)}-${notes.size}`;
  doc.transact(() => {
    const note: Note = new Y.Map();
    note.set('text', new Y.Text());
    note.set('name', name.slice(0, MAX.name));
    note.set('x', clamp(x));
    note.set('y', clamp(y));
    note.set('color', color);
    notes.set(id, note);
  });
  return id;
}

/** 自分が書いたことだけを、元に戻す。ほかの人が書いたものには触らない */
export const undoer = (doc: Y.Doc) => new Y.UndoManager(notesOf(doc), { trackedOrigins: new Set([null, 'typing']), captureTimeout: 600 });

export const clamp = (value: number) => Math.min(100, Math.max(0, Math.round(value * 10) / 10));

/** 変わったところだけを書き換える。全部を入れ替えると、同時に書いた人の文字が消える。 */
export function retype(text: Y.Text, next: string): void {
  const now = text.toString();
  if (now === next) return;
  let head = 0;
  while (head < now.length && head < next.length && now[head] === next[head]) head++;
  let tail = 0;
  while (tail < now.length - head && tail < next.length - head && now[now.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  const apply = () => {
    if (now.length - head - tail > 0) text.delete(head, now.length - head - tail);
    if (next.length - head - tail > 0) text.insert(head, next.slice(head, next.length - tail));
  };
  if (text.doc) text.doc.transact(apply, 'typing'); else apply();
}

export function pack(kind: number, body: Uint8Array): Uint8Array<ArrayBuffer> {
  const message = new Uint8Array(body.length + 1);
  message[0] = kind;
  message.set(body, 1);
  return message;
}
