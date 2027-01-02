// 牌譜を見る画面。一覧から 1 つ選んで、卓の上で 1 手ずつ進める。
import { archived, type Hand, type Match } from './kifu.ts';
import { Mirror } from './online/view.ts';
import type { Miai } from './miai/client.ts';
import { miaiKnows } from './rules.ts';
import { study, type Advice, type Choice } from './miai/study.ts';
import { best, develop, project, type Frame } from './reel.ts';
import type { Result } from './game.ts';
import { $ } from './page.ts';
import { rankOf } from './score.ts';
import { WINDS } from './tiles.ts';

export interface Ground {
  /** 卓に見せる。result があれば、結果の形。last は、今切られた牌（なければ -1）。jump なら、牌を動かさずに、すぐその形にする */
  show(mirror: Mirror, result: Result | null, last: number, jump: boolean): void;
  /** 見るのを始めるとき（true）と、やめるとき */
  enter(on: boolean): void;
  peek(on: boolean): void;
  /** 見ている席から順の、名札。押すと、その席から見る */
  tags(names: string[], pick: (seat: number) => void): void;
  /** Miai を連れてくる。初めてなら、重みを読む */
  miai(seats: 3 | 4, part: (part: number) => void): Promise<Miai>;
  /** 手の名前と、牌の絵 */
  choice(choice: Choice): HTMLElement;
  /** 席の呼び名。0 番が自分 */
  places: Record<3 | 4, readonly string[]>;
}
const cell = (tag: string, body: string) => { const one = document.createElement(tag); one.textContent = body; return one; };
/** 1 局を、1 つの席から検討したもの。turns は、手ごとの、その席の何巡目か */
interface Notes { all: Map<number, Advice>; turns: number[]; done: boolean }
const placeOf = ({ next, spin }: Match) => next!.over ? `${rankOf(next!.scores, spin).indexOf(0) + 1} 位` : '途中';
const roundOf = ({ mark }: Hand, seats: number) => `${WINDS[Math.floor(mark.round / seats)]}${mark.round % seats + 1}局`;
const roundCells = (hand: Hand, seats: number) => [`${roundOf(hand, seats)} `, cell('small', hand.mark.honba ? `${hand.mark.honba}本場` : '')];

const list = (rows: { cells: HTMLElement[]; pick: (() => void) | null }[]) => $('shelf-list').replaceChildren(...rows.map(({ cells, pick }) => {
  const [item, row] = [document.createElement('li'), document.createElement('button')];
  row.type = 'button';
  row.disabled = !pick;
  row.onclick = pick;
  row.append(...cells);
  item.append(row);
  return item;
}));
/** 押すと 1 回、押したままなら、離すまで続ける */
function hold(id: string, act: (held: boolean) => void) {
  const button = $<HTMLButtonElement>(id);
  let [timer, held] = [0, false];
  const stop = () => clearTimeout(timer);
  const again = () => { held = true; act(true); if (!button.disabled) timer = window.setTimeout(again, 130); };
  button.onpointerdown = () => { stop(); held = false; timer = window.setTimeout(again, 400); };
  button.onpointerup = button.onpointerleave = button.onpointercancel = stop;
  button.oncontextmenu = (event) => event.preventDefault();
  button.onclick = () => { if (!held) act(false); held = false; };
}

export class Viewer {
  #ground: Ground;
  #match: Match | null = null;
  #mirror: Mirror | null = null;
  #frames: Frame[] = [];
  #hand = 0;
  #at = 0;
  #seat = 0;
  #peek = false;
  /** 卓を、牌譜のために借りているか */
  #entered = false;
  /** 検討しているか。覚えておくのは、局と席ごと */
  #study = false;
  #advice = new Map<string, Notes>();
  #thinking = 0;
  /** 対局ごとの、自分のいちばん高いあがり。1 度調べたら、覚えておく */
  #prizes = new Map<string, { title: string; points: number } | null>();
  /** 局を読んでいるあいだに、ほかの局を選んだら、古いほうは捨てる */
  #job = 0;
  #done: () => void = () => {};

  constructor(ground: Ground) {
    this.#ground = ground;
    $('shelf-back').onclick = () => { if (this.#match) this.#list(); else { $('shelf').hidden = true; this.#done(); } };
    $('reel-hand').onclick = () => void this.#rounds();
    $('reel-prev-hand').onclick = () => void this.#load(this.#hand - 1, 0);
    $('reel-next-hand').onclick = () => void this.#load(this.#hand + 1, 0);
    $('reel-bar').oninput = () => this.#go(Number($<HTMLInputElement>('reel-bar').value));
    for (const [name, way] of [['prev', -1], ['next', 1]] as const) {
      hold(`reel-${name}`, (held) => this.#step(way, held));
      hold(`reel-${name}-turn`, (held) => this.#turn(way, held));
    }
    // 卓の右を押すと進み、左を押すと戻る
    $('table').addEventListener('click', ({ clientX }) => { if (this.#viewing) this.#step(clientX < innerWidth / 3 ? -1 : 1); });
    $('reel-study').onclick = () => { this.#study = !this.#study; void this.#think(); };
    $('reel-off').onclick = () => this.#unfold($('reel-doubts').hidden !== false);
    $('reel-peek').onclick = () => { this.#peek = !this.#peek; $('reel-peek').setAttribute('aria-pressed', String(this.#peek)); ground.peek(this.#peek); this.#draw(true); };
    document.addEventListener('keydown', (event) => {
      if (!this.#viewing || event.target instanceof HTMLInputElement) return;
      const way = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[event.key] as 1 | -1 | undefined;
      if (!way) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') this.#step(way); else this.#turn(way);
      event.preventDefault();
    });
  }

  /** 一覧を開く。戻るを押すまで待つ */
  open(): Promise<void> { this.#list(); return new Promise((resolve) => { this.#done = resolve; }); }

  get #viewing() { return !$('reel').hidden; }
  #shelf(title: string) {
    this.#job++;
    this.#study = false;
    void this.#think();
    $('reel').hidden = true;
    $('shelf').hidden = false;
    $('shelf').querySelector('h2')!.textContent = title;
  }
  #list() {
    if (this.#entered) this.#ground.enter(this.#entered = false);
    this.#match = null;
    this.#shelf('牌譜');
    const matches = archived();
    const prizes = matches.map(() => cell('span', ''));
    void this.#praise(matches, prizes);
    list(matches.map((match, i) => {
      const { seats, winds, at } = match;
      const when = new Date(at);
      const two = (n: number) => String(n).padStart(2, '0');
      return { cells: [
        cell('b', placeOf(match)), cell('span', match.next!.scores[0]!.toLocaleString('ja-JP')),
        prizes[i]!, cell('small', `${seats} 人 ${winds === 1 ? '東風' : '半荘'}\n${when.getMonth() + 1}/${when.getDate()} ${two(when.getHours())}:${two(when.getMinutes())}`),
      ], pick: () => this.#start(match) };
    }));
  }

  /** 自分の大きなあがりを、上の対局から順に書き足す */
  async #praise(matches: Match[], cells: HTMLElement[]) {
    const job = this.#job;
    for (const [i, match] of matches.entries()) {
      let prize = this.#prizes.get(match.id);
      if (prize === undefined) {
        // 50 回分あっても、画面が止まらないように
        await new Promise((resolve) => setTimeout(resolve));
        this.#prizes.set(match.id, prize = await best(match));
      }
      if (job !== this.#job) return;
      if (prize) cells[i]!.textContent = `${prize.title} ${prize.points.toLocaleString('ja-JP')}`;
    }
  }

  #start(match: Match) {
    this.#match = match;
    this.#advice.clear();
    $('reel-study').hidden = !miaiKnows(match.rules);
    this.#seat = 0;
    this.#mirror = new Mirror(match.seats);
    void this.#rounds();
  }
  /** 局の一覧。だれがあがって、自分の点がどう動いたかを見て選ぶ */
  async #rounds() {
    const match = this.#match!;
    this.#shelf(`${placeOf(match)}　${match.next!.scores[0]!.toLocaleString('ja-JP')}`);
    const job = this.#job;
    const ends = await Promise.all(match.hands.map((hand) => develop(match, hand).then(({ result }) => result, (error: unknown) => { console.warn(error); return null; })));
    if (job !== this.#job) return;
    list(ends.map((result, i) => {
      const delta = result?.deltas[0] ?? 0;
      const moved = cell('span', `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${Math.abs(delta).toLocaleString('ja-JP')}`);
      const won = cell('span', result ? this.#tell(result, 0).join('　') : '開けません');
      won.className = result?.winners.some(({ player }) => !player) ? '' : 'dim';
      const round = cell('b', '');
      round.append(...roundCells(match.hands[i]!, match.seats));
      return { cells: [round, won, moved], pick: result && (() => this.#open(i)) };
    }));
  }
  #open(hand: number) {
    $('shelf').hidden = true;
    $('reel').hidden = false;
    if (!this.#entered) this.#ground.enter(this.#entered = true);
    this.#ground.peek(this.#peek);
    void this.#load(hand, 0);
  }
  /** あがった人ごとに、ひとこと。だれもいなければ、流局など */
  #tell({ winners, title }: Result, seat: number) {
    const { seats } = this.#match!;
    return winners.length ? winners.map(({ player, points }) => `${this.#name((player + seat) % seats)} ${title} ${points.toLocaleString('ja-JP')}`) : [title];
  }
  async #load(hand: number, at: number) {
    const [match, job] = [this.#match!, ++this.#job];
    const found = await develop(match, match.hands[hand]!).catch((error: unknown) => { console.warn(error); return null; });
    if (job !== this.#job) return;
    this.#hand = hand;
    $('reel-hand').querySelector('span')!.replaceChildren(...roundCells(match.hands[hand]!, match.seats));
    $<HTMLButtonElement>('reel-prev-hand').disabled = !hand;
    $<HTMLButtonElement>('reel-next-hand').disabled = hand === match.hands.length - 1;
    this.#frames = found?.frames ?? [];
    this.#trouble(found ? '' : 'この局は開けません');
    $<HTMLInputElement>('reel-bar').max = String(Math.max(0, this.#frames.length - 1));
    this.#go(at < 0 ? this.#frames.length - 1 : at, true);
    void this.#think();
  }
  #trouble(text: string) { $('reel-trouble').textContent = text; }

  get #notes() { return this.#advice.get(`${this.#hand} ${this.#seat}`); }
  #offs() { return this.#study ? [...this.#notes?.all ?? []].flatMap(([at, { off }]) => off ? [at] : []) : []; }
  /** 今の席から、全部の局を Miai に考えてもらう。今の局から始めて、わかった分から見せる */
  async #think() {
    const job = ++this.#thinking;
    const [match, seat, now, bar] = [this.#match, this.#seat, this.#hand, $<HTMLProgressElement>('reel-load')];
    $('reel-study').setAttribute('aria-pressed', String(this.#study));
    $('reel').classList.toggle('study', this.#study);
    bar.hidden = true;
    this.#mark();
    this.#doubts();
    if (!this.#study || !match) return;
    const hands = [...match.hands.keys()].filter((hand) => !this.#advice.get(`${hand} ${seat}`)?.done).sort((a, b) => Number(b === now) - Number(a === now) || a - b);
    if (!hands.length) return;
    const mine = (hand: number) => hand === now;
    bar.value = 0;
    bar.hidden = !mine(hands[0]!);
    this.#trouble('');
    try {
      const miai = await this.#ground.miai(match.seats, (part) => { if (job === this.#thinking) bar.value = part; });
      for (const hand of hands) {
        const found = await develop(match, match.hands[hand]!).catch(() => null);
        if (job !== this.#thinking) return;
        if (!found) continue;
        await miai.study(match.winds === 1, match.seats);
        const notes: Notes = { all: new Map(), turns: found.frames.map(({ event }, at) => found.frames.slice(0, at).filter((one) => one.event.type === 'discard' && one.event.player === seat).length + Number(event.type !== 'result')), done: false };
        this.#advice.set(`${hand} ${seat}`, notes);
        await study(found.trail, seat, miai.weigh, (at, advice, part) => {
          if (job !== this.#thinking) return false;
          if (mine(hand)) bar.value = part;
          if (advice) { notes.all.set(at, advice); if (mine(hand) && (advice.off || at === this.#at)) this.#mark(); if (advice.off) this.#doubts(); }
          if (at < 0) { notes.done = true; if (mine(hand)) bar.hidden = true; this.#doubts(); }
          return true;
        });
        if (job !== this.#thinking) return;
      }
    } catch (error) {
      if (job !== this.#thinking) return;
      console.warn(error);
      this.#study = false;
      this.#trouble('Miai を読めません');
      void this.#think();
    }
  }
  /** 疑問手の一覧。まだ考えている局があるあいだは、下に進み具合を出す */
  #doubts() {
    const match = this.#match;
    const notes = match?.hands.map((_, hand) => this.#advice.get(`${hand} ${this.#seat}`)) ?? [];
    const rows = this.#study ? notes.flatMap((one, hand) => [...one?.all ?? []].filter(([, { off }]) => off).sort(([a], [b]) => a - b).map(([at, { choices }]) => {
      const row = document.createElement('button');
      row.type = 'button';
      const [best, mine] = [choices[0]!, choices.find((choice) => choice.mine)!];
      const box = this.#ground.choice(mine);
      box.classList.add('off');
      row.append(cell('b', roundOf(match!.hands[hand]!, match!.seats)), cell('small', `${one!.turns[at]} 巡目`), this.#ground.choice(best), box);
      row.onclick = () => { this.#unfold(false); if (hand === this.#hand) this.#go(at, true); else void this.#load(hand, at); };
      const item = document.createElement('li');
      item.append(row);
      return item;
    })) : [];
    // 増えていなければ、作り直さない。押している途中の行を、差し替えないため
    const list = $('reel-doubts').querySelector('ol')!;
    if (list.textContent !== rows.map(({ textContent }) => textContent).join('')) list.replaceChildren(...rows);
    const rest = $('reel-doubts').querySelector('progress')!;
    rest.value = notes.filter((one) => one?.done).length / Math.max(1, notes.length);
    rest.hidden = rest.value === 1;
    $('reel-off').hidden = !this.#study;
    $('reel-off').querySelector('b')!.textContent = String(rows.length);
    $<HTMLButtonElement>('reel-off').disabled = !rows.length;
    if (!rows.length) this.#unfold(false);
  }
  #unfold(on: boolean) { $('reel-doubts').hidden = !on; $('reel-off').setAttribute('aria-expanded', String(on)); }
  /** 今の手の考えと、つまみの上の印 */
  #mark() {
    const advice = this.#study ? this.#notes?.all.get(this.#at) : undefined;
    $('reel-advice').replaceChildren(...(advice?.choices ?? []).map((one) => { const box = this.#ground.choice(one); box.classList.toggle('off', one.mine && advice!.off); return box; }));
    const most = Math.max(1, this.#frames.length - 1);
    $('reel-ticks').replaceChildren(...this.#offs().map((at) => { const tick = document.createElement('i'); tick.style.left = `${at / most * 100}%`; return tick; }));
  }
  /** 局の端では、となりの局へ移る。押したままのときは、端で止まる */
  #step(way: 1 | -1, held = false) {
    const to = this.#at + way;
    if (to >= 0 && to < this.#frames.length) this.#go(to);
    else if (!held && this.#match!.hands[this.#hand + way]) void this.#load(this.#hand + way, way > 0 ? 0 : -1);
  }
  /** 見ている席が、次に切る牌を選ぶところへ。もうなければ、局の端へ */
  #turn(way: 1 | -1, held = false) {
    const last = this.#frames.length - 1;
    const edge = way > 0 ? last : 0;
    if (this.#at === edge) { this.#step(way, held); return; }
    let to = this.#at + way;
    while (to !== edge) { const { event } = this.#frames[to]!; if ((event.type === 'draw' || event.type === 'meld') && event.player === this.#seat) break; to += way; }
    this.#go(to);
  }
  #go(at: number, jump = false) {
    const far = Math.abs(at - this.#at) > 1;
    this.#at = Math.max(0, at);
    $<HTMLInputElement>('reel-bar').value = String(this.#at);
    const ends = { prev: !this.#at && !this.#hand, next: this.#at >= this.#frames.length - 1 && this.#hand === this.#match!.hands.length - 1 };
    for (const [name, end] of Object.entries(ends)) for (const id of [`reel-${name}`, `reel-${name}-turn`]) $<HTMLButtonElement>(id).disabled = end;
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
    if (result) $('reel-tale').replaceChildren(...this.#tell(result, this.#seat).flatMap((line, i) => {
      const yaku = result.winners[i]?.score.yaku.map(({ name }) => name).join('　');
      return [cell('b', line), ...yaku ? [cell('small', yaku)] : []];
    }));
    this.#ground.tags(Array.from({ length: seats }, (_, i) => this.#name((i + this.#seat) % seats)), (i) => { this.#seat = (i + this.#seat) % seats; this.#draw(true); void this.#think(); });
    this.#ground.show(mirror, result, event.type === 'discard' || event.type === 'north' ? event.tile : -1, jump);
  }
}
