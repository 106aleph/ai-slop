// 牌譜を見る画面。一覧から 1 つ選んで、卓の上で 1 手ずつ進める。
import { archived, type Hand, type Match } from './kifu.ts';
import { Mirror } from './online/view.ts';
import type { Miai } from './miai/client.ts';
import { miaiKnows } from './rules.ts';
import { study, type Advice, type Choice, type Trail } from './miai/study.ts';
import { develop, project, type Frame } from './reel.ts';
import type { Result } from './game.ts';
import { rankOf } from './score.ts';
import { WINDS } from './tiles.ts';

export interface Ground {
  /** 卓に見せる。result があれば、結果の形。jump なら、牌を動かさずに、すぐその形にする */
  show(mirror: Mirror, result: Result | null, jump: boolean): void;
  /** 見るのを始めるとき（true）と、やめるとき */
  enter(on: boolean): void;
  peek(on: boolean): void;
  /** 見ている席から順の、名札 */
  tags(names: (string | null)[]): void;
  /** Miai を連れてくる。初めてなら、重みを読む */
  miai(seats: 3 | 4, part: (part: number) => void): Promise<Miai>;
  /** 手の名前と、牌の絵 */
  choice(choice: Choice): HTMLElement;
  /** 席の呼び名。0 番が自分 */
  places: Record<3 | 4, readonly string[]>;
}
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cell = (tag: string, body: string) => { const one = document.createElement(tag); one.textContent = body; return one; };
const labelOf = ({ mark }: Hand, seats: number) => `${WINDS[Math.floor(mark.round / seats)]}${mark.round % seats + 1}局${mark.honba ? ` ${mark.honba}本場` : ''}`;

export class Viewer {
  #ground: Ground;
  #match: Match | null = null;
  #mirror: Mirror | null = null;
  #frames: Frame[] = [];
  #hand = 0;
  #at = 0;
  #seat = 0;
  #peek = false;
  #trail: Trail | null = null;
  /** 検討しているか。覚えておくのは、局と席ごと */
  #study = false;
  #advice = new Map<string, { all: Map<number, Advice>; done: boolean }>();
  #thinking = 0;
  /** 局を読んでいるあいだに、ほかの局を選んだら、古いほうは捨てる */
  #job = 0;
  #done: () => void = () => {};

  constructor(ground: Ground) {
    this.#ground = ground;
    $('shelf-back').onclick = () => { $('shelf').hidden = true; this.#done(); };
    $('reel-close').onclick = () => this.#list();
    $<HTMLSelectElement>('reel-hand').onchange = () => void this.#load(Number($<HTMLSelectElement>('reel-hand').value), 0);
    $('reel-bar').oninput = () => this.#go(Number($<HTMLInputElement>('reel-bar').value));
    $('reel-prev').onclick = () => this.#step(-1);
    $('reel-next').onclick = () => this.#step(1);
    $('reel-seat').onclick = () => { this.#seat = (this.#seat + 1) % this.#match!.seats; this.#draw(true); void this.#think(); };
    $('reel-study').onclick = () => { this.#study = !this.#study; void this.#think(); };
    $('reel-off').onclick = () => { const all = this.#offs(); this.#go(all.find((at) => at > this.#at) ?? all[0]!); };
    $('reel-peek').onclick = () => { this.#peek = !this.#peek; $('reel-peek').setAttribute('aria-pressed', String(this.#peek)); ground.peek(this.#peek); this.#draw(true); };
    document.addEventListener('keydown', (event) => {
      if (!this.#match || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { this.#step(event.key === 'ArrowLeft' ? -1 : 1); event.preventDefault(); }
    });
  }

  /** 一覧を開く。戻るを押すまで待つ */
  open(): Promise<void> { this.#list(); return new Promise((resolve) => { this.#done = resolve; }); }

  #list() {
    if (this.#match) this.#ground.enter(false);
    this.#job++;
    this.#study = false;
    void this.#think();
    this.#match = null;
    $('reel').hidden = true;
    $('shelf').hidden = false;
    $('shelf-list').replaceChildren(...archived().map((match) => {
      const row = document.createElement('button');
      row.type = 'button';
      const { seats, winds, spin, next, at } = match;
      const when = new Date(at);
      const two = (n: number) => String(n).padStart(2, '0');
      row.append(
        cell('b', next!.over ? `${rankOf(next!.scores, spin).indexOf(0) + 1} 位` : '途中'), cell('span', next!.scores[0]!.toLocaleString('ja-JP')),
        cell('small', `${seats} 人 ${winds === 1 ? '東風' : '半荘'}`), cell('small', `${when.getMonth() + 1}/${when.getDate()} ${two(when.getHours())}:${two(when.getMinutes())}`),
      );
      row.onclick = () => this.#start(match);
      const item = document.createElement('li');
      item.append(row);
      return item;
    }));
  }

  #start(match: Match) {
    this.#match = match;
    this.#advice.clear();
    $('reel-study').hidden = !miaiKnows(match.rules);
    this.#seat = 0;
    this.#mirror = new Mirror(match.seats);
    $('reel-hand').replaceChildren(...match.hands.map((hand, i) => { const one = document.createElement('option'); one.value = String(i); one.textContent = labelOf(hand, match.seats); return one; }));
    $('shelf').hidden = true;
    $('reel').hidden = false;
    this.#ground.enter(true);
    this.#ground.peek(this.#peek);
    void this.#load(0, 0);
  }
  async #load(hand: number, at: number) {
    const [match, job] = [this.#match!, ++this.#job];
    const found = await develop(match, match.hands[hand]!).catch((error: unknown) => { console.warn(error); return null; });
    if (job !== this.#job) return;
    this.#hand = hand;
    $<HTMLSelectElement>('reel-hand').value = String(hand);
    this.#frames = found?.frames ?? [];
    this.#trail = found?.trail ?? null;
    this.#trouble(found ? '' : 'この局は開けません');
    $<HTMLInputElement>('reel-bar').max = String(Math.max(0, this.#frames.length - 1));
    this.#go(at < 0 ? this.#frames.length - 1 : at, true);
    void this.#think();
  }
  #trouble(text: string) { $('reel-trouble').textContent = text; }

  get #notes() { return this.#advice.get(`${this.#hand} ${this.#seat}`); }
  #offs() { return this.#study ? [...this.#notes?.all ?? []].flatMap(([at, { off }]) => off ? [at] : []).sort((a, b) => a - b) : []; }
  /** 今の局を、今の席から、Miai に考えてもらう。わかった分から見せる */
  async #think() {
    const job = ++this.#thinking;
    const [match, trail, seat, key, bar] = [this.#match, this.#trail, this.#seat, `${this.#hand} ${this.#seat}`, $<HTMLProgressElement>('reel-load')];
    $('reel-study').setAttribute('aria-pressed', String(this.#study));
    $('reel').classList.toggle('study', this.#study);
    bar.hidden = true;
    this.#mark();
    if (!this.#study || !match || !trail || this.#notes?.done) return;
    bar.value = 0;
    bar.hidden = false;
    this.#trouble('');
    try {
      const miai = await this.#ground.miai(match.seats, (part) => { if (job === this.#thinking) bar.value = part; });
      if (job !== this.#thinking) return;
      await miai.study(match.winds === 1, match.seats);
      const notes = { all: new Map<number, Advice>(), done: false };
      this.#advice.set(key, notes);
      await study(trail, seat, miai.weigh, (at, advice, part) => {
        if (job !== this.#thinking) return false;
        bar.value = part;
        if (advice) { notes.all.set(at, advice); if (advice.off || at === this.#at) this.#mark(); }
        if (at < 0) { notes.done = true; bar.hidden = true; }
        return true;
      });
    } catch (error) {
      if (job !== this.#thinking) return;
      console.warn(error);
      this.#study = false;
      this.#trouble('Miai を読めません');
      void this.#think();
    }
  }
  /** 今の手の考えと、つまみの上の印 */
  #mark() {
    const advice = this.#study ? this.#notes?.all.get(this.#at) : undefined;
    $('reel-advice').replaceChildren(...(advice?.choices ?? []).map((one) => { const box = this.#ground.choice(one); box.classList.toggle('off', one.mine && advice!.off); return box; }));
    const offs = this.#offs();
    $('reel-off').hidden = !offs.length;
    const most = Math.max(1, this.#frames.length - 1);
    $('reel-ticks').replaceChildren(...offs.map((at) => { const tick = document.createElement('i'); tick.style.left = `${at / most * 100}%`; return tick; }));
  }
  /** 局の端では、となりの局へ移る */
  #step(way: 1 | -1) {
    const to = this.#at + way;
    if (to >= 0 && to < this.#frames.length) this.#go(to);
    else if (this.#match!.hands[this.#hand + way]) void this.#load(this.#hand + way, way > 0 ? 0 : -1);
  }
  #go(at: number, jump = false) {
    const far = Math.abs(at - this.#at) > 1;
    this.#at = Math.max(0, at);
    $<HTMLInputElement>('reel-bar').value = String(this.#at);
    $<HTMLButtonElement>('reel-prev').disabled = !this.#at && !this.#hand;
    $<HTMLButtonElement>('reel-next').disabled = this.#at >= this.#frames.length - 1 && this.#hand === this.#match!.hands.length - 1;
    this.#draw(jump || far);
  }
  #name(seat: number) { const { seats, names } = this.#match!; return (seat && names?.[seat]) || this.#ground.places[seats][seat]!; }
  #draw(jump: boolean) {
    const [frame, mirror, { seats }] = [this.#frames[this.#at], this.#mirror!, this.#match!];
    $('reel-tale').textContent = '';
    this.#mark();
    if (!frame) return;
    const event = project(mirror, frame, this.#seat);
    const result = event.type === 'result' ? event.result : null;
    if (result) $('reel-tale').textContent = result.winners.map(({ player, points }) => `${this.#name((player + this.#seat) % seats)} ${result.title} ${points.toLocaleString('ja-JP')}`).join('　') || result.title;
    // 自分の席から見ていて、友だちもいなければ、だれの席かは見れば分かる
    this.#ground.tags(Array.from({ length: seats }, (_, i) => { const seat = (i + this.#seat) % seats; return i && (this.#seat || this.#match!.names?.[seat]) ? this.#name(seat) : null; }));
    this.#ground.show(mirror, result, jump);
  }
}
