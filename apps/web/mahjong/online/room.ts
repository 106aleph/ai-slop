// 合言葉の部屋。最初に来た人が卓を持ち、あとから来た人は、その卓につく。卓を進めるのは、卓を持つ人の画面だけ。
import type { Brain, Call, CallOptions, Game, Happening, Result, Turn, TurnOptions } from '../game.ts';
import { relay, type Connect, type Net } from './mqtt.ts';
import { between, idOf, open, roomOf, seal, type Me } from './secret.ts';
import { askOf, readCall, readTurn, tellOf, viewOf, type Ask, type View } from './view.ts';

/** 卓を持つ人から届くもの。番号の順に、1 つも抜かさず渡る */
export type Item =
  | { kind: 'members'; names: (string | null)[]; gone: boolean[]; you: number; playing: boolean }
  | { kind: 'sync'; view: View }
  | { kind: 'event'; event: Happening; view: View }
  | { kind: 'ask'; q: number; ask: Ask }
  | { kind: 'drop'; q: number };
/** 部屋で起きたこと */
export type News =
  | { type: 'host' | 'guest' | 'full' | 'closed' | 'lost' | 'back' }
  | { type: 'members'; names: (string | null)[]; gone: boolean[] }
  | { type: 'item'; item: Item };

type Loud = { type: 'who' } | { type: 'join'; pub: string; name: string; visit: string } | { type: 'host'; pub: string; playing: boolean; guests: number };
type Quiet = { type: 'mail'; from: number; fresh: boolean; items: Item[] } | { type: 'beat'; last: number } | { type: 'full' } | { type: 'closed' } | { type: 'here'; have: number; answer?: { q: number; answer: unknown } } | { type: 'bye' };

interface Guest { pub: string; /** 画面を開き直すと変わる */ visit: string; id: string; key: CryptoKey; name: string; seat: number; seen: number; gone: boolean; /** まだ受け取ったと聞いていないもの。先頭の番号が from */ log: Item[]; from: number; fresh: boolean; sent: number }
interface Pending { q: number; guest: Guest; ask: Ask; done(answer: unknown): void; until: number }

const LONG_NAME = 8;
export const nameFor = (text: unknown) => [...String(text ?? '').normalize('NFKC').replace(/[\p{C}\p{Z}]/gu, '')].slice(0, LONG_NAME).join('') || '友だち';
/** 時間。1 拍が 1 秒で、テストでは縮める */
const TIMES = { seek: 4, beat: 4, call: 3, gone: 20, lost: 15, closed: 180, answer: 150 };

export class Room {
  role: 'seek' | 'host' | 'guest' = 'seek';
  playing = false;
  readonly seats: number;
  #me: Me;
  #name: string;
  #tell: (news: News) => void;
  #net: Net;
  #topic: string;
  #key: CryptoKey;
  #second: number;
  #clock: ReturnType<typeof setInterval>;
  #beats = 0;
  #over = false;
  /** 届いた順に開ける */
  #line: Promise<void> = Promise.resolve();
  #known = new Set<string>();
  readonly #visit = crypto.randomUUID();
  // 卓を持つ人
  #guests: Guest[] = [];
  #pending: Pending[] = [];
  #q = 0;
  #game: Game | null = null;
  #result: Result | null = null;
  #ended = false;
  // 卓につく人
  #host: { pub: string; id: string; key: CryptoKey } | null = null;
  #have = -1;
  #early = new Map<number, Item>();
  #answer: { q: number; answer: unknown } | undefined;
  #heard = 0;
  #asked = -99;
  #away = false;
  #seeking = 0;

  private constructor(me: Me, name: string, seats: number, place: { topic: string; key: CryptoKey }, tell: (news: News) => void, connect: Connect, second: number) {
    this.#me = me;
    this.#name = nameFor(name);
    this.seats = seats;
    this.#topic = place.topic;
    this.#key = place.key;
    this.#tell = tell;
    this.#second = second;
    this.#net = connect([`${this.#topic}/all`, `${this.#topic}/${me.id}/+`], (topic, data) => { this.#line = this.#line.then(() => this.#hear(topic, data)).catch(() => {}); });
    this.#clock = setInterval(() => this.#tick(), second);
  }
  static async enter(word: string, name: string, me: Me, seats: number, tell: (news: News) => void, connect: Connect = relay, second = 1000) {
    return new Room(me, name, seats, await roomOf(word), tell, connect, second);
  }

  get up() { return this.#net.up; }
  async #shout(loud: Loud) { const topic = `${this.#topic}/all`; this.#net.send(topic, await seal(this.#key, topic, loud)); }
  async #whisper(to: { id: string; key: CryptoKey }, quiet: Quiet) { const topic = `${this.#topic}/${to.id}/${this.#me.id}`; this.#net.send(topic, await seal(to.key, topic, quiet)); }

  async #hear(topic: string, data: Uint8Array) {
    if (this.#over || !topic.startsWith(`${this.#topic}/`)) return;
    // 2 つの中継から同じものが届くので、1 回だけ読む
    const mark = String(data.slice(0, 12));
    if (this.#known.has(mark)) return;
    this.#known.add(mark);
    if (this.#known.size > 2000) this.#known = new Set([...this.#known].slice(-1000));
    const [to, from = ''] = topic.slice(this.#topic.length + 1).split('/');
    if (to === 'all') {
      const loud = await open(this.#key, topic, data) as Loud | null;
      if (loud && !('pub' in loud && loud.pub === this.#me.pub)) await this.#loud(loud);
      return;
    }
    const other = this.role === 'host' ? this.#guests.find(({ id }) => id === from) : this.#host?.id === from ? this.#host : null;
    const quiet = other && await open(other.key, topic, data) as Quiet | null;
    if (!quiet) return;
    if (this.role === 'host') this.#fromGuest(other as Guest, quiet); else this.#fromHost(quiet);
  }

  async #loud(loud: Loud) {
    if (loud.type === 'who' && this.role === 'host') await this.#call();
    if (loud.type === 'join' && this.role === 'host') await this.#welcome(loud.pub, nameFor(loud.name), loud.visit);
    // ついていた卓の人が、ほかの卓についた。自分も、つき直す
    if (loud.type === 'join' && this.role === 'guest' && loud.pub === this.#host?.pub) { this.role = 'seek'; this.#host = null; this.#seeking = 0; }
    if (loud.type !== 'host' || typeof loud.pub !== 'string') return;
    // 卓が 2 つできたら、人の多いほうを残す。同じなら、番号の小さいほう
    const more = (Number(loud.guests) || 0) - this.#guests.length;
    if (this.role === 'host' && !this.playing && (loud.playing || more > 0 || (more === 0 && loud.pub < this.#me.pub))) {
      await Promise.all(this.#guests.map((guest) => this.#whisper(guest, { type: 'bye' })));
      this.#guests = [];
      this.role = 'seek';
    }
    // 切れているあいだに席がなくなっていても、声が聞こえたら、つき直す
    const back = this.role === 'guest' && this.#away;
    if (this.role !== 'seek' && !back) return;
    if (this.#host?.pub !== loud.pub) { this.#host = { pub: loud.pub, id: await idOf(loud.pub), key: await between(this.#me, loud.pub) }; this.#have = -1; this.#early.clear(); }
    this.#seeking = 0;
    await this.#shout({ type: 'join', pub: this.#me.pub, name: this.#name, visit: this.#visit });
  }
  #call() { return this.#shout({ type: 'host', pub: this.#me.pub, playing: this.playing, guests: this.#guests.length }); }

  #tick() {
    if (this.#over) return;
    this.#beats++;
    if (this.role === 'seek') {
      if (!this.#net.up) return;
      // 誰もいなければ、自分が卓を出す
      if (!this.#host && ++this.#seeking > TIMES.seek) { this.role = 'host'; this.#tell({ type: 'host' }); this.#members(); void this.#call(); } else if (!this.#host) void this.#shout({ type: 'who' });
      else if (++this.#seeking > TIMES.gone) { this.#host = null; this.#seeking = 0; }
      return;
    }
    if (this.role === 'guest') {
      if (this.#beats % TIMES.beat === 0) this.#here();
      const quiet = this.#beats - this.#heard;
      if (quiet > TIMES.closed) this.#end('closed');
      else if (quiet > TIMES.lost && !this.#away) { this.#away = true; this.#tell({ type: 'lost' }); }
      return;
    }
    if (this.#beats % (this.playing ? TIMES.call * 3 : TIMES.call) === 0) void this.#call();
    // 自分の線が切れているあいだは、ほかの人がいなくなったことにしない
    if (!this.#net.up) { for (const guest of this.#guests) guest.seen = Math.max(guest.seen, this.#beats - TIMES.gone / 2); if (!this.#away) { this.#away = true; this.#tell({ type: 'lost' }); } } else if (this.#away) { this.#away = false; this.#tell({ type: 'back' }); }
    for (const guest of this.#guests) {
      if (!guest.gone && this.#beats - guest.seen > TIMES.gone) this.#left(guest);
      if (this.#beats % TIMES.beat === 0 && !guest.gone) void this.#whisper(guest, { type: 'beat', last: guest.from + guest.log.length - 1 });
    }
    for (const one of [...this.#pending]) if (this.#beats > one.until) { this.#settle(one, null); this.#post(one.guest, { kind: 'drop', q: one.q }); }
  }

  // ---- 卓を持つ人 ----
  /** 席ごとの名前。誰もいない席は null */
  get names(): (string | null)[] { return Array.from({ length: this.seats }, (_, seat) => seat ? this.#guests.find((guest) => guest.seat === seat)?.name ?? null : this.#name); }
  get #absent() { return this.names.map((_, seat) => Boolean(this.#guests.find((guest) => guest.seat === seat)?.gone)); }
  #roster(you: number): Item { return { kind: 'members', names: this.names, gone: this.#absent, you, playing: this.playing }; }
  #members() {
    for (const guest of this.#guests) if (!guest.gone) this.#post(guest, this.#roster(guest.seat));
    this.#tell({ type: 'members', names: this.names, gone: this.#absent });
  }
  async #welcome(pub: string, name: string, visit: string) {
    let guest = this.#guests.find((one) => one.pub === pub);
    if (!guest) {
      const key = await between(this.#me, pub);
      const id = await idOf(pub);
      // 空いている席。なければ、いなくなった人の席
      const free = Array.from({ length: this.seats - 1 }, (_, i) => i + 1).find((seat) => !this.#guests.some((one) => one.seat === seat));
      const left = free === undefined ? this.#guests.find(({ gone }) => gone) : undefined;
      const seat = free ?? left?.seat;
      if (seat === undefined) { await this.#whisper({ id, key }, { type: 'full' }); return; }
      if (left) { this.#forget(left); this.#guests = this.#guests.filter((one) => one !== left); }
      guest = { pub, visit, id, key, name, seat, seen: this.#beats, gone: false, log: [], /* 同じ人がつき直しても、前の番号より必ず大きい */ from: Date.now(), fresh: true, sent: -99 };
      this.#guests.push(guest);
    } else if (!guest.gone && guest.visit === visit) {
      // 遅れて届いた、同じ人の声。送り直すだけで、はじめからにはしない
      if (guest.fresh && this.#beats - guest.sent >= 2) this.#mail(guest, guest.from);
      return;
    }
    guest.visit = visit;
    this.#restart(guest, name);
    this.#members();
  }
  /** はじめから送り直す。今の卓と、答えを待っているものを、もう一度 */
  #restart(guest: Guest, name = guest.name) {
    Object.assign(guest, { name, gone: false, seen: this.#beats, from: guest.from + guest.log.length, log: [], fresh: true });
    this.#post(guest, this.#roster(guest.seat));
    // 終局を見逃した人には、終局を送る
    if (this.playing && this.#game && this.#ended) this.#post(guest, { kind: 'event', event: { type: 'end' }, view: viewOf(this.#game, guest.seat, null) });
    else if (this.playing && this.#game?.players.length) this.#post(guest, { kind: 'sync', view: viewOf(this.#game, guest.seat, this.#result) });
    for (const one of this.#pending) if (one.guest === guest) this.#post(guest, { kind: 'ask', q: one.q, ask: askOf(this.#game!, one.ask) });
  }
  #post(guest: Guest, item: Item) {
    if (guest.gone) return;
    guest.log.push(item);
    this.#mail(guest, guest.from + guest.log.length - 1);
  }
  #mail(guest: Guest, from: number) {
    const items = guest.log.slice(from - guest.from, from - guest.from + 20);
    if (!items.length) return;
    guest.sent = this.#beats;
    void this.#whisper(guest, { type: 'mail', from, fresh: guest.fresh && from === guest.from, items });
  }
  #fromGuest(guest: Guest, quiet: Quiet) {
    if (quiet.type === 'bye') { if (!guest.gone) this.#left(guest); return; }
    if (quiet.type !== 'here' || !Number.isInteger(quiet.have)) return;
    guest.seen = this.#beats;
    if (guest.gone) { this.#restart(guest); this.#members(); return; }
    const last = guest.from + guest.log.length - 1;
    if (quiet.have >= guest.from && quiet.have <= last) { guest.log.splice(0, quiet.have - guest.from + 1); guest.from = quiet.have + 1; guest.fresh = false; }
    const found = quiet.answer && this.#pending.find(({ q, guest: who }) => q === quiet.answer!.q && who === guest);
    if (found) this.#settle(found, quiet.answer!.answer);
    if (guest.log.length && (this.#beats - guest.sent >= 1)) this.#mail(guest, guest.from);
  }
  #forget(guest: Guest) { for (const one of [...this.#pending]) if (one.guest === guest) this.#settle(one, null); }
  #left(guest: Guest) {
    guest.gone = true;
    this.#forget(guest);
    if (!this.playing) this.#guests = this.#guests.filter((one) => one !== guest);
    this.#members();
  }
  #settle(one: Pending, answer: unknown) { this.#pending = this.#pending.filter((other) => other !== one); one.done(answer); }

  /** 対局を始める。ここから、tell() で卓の出来事を配る */
  start() { this.playing = true; this.#game = null; this.#result = null; this.#ended = false; this.#members(); void this.#call(); }
  /** 対局が終わった。いなくなった人の席は、空ける */
  finish() { this.playing = false; this.#guests = this.#guests.filter(({ gone }) => !gone); this.#members(); void this.#call(); }
  tell(game: Game, event: Happening) {
    this.#game = game;
    this.#result = event.type === 'result' ? event.result : null;
    this.#ended = event.type === 'end';
    for (const guest of this.#guests) if (!guest.gone) this.#post(guest, { kind: 'event', event: tellOf(game, event), view: viewOf(game, guest.seat, this.#result) });
  }
  #ask(game: Game, seat: number, ask: Ask): Promise<unknown> {
    const guest = this.#guests.find((one) => one.seat === seat && !one.gone);
    if (!guest || this.#over) return Promise.resolve(null);
    return new Promise((done) => {
      const one: Pending = { q: ++this.#q, guest, ask, done, until: this.#beats + TIMES.answer };
      this.#pending.push(one);
      this.#post(guest, { kind: 'ask', q: one.q, ask: askOf(game, ask) });
    });
  }
  /** その席の打ち手。人がいなければ、代わりの AI が打つ */
  brain(other: Brain): Brain {
    return {
      turn: async (game, me, options: TurnOptions) => readTurn(game, await this.#ask(game, me, { kind: 'turn', options })) ?? other.turn(game, me, options),
      call: async (game, me, options: CallOptions) => readCall(game, await this.#ask(game, me, { kind: 'call', options })) ?? other.call(game, me, options),
    };
  }

  // ---- 卓につく人 ----
  #here() { this.#asked = this.#beats; if (this.#host) void this.#whisper(this.#host, { type: 'here', have: this.#have, ...(this.#answer ? { answer: this.#answer } : {}) }); }
  reply(q: number, answer: Turn | Call) { this.#answer = { q, answer }; this.#here(); }
  #fromHost(quiet: Quiet) {
    this.#heard = this.#beats;
    if (this.#away) { this.#away = false; this.#tell({ type: 'back' }); }
    if (quiet.type === 'full') this.#end('full');
    else if (quiet.type === 'closed') this.#end('closed');
    else if (quiet.type === 'bye') { this.role = 'seek'; this.#host = null; this.#seeking = 0; } else if (quiet.type === 'beat') { if (quiet.last > this.#have && this.#beats > this.#asked) this.#here(); } else if (quiet.type === 'mail') {
      if (this.role === 'seek') { this.role = 'guest'; this.#tell({ type: 'guest' }); }
      if (quiet.fresh && quiet.from > this.#have) { this.#have = quiet.from - 1; this.#early.clear(); }
      for (const [i, item] of quiet.items.entries()) if (quiet.from + i > this.#have) this.#early.set(quiet.from + i, item);
      for (let item = this.#early.get(this.#have + 1); item && !this.#over; item = this.#early.get(this.#have + 1)) { this.#early.delete(++this.#have); this.#tell({ type: 'item', item }); }
      // 抜けているところがあれば、すぐに頼む
      if (this.#early.size && this.#beats > this.#asked) this.#here();
    }
  }

  #end(type: 'full' | 'closed') { this.#stop(); this.#tell({ type }); }
  #stop() { this.#over = true; clearInterval(this.#clock); const net = this.#net; setTimeout(() => net.close(), this.#second); }
  /** 席を立つ。卓を持つ人が立つと、部屋もなくなる */
  leave() {
    if (this.#over) return;
    const last = this.role === 'host' ? this.#guests.map((guest) => this.#whisper(guest, { type: 'closed' })) : this.#host ? [this.#whisper(this.#host, { type: 'bye' })] : [];
    for (const one of [...this.#pending]) this.#settle(one, null);
    void Promise.allSettled(last);
    this.#stop();
  }
}
