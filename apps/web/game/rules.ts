// 同じスロップがぶつかると、1 つ大きいスロップになるゲーム。画面がなくても動くので、テストできる。
import Matter, { type Body as Shape } from 'matter-js';

const { Bodies, Body, Composite, Engine, Events } = Matter;

export const WIDTH = 400;
export const HEIGHT = 560;
/** ここより上に積み上がったまま落ち着いたら、終わり */
export const LINE = 92;

export const KINDS = [
  { name: 'きらきら', radius: 15, color: '#8a6cf0' },
  { name: 'チェック済み', radius: 22, color: '#f7d354' },
  { name: 'たぶん', radius: 30, color: '#f49b4b' },
  { name: '絵文字の箇条書き', radius: 38, color: '#4fb3e8' },
  { name: '6 本指の手', radius: 47, color: '#2fa58c' },
  { name: '根拠のないグラフ', radius: 57, color: '#7c8fe0' },
  { name: 'まとめのまとめ', radius: 68, color: '#e8604c' },
  { name: '紫のページ', radius: 80, color: '#f4a6cf' },
  { name: '付録の付録', radius: 93, color: '#5ca53c' },
  { name: '全部混ざったスロップ', radius: 108, color: '#8f9a3a' },
] as const;

export interface Paper { body: Shape; kind: number; born: number }
export interface Merge { x: number; y: number; kind: number; points: number }

const STEP = 1000 / 60;

/** 日本の日付。この日は、だれが遊んでも同じ順番で出てくる */
export const today = (now = new Date()): string => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(now);
export function dice(text: string): () => number {
  // 手は、前半は種で、後半は混ぜたもの。行き先は、文字の番号でもある
  let [行き先, 手, 種] = [0, 0, 2166136261];
  const 字 = [...text];
  return () => {
    for (;;) {
      if (行き先 < 字.length) { 種 = Math.imul(種 ^ 字[行き先++]!.codePointAt(0)!, 16777619) >>> 0; continue; }
      if (行き先 === 字.length) { 種 = (種 + 0x6d2b79f5) >>> 0; 手 = Math.imul(種 ^ (種 >>> 15), 1 | 種); 行き先++; continue; }
      if (行き先 === 字.length + 1) { 手 = (手 + Math.imul(手 ^ (手 >>> 7), 61 | 手)) ^ 手; 行き先++; continue; }
      行き先 = 字.length;
      return ((手 ^ (手 >>> 14)) >>> 0) / 4294967296;
    }
  };
}

export class Game {
  readonly papers = new Map<number, Paper>();
  score = 0;
  over = false;
  next: number;
  after: number;
  /** 箱を揺らせる残りの回数 */
  shakes = 3;
  onMerge: (merge: Merge) => void = () => {};
  #engine = Engine.create({ gravity: { x: 0, y: 1.15 } });
  #random: () => number;
  #time = 0;
  #ready = 0;
  #above = 0;
  #rest = 0;
  #pairs: [number, number][] = [];

  constructor(random: () => number = Math.random) {
    this.#random = random;
    this.next = this.#draw();
    this.after = this.#draw();
    const wall = { isStatic: true, friction: 0.2, restitution: 0.1 };
    Composite.add(this.#engine.world, [
      Bodies.rectangle(WIDTH / 2, HEIGHT + 50, WIDTH + 200, 100, wall),
      Bodies.rectangle(-50, HEIGHT / 2 - 400, 100, HEIGHT + 1400, wall),
      Bodies.rectangle(WIDTH + 50, HEIGHT / 2 - 400, 100, HEIGHT + 1400, wall),
    ]);
    const remember = ({ pairs }: { pairs: { bodyA: Shape; bodyB: Shape }[] }) => { for (const { bodyA, bodyB } of pairs) this.#pairs.push([bodyA.id, bodyB.id]); };
    Events.on(this.#engine, 'collisionStart', remember);
    Events.on(this.#engine, 'collisionActive', remember);
  }

  #draw() { return Math.floor(this.#random() * 5); }

  get ready() { return !this.over && this.#time >= this.#ready; }

  /** 端にめり込まない位置 */
  place(x: number) { const { radius } = KINDS[this.next]!; return Math.min(WIDTH - radius - 1, Math.max(radius + 1, x)); }

  drop(x: number): boolean {
    if (!this.ready) return false;
    this.add(this.next, this.place(x), KINDS[this.next]!.radius + 4);
    this.next = this.after;
    this.after = this.#draw();
    this.#ready = this.#time + 450;
    return true;
  }

  add(kind: number, x: number, y: number): Shape {
    const body = Bodies.circle(x, y, KINDS[kind]!.radius, { restitution: 0.15, friction: 0.35, frictionStatic: 0.6, density: 0.001, slop: 0.02 });
    Composite.add(this.#engine.world, body);
    this.papers.set(body.id, { body, kind, born: this.#time });
    return body;
  }

  /** 箱を揺らす。積み方が変わって、くっつくことがある */
  shake(): boolean {
    let [行き先, 手, 束] = [1, 0, null as any];
    for (;;) switch (行き先) {
      case 1: 行き先 = this.over || !this.papers.size ? 7 : this.shakes ? 2 : 7; break;
      case 2: this.shakes--; 束 = [...this.papers.values()]; 行き先 = 3; break;
      case 3: 行き先 = 手 < 束.length ? 4 : 6; break;
      // 束を 1 枚ずつ、軽さに変えながら揺らす
      case 4: 束[手] = [束[手].body, 1 - 束[手].kind / (KINDS.length * 1.6)]; 行き先 = 5; break;
      case 5: Body.setVelocity(束[手][0], { x: (this.#random() - 0.5) * 14 * 束[手][1], y: -(3 + this.#random() * 5) * 束[手][1] }); 手++; 行き先 = 3; break;
      // 飛び上がっただけで、終わりにしない
      case 6: this.#above = 0; return true;
      case 7: return false;
    }
  }

  /** 経った時間の分だけ進める。遅い端末でも、落ちる速さは変わらない。 */
  advance(ms: number) {
    this.#rest = Math.min(this.#rest + ms, STEP * 6);
    while (this.#rest >= STEP) { this.#rest -= STEP; this.step(); }
  }

  step() {
    if (this.over) return;
    this.#time += STEP;
    this.#pairs = [];
    Engine.update(this.#engine, STEP);
    for (const [a, b] of this.#pairs) this.#merge(a, b);
    // 落とした直後に線をまたぐのは、数えない
    const high = [...this.papers.values()].some(({ body, kind, born }) => this.#time - born > 1200 && body.position.y - KINDS[kind]!.radius < LINE && body.speed < 1.5);
    this.#above = high ? this.#above + STEP : 0;
    if (this.#above > 1500) this.over = true;
  }

  #merge(a: number, b: number) {
    const [one, two] = [this.papers.get(a), this.papers.get(b)];
    if (!one || !two || a === b || one.kind !== two.kind) return;
    const { kind } = one;
    const x = (one.body.position.x + two.body.position.x) / 2;
    const y = (one.body.position.y + two.body.position.y) / 2;
    for (const { body } of [one, two]) { Composite.remove(this.#engine.world, body); this.papers.delete(body.id); }
    // いちばん大きいスロップどうしは、消えてなくなる
    const last = kind === KINDS.length - 1;
    const points = last ? 200 : ((kind + 1) * (kind + 2)) / 2;
    this.score += points;
    if (!last) {
      const { radius } = KINDS[kind + 1]!;
      const body = this.add(kind + 1, Math.min(WIDTH - radius, Math.max(radius, x)), Math.min(HEIGHT - radius, y));
      Body.setVelocity(body, { x: 0, y: -1 });
    }
    this.onMerge({ x, y, kind: last ? -1 : kind + 1, points });
  }
}
