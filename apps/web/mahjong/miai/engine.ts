// Mikiri（https://github.com/nanomena/mikiri、MIT License）を呼ぶところ。1 つの重みを、全部の席で分け合う。3 人用と 4 人用は、別の重み。
import type { Mjai } from './mjai.ts';
import type { Guess } from './study.ts';

export interface Mikiri {
  _malloc(size: number): number;
  _free(at: number): void;
  _mikiri_last_error(): number;
  _mikiri_model_load_bytes(at: number, size: number): number;
  _mikiri_session_create_v2(model: number, seat: number, eastOnly: number, bot: number, top: number): number;
  _mikiri_session_destroy(session: number): void;
  _mikiri_session_feed_json(session: number, json: number, outcome: number): number;
  UTF8ToString(at: number): string;
  stringToUTF8(text: string, at: number, size: number): void;
  lengthBytesUTF8(text: string): number;
  HEAPU8: Uint8Array;
}
/** 打ち方。Mikiri の mikiri.json にあるもの。A がトップ重視、B がバランス、C が逃げ（ラスよけ）。重みは同じ */
export type Bot = 'A' | 'B' | 'C';
interface Answer { acted: boolean; chosen_action: number; reply: Mjai | null; top_k: { action_id: number; prob: number; mjai: Mjai | null }[] }

export class Engine {
  #core: Mikiri;
  #model: number;
  #seats: number[] = [];
  constructor(core: Mikiri, weights: Uint8Array) {
    this.#core = core;
    const at = core._malloc(weights.byteLength);
    if (!at) throw new Error('メモリーが足りません');
    core.HEAPU8.set(weights, at);
    this.#model = core._mikiri_model_load_bytes(at, weights.byteLength);
    core._free(at);
    if (!this.#model) this.#fail();
  }
  #fail(): never { throw new Error(this.#core.UTF8ToString(this.#core._mikiri_last_error())); }
  #text<T>(text: string, work: (at: number) => T): T {
    const size = this.#core.lengthBytesUTF8(text) + 1;
    const at = this.#core._malloc(size);
    this.#core.stringToUTF8(text, at, size);
    try { return work(at); } finally { this.#core._free(at); }
  }
  /** 対局を始める。bots は席ごとの打ち方。top は、答えるときに、いくつめの手まで書くか */
  start(eastOnly: boolean, bots: readonly Bot[], top = 1) {
    for (const seat of this.#seats) this.#core._mikiri_session_destroy(seat);
    this.#seats = bots.map((bot, seat) => this.#text(bot, (at) => this.#core._mikiri_session_create_v2(this.#model, seat, Number(eastOnly), at, top)) || this.#fail());
    for (const seat of bots.keys()) this.feed(seat, [{ type: 'start_game' }]);
  }
  #show(seat: number, event: Mjai): Answer {
    const out = this.#text(JSON.stringify(event), (at) => this.#core._mikiri_session_feed_json(this.#seats[seat]!, at, 0));
    if (!out) this.#fail();
    return JSON.parse(this.#core.UTF8ToString(out)) as Answer;
  }
  /** 出来事を 1 つ見せて、考えた手を、選ぶ割合といっしょに返す。することがなければ null */
  weigh(seat: number, event: Mjai): Guess[] | null {
    const { acted, top_k } = this.#show(seat, event);
    return acted ? top_k.flatMap(({ mjai, prob }) => mjai ? [{ mjai, prob }] : []) : null;
  }
  /** 出来事を順に見せて、最後に決めた手を返す */
  feed(seat: number, events: Mjai[]): Mjai | null {
    let last: Mjai | null = null;
    for (const event of events) {
      const { acted, chosen_action, reply, top_k } = this.#show(seat, event);
      // 立直は「立直する」と「何を切る」が 1 つになった答えのほうを使う
      if (acted) last = top_k.find(({ action_id }) => action_id === chosen_action)?.mjai ?? reply ?? { type: 'none' };
    }
    return last;
  }
}
