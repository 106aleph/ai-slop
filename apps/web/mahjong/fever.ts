// 全自動のときの派手な演出。卓の上に 1 枚かぶせて描く。進行も点も変えない。
// 光は強く点滅させない。画面が白くなるのは、あいだを 1 秒あける。動きを減らす設定では、文字だけを出す。
import type { Result } from './game.ts';

export interface Ground {
  host: HTMLElement;
  /** 揺らしたり、寄せたりするもの */
  table: HTMLElement;
  front(seat: number): { x: number; y: number };
  sprite(tile: number): HTMLCanvasElement;
  still: boolean;
  sound(): AudioContext | null;
  wait(ms: number): Promise<unknown>;
  /** まだ全自動か。やめたら、途中でも切り上げる */
  live(): boolean;
}
interface Effect { born: number; life: number; draw(age: number, part: number): void }
interface Bit { x: number; y: number; vx: number; vy: number; turn: number; spin: number; size: number; color: string; sprite?: HTMLCanvasElement | undefined; born: number; life: number; fall: number }
type Paint = 'gold' | 'fire' | 'ice' | 'rainbow' | 'dead';

const SEATS = ['#ff3b6b', '#2fa8ff', '#33d17a', '#b06bff'];
const FONT = '"Hiragino Mincho ProN", "Yu Mincho", YuMincho, "Noto Serif JP", "Noto Serif CJK JP", serif';
const FACE = '"Hiragino Sans", "Yu Gothic", "BIZ UDPGothic", "Noto Sans JP", "Noto Sans CJK JP", sans-serif';
const PAINTS: Record<Paint, string[]> = {
  gold: ['#fffbd0', '#ffd93b', '#ff9500', '#fff2a8', '#d96a00'],
  fire: ['#fff3a0', '#ff9a1f', '#ff2d2d', '#ffb13b', '#b3001b'],
  ice: ['#ffffff', '#a8ecff', '#2fa8ff', '#d8f7ff', '#1456c0'],
  rainbow: ['#ff4d6d', '#ffb02e', '#fff04d', '#3ddc84', '#35b6ff', '#b06bff'],
  dead: ['#c8ced6', '#8a93a0', '#59616e'],
};
const LADDER = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31, 33, 36];
const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 4;
const clamp = (t: number) => Math.min(1, Math.max(0, t));
const any = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;

export const FULL = 100;
/** 脳汁。何にも使えない点と、たまると FEVER になるゲージ */
export class Juice {
  points = 0;
  gauge = 0;
  combo = 0;
  fever = false;
  /** FEVER に入ったら true */
  add(points: number, gauge: number): boolean {
    this.combo++;
    this.points += points * (this.fever ? 7 : 1) * (1 + Math.floor(this.combo / 10));
    if (this.fever) { this.gauge = Math.max(0, this.gauge - 4); if (!this.gauge) this.fever = false; return false; }
    this.gauge = Math.min(FULL, this.gauge + gauge);
    if (this.gauge < FULL) return false;
    return this.fever = true;
  }
  /** 局が変わると、つながりは切れる。点は残る */
  next() { this.combo = 0; }
}

export class Fever {
  readonly juice = new Juice();
  #ground: Ground;
  #canvas = document.createElement('canvas');
  #pen = this.#canvas.getContext('2d')!;
  #effects: Effect[] = [];
  #bits: Bit[] = [];
  #w = 0;
  #h = 0;
  #on = false;
  #frame = 0;
  #last = 0;
  #shake = 0;
  #shown = 0;
  #bump = 0;
  #flashed = -1e9;
  #focus: { seat: number; zoom: number } | null = null;
  #zoom = 1;
  #hot = 0;
  #hope = 0;
  /** 役の板を出しているあいだは、左上と右上の数字をしまう */
  #boarding = false;
  #out: GainNode | null = null;

  constructor(ground: Ground) {
    this.#ground = ground;
    this.#canvas.id = 'fever';
    this.#canvas.setAttribute('aria-hidden', 'true');
    this.#canvas.hidden = true;
    ground.host.append(this.#canvas);
  }

  set on(on: boolean) {
    if (on === this.#on) return;
    this.#on = on;
    this.#canvas.hidden = !on;
    if (on) { this.#last = performance.now(); this.#frame = requestAnimationFrame((time) => this.#draw(time)); return; }
    cancelAnimationFrame(this.#frame);
    this.#effects = [];
    this.#bits = [];
    this.#focus = null;
    this.#boarding = false;
    this.#zoom = 1;
    this.#shake = this.#hot = 0;
    this.#ground.table.style.transform = '';
  }
  get on() { return this.#on; }

  // ---- 場面 ----

  async deal(title: string, honba: number) {
    this.juice.next();
    this.#hot = this.#hope = 0;
    this.#cutin(title, 'gold', { sub: honba ? `${honba} 本場　まだ終わらない` : any(['牌が呼んでいる', '今日はツイている（たぶん）', '人間は見ているだけ', '考える前に、次が来る']), life: 1500 });
    this.#sweep(200, 1400, 0.5, 0.16);
    this.#drum(0.55);
    await this.#ground.wait(500);
  }

  /** 1 枚切るたびに、音が上がって、牌のまわりで弾ける */
  discard(seat: number, tile: number) {
    const { x, y } = this.#ground.front(seat);
    const before = this.juice.points;
    const fever = this.juice.add(100, 3);
    const { combo } = this.juice;
    this.#blip(LADDER[combo % LADDER.length]!, 0.09, 'square', 0.05);
    this.#burst(x, y, 26 + Math.min(60, combo * 2), this.juice.fever ? PAINTS.rainbow : [SEATS[seat]!, '#fff7c2', '#ffd93b'], 420);
    this.#ring(x, y, SEATS[seat]!, 420);
    this.#float(`+${(this.juice.points - before).toLocaleString()}`, x, y - 26, this.juice.fever ? 'rainbow' : 'gold', 1.35);
    this.#bump = 1;
    this.#jolt(combo % 10 ? 5 : 20);
    if (combo % 10 === 0) { this.#float(`${combo} 連打!!`, this.#w / 2, this.#h * 0.3, 'fire', 1.9); this.#rain([this.#ground.sprite(tile)], 14); this.#chord([0, 7, 12], 0.35); }
    if (fever) this.#fever();
  }

  async call(seat: number, word: string) {
    this.#cutin(word, seat % 2 ? 'ice' : 'fire', { seat, life: 900, tilt: -0.07 });
    this.#jolt(18);
    this.#boom(0.5);
    const { x, y } = this.#ground.front(seat);
    this.#burst(x, y, 60, [SEATS[seat]!, '#ffffff', '#ffd93b'], 520);
    if (this.juice.add(2000, 9)) this.#fever();
    await this.#ground.wait(560);
  }

  async riichi(seat: number, name: string) {
    this.#hot++;
    this.#dark(2300);
    this.#sweep(300, 2600, 0.7, 0.2);
    await this.#ground.wait(420);
    this.#flash();
    this.#bolt(seat);
    this.#beams(2000, [SEATS[seat]!, '#ffd93b']);
    this.#cutin('立直', 'gold', { sub: `${name}　${this.#hot > 1 ? `${this.#hot} 人目。もう止まらない` : '激アツ'}`, life: 1900, size: 1.5 });
    this.#jolt(34);
    this.#boom(0.9);
    this.#siren();
    // 一索の群れが横切ると、期待できる（期待できるだけで、何も決まっていない）
    if (this.#hot > 1 || Math.random() < 0.5) this.#stampede();
    if (this.juice.add(8000, 24)) this.#fever();
    await this.#ground.wait(1500);
  }

  /** 立直した人が引くたびに、少しだけ待たせる */
  async tense(seat: number) {
    const { x, y } = this.#ground.front(seat);
    this.#ring(x, y, SEATS[seat]!, 480);
    this.#blip(-12, 0.16, 'sine', 0.22);
    await this.#ground.wait(150);
    this.#blip(-12, 0.16, 'sine', 0.16);
  }

  /** あと何枚でテンパイか。自分の席の分だけを使う */
  hope(shanten: number) { this.#hope = Math.max(1, 5 - Math.max(0, shanten)); }

  async win(result: Result, names: readonly string[]) {
    const tsumo = result.from === null;
    for (const [i, { player, hand, tile, score, points }] of result.winners.entries()) {
      const mine = () => this.#on && this.#ground.live();
      if (!mine()) return;
      this.#clear();
      this.#focus = { seat: player, zoom: 1.22 };
      const big = score.yakuman > 0 || score.basic >= 3000;
      // 光を集めて、ためる
      this.#dark(900);
      this.#gather(player);
      this.#roll(0.85);
      this.#sweep(160, 3200, 0.9, 0.24);
      await this.#ground.wait(900);
      if (!mine()) return;
      this.#flash();
      this.#beams(60_000, big ? PAINTS.rainbow : ['#ffd93b', '#ff5a1f']);
      this.#cutin(tsumo ? 'ツモ' : 'ロン', big ? 'rainbow' : 'fire', { sub: names[player]!, seat: player, life: 1250, size: 1.9 });
      const { x, y } = this.#ground.front(player);
      this.#burst(x, y, 180, [...PAINTS.gold, SEATS[player]!], 900);
      this.#ring(x, y, '#ffffff', 900);
      this.#jolt(50);
      this.#boom(1);
      this.#chord([0, 4, 7, 12, 16], 0.9);
      await this.#ground.wait(1150);
      if (!mine()) return;

      // 役を 1 つずつ、叩き込む
      this.#focus = null;
      const sprites = [...hand, tile].map((one) => this.#ground.sprite(one));
      const shown: string[] = [];
      let han = 0;
      let total = 0;
      let stamp = '';
      const started = performance.now();
      let hit = started;
      this.#boarding = true;
      this.#add(60_000, () => this.#board(sprites, shown, score.yakuman ? 0 : han, stamp, total, performance.now() - started, performance.now() - hit, big));
      await this.#ground.wait(450);
      for (const [step, one] of score.yaku.entries()) {
        if (!mine()) return;
        shown.push(score.yakuman ? one.name : `${one.name}　${one.han} 翻`);
        han += one.han;
        hit = performance.now();
        this.#jolt(14 + step * 4);
        this.#drum(0.5);
        this.#blip(LADDER[Math.min(LADDER.length - 1, step * 2)]!, 0.22, 'sawtooth', 0.07);
        this.#burst(this.#w * (0.2 + Math.random() * 0.6), this.#h * 0.45, 24, PAINTS.gold, 420);
        await this.#ground.wait(330);
      }
      await this.#ground.wait(250);
      if (!mine()) return;
      stamp = score.title || any(['いい感じ', 'ナイス', 'えらい']);
      hit = performance.now();
      this.#flash();
      this.#jolt(big ? 60 : 30);
      this.#boom(1);
      this.#rain(sprites, big ? 130 : 50);
      this.#siren();
      // 点が、回りながら上がる
      for (let n = 1; n <= 20; n++) {
        if (!mine()) return;
        total = Math.round((points * ease(n / 20)) / 100) * 100;
        this.#blip(LADDER[n % LADDER.length]! + 12, 0.05, 'square', 0.035);
        await this.#ground.wait(42);
      }
      total = points;
      hit = performance.now();
      this.#chord(big ? [0, 4, 7, 11, 14, 19] : [0, 4, 7, 12], 1.5);
      this.#rain(sprites, big ? 160 : 40);
      this.juice.points += points * 10;
      if (this.juice.add(points, 40)) this.#fever();
      await this.#ground.wait(big ? 2600 : 1500);
      if (i < result.winners.length - 1) this.#sweep(200, 1200, 0.3, 0.12);
    }
    this.#clear();
  }

  async nothing(title: string) {
    this.#focus = null;
    this.#cutin(title, 'dead', { sub: any(['何も起きなかった', '時間だけが過ぎた', '脳汁は出た']), life: 1700 });
    for (const [i, note] of [3, 2, 1, -2].entries()) this.#blip(note - 12, i === 3 ? 0.7 : 0.24, 'triangle', 0.16, i * 0.26);
    await this.#ground.wait(1600);
    this.#clear();
  }

  async end(name: string) {
    this.#clear();
    this.#flash();
    this.#beams(2800, PAINTS.rainbow);
    this.#cutin('優勝', 'rainbow', { sub: `${name}　脳汁 ${this.juice.points.toLocaleString()}（使い道はありません）`, life: 2800, size: 1.7 });
    this.#jolt(40);
    this.#burst(this.#w / 2, this.#h / 2, 220, PAINTS.rainbow, 1000);
    for (const [i, chord] of [[0, 4, 7], [5, 9, 12], [7, 11, 14], [12, 16, 19]].entries()) this.#chord(chord, i === 3 ? 1.4 : 0.26, i * 0.22);
    await this.#ground.wait(2700);
  }

  #fever() {
    this.#flash();
    this.#cutin('FEVER', 'rainbow', { sub: '脳汁 7 倍', life: 1700, size: 1.5 });
    this.#beams(2200, PAINTS.rainbow);
    this.#burst(this.#w / 2, this.#h / 2, 160, PAINTS.rainbow, 900);
    this.#jolt(36);
    this.#siren();
    this.#chord([0, 4, 7, 12, 16, 19], 1);
  }
  #clear() { this.#effects = []; this.#focus = null; this.#boarding = false; }

  // ---- 部品 ----

  #add(life: number, draw: Effect['draw']) { this.#effects.push({ born: performance.now(), life, draw }); if (this.#effects.length > 60) this.#effects.shift(); }
  #jolt(power: number) { if (!this.#ground.still) this.#shake = Math.max(this.#shake, power); }

  /** 白く光らせる。1 秒に 1 回まで */
  #flash() {
    const now = performance.now();
    if (this.#ground.still || now - this.#flashed < 1000) return;
    this.#flashed = now;
    this.#add(520, (_age, part) => { this.#pen.fillStyle = `rgb(255 250 225 / ${0.6 * (1 - part) ** 2})`; this.#pen.fillRect(0, 0, this.#w, this.#h); });
  }
  #dark(life: number) { this.#add(life, (_age, part) => { this.#pen.fillStyle = `rgb(4 2 20 / ${0.72 * Math.min(1, part * 6, (1 - part) * 6)})`; this.#pen.fillRect(0, 0, this.#w, this.#h); }); }

  /** 真ん中から広がる光の帯。ゆっくり回る */
  #beams(life: number, colors: string[]) {
    if (this.#ground.still) return;
    this.#add(life, (age, part) => {
      const pen = this.#pen;
      const far = Math.hypot(this.#w, this.#h);
      const show = Math.min(1, age / 250, (1 - part) * 5);
      pen.save();
      pen.translate(this.#w / 2, this.#h * 0.46);
      pen.rotate(age / 5200);
      const count = colors.length * Math.ceil(18 / colors.length);
      for (let i = 0; i < count; i++) {
        pen.fillStyle = colors[i % colors.length]!;
        pen.globalAlpha = show * (i % 2 ? 0.34 : 0.14);
        pen.beginPath();
        pen.moveTo(0, 0);
        pen.arc(0, 0, far * ease(age / 500), (i / count) * Math.PI * 2, ((i + 0.72) / count) * Math.PI * 2);
        pen.fill();
      }
      pen.restore();
    });
  }

  /** 帯が走って、太い文字が叩きつけられる */
  #cutin(text: string, paint: Paint, { sub = '', seat = -1, life = 1200, size = 1, tilt = -0.04 }: { sub?: string; seat?: number; life?: number; size?: number; tilt?: number } = {}) {
    this.#add(life, (age, part) => {
      const pen = this.#pen;
      const [w, h] = [this.#w, this.#h];
      const still = this.#ground.still;
      const leave = clamp((1 - part) * 7);
      const fit = Math.min(w / (text.length * 1.12), h * 0.3, 210) * Math.min(size, 1.9) * (size > 1 && text.length > 3 ? 0.72 : 1);
      const letter = Math.min(fit, (w * 0.94) / (text.length * 1.04));
      const y = seat < 0 ? h * 0.44 : h * (0.44 + (seat === 0 ? 0.1 : seat === 2 ? -0.1 : 0));
      pen.save();
      pen.translate(w / 2, y);
      if (!still) pen.rotate(tilt);
      const band = letter * 1.28 * leave;
      const run = still ? 1 : ease(age / 200);
      pen.fillStyle = 'rgb(10 4 30 / .86)';
      pen.fillRect(-w, -band / 2, w * 2 * run, band);
      pen.fillStyle = seat < 0 ? '#ffd93b' : SEATS[seat]!;
      for (const side of [-1, 1]) pen.fillRect(-w, (side * band) / 2 - 3, w * 2 * run, 6);
      if (!still) {
        // 横に流れる線
        pen.globalAlpha = 0.5 * leave;
        for (let i = 0; i < 26; i++) { const at = ((i * 397 + age * (1.6 + (i % 5) * 0.5)) % (w * 1.6)) - w * 0.8; pen.fillRect(at, -band / 2 + ((i * 53) % 100) / 100 * band, 70 + (i % 4) * 50, 2); }
      }
      pen.globalAlpha = leave;
      const slam = still ? 1 : 1 + 2.4 * (1 - ease(age / 190));
      pen.scale(slam, slam);
      this.#big(text, 0, 0, letter, paint, age);
      pen.restore();
      if (sub && (still || age > 200)) {
        pen.save();
        pen.globalAlpha = leave;
        const small = Math.min(34, (w * 0.9) / sub.length);
        this.#plain(sub, w / 2, y + band / 2 + small * 1.5 + (still ? 0 : w * Math.abs(tilt) * 0.12), small);
        pen.restore();
      }
    });
  }

  #big(text: string, x: number, y: number, size: number, paint: Paint, age = 0) {
    const pen = this.#pen;
    pen.font = `900 ${size}px ${FONT}`;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.lineJoin = 'round';
    const wide = pen.measureText(text).width;
    const colors = PAINTS[paint];
    const shine = paint === 'rainbow' ? pen.createLinearGradient(x - wide / 2, 0, x + wide / 2, 0) : pen.createLinearGradient(0, y - size / 2, 0, y + size / 2);
    // 虹は、ゆっくり流す
    const slide = paint === 'rainbow' && !this.#ground.still ? age / 2400 : 0;
    for (let i = 0; i <= 12; i++) {
      const at = ((i / 12 + slide) % 1) * (paint === 'rainbow' ? colors.length : colors.length - 1);
      shine.addColorStop(i / 12, paint === 'rainbow' ? colors[Math.floor(at) % colors.length]! : colors[Math.min(colors.length - 1, Math.round((i / 12) * (colors.length - 1)))]!);
    }
    for (const [line, color] of [[0.24, '#16021f'], [0.14, '#ffffff'], [0.07, '#3a0010']] as const) { pen.lineWidth = size * line; pen.strokeStyle = color; pen.strokeText(text, x, y); }
    pen.fillStyle = shine;
    pen.fillText(text, x, y);
  }
  #plain(text: string, x: number, y: number, size: number, align: CanvasTextAlign = 'center', color = '#ffffff') {
    const pen = this.#pen;
    pen.font = `900 ${size}px ${FACE}`;
    pen.textAlign = align;
    pen.textBaseline = 'middle';
    pen.lineJoin = 'round';
    pen.lineWidth = size * 0.28;
    pen.strokeStyle = '#12031f';
    pen.strokeText(text, x, y);
    pen.fillStyle = color;
    pen.fillText(text, x, y);
  }
  #float(text: string, x: number, y: number, paint: Paint, scale = 1) {
    this.#add(850, (age, part) => {
      const pen = this.#pen;
      const size = Math.min(44, this.#w / 15) * scale;
      const pop = this.#ground.still ? 1 : 1 + 0.9 * (1 - ease(age / 140));
      pen.save();
      pen.globalAlpha = clamp((1 - part) * 3);
      pen.translate(Math.min(this.#w - size * text.length * 0.3, Math.max(size * text.length * 0.3, x)), y - (this.#ground.still ? 0 : ease(part) * 46));
      pen.scale(pop, pop);
      this.#big(text, 0, 0, size, paint, age);
      pen.restore();
    });
  }
  #ring(x: number, y: number, color: string, life: number) {
    if (this.#ground.still) return;
    this.#add(life, (_age, part) => { const pen = this.#pen; pen.save(); pen.globalAlpha = 1 - part; pen.strokeStyle = color; pen.lineWidth = 26 * (1 - part) + 2; pen.beginPath(); pen.arc(x, y, ease(part) * Math.max(this.#w, this.#h) * (life > 600 ? 0.7 : 0.16), 0, Math.PI * 2); pen.stroke(); pen.restore(); });
  }
  /** 席から真ん中へ走る稲妻 */
  #bolt(seat: number) {
    if (this.#ground.still) return;
    const from = this.#ground.front(seat);
    const lines = Array.from({ length: 4 }, () => Array.from({ length: 13 }, (_, i) => ({ part: i / 12, off: i && i < 12 ? (Math.random() - 0.5) * 130 : 0 })));
    const to = { x: this.#w / 2, y: 0 };
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const far = Math.hypot(dx, dy) || 1;
    this.#add(620, (_age, part) => {
      const pen = this.#pen;
      pen.save();
      pen.globalAlpha = (1 - part) ** 1.5;
      pen.lineJoin = 'round';
      for (const [width, color] of [[16, SEATS[seat]!], [6, '#ffffff']] as const) {
        pen.strokeStyle = color;
        pen.lineWidth = width;
        for (const line of lines) { pen.beginPath(); for (const { part: at, off } of line) pen.lineTo(from.x + dx * at - (dy / far) * off, from.y + dy * at + (dx / far) * off); pen.stroke(); }
      }
      pen.restore();
    });
  }

  #burst(x: number, y: number, count: number, colors: readonly string[], speed: number) {
    if (this.#ground.still) return;
    for (let i = 0; i < count; i++) {
      const way = Math.random() * Math.PI * 2;
      const fast = speed * (0.25 + Math.random());
      this.#put({ x, y, vx: Math.cos(way) * fast, vy: Math.sin(way) * fast - speed * 0.3, turn: way, spin: (Math.random() - 0.5) * 14, size: 5 + Math.random() * 13, color: any(colors), born: performance.now(), life: 500 + Math.random() * 600, fall: 900 });
    }
  }
  #gather(seat: number) {
    if (this.#ground.still) return;
    const { x, y } = this.#ground.front(seat);
    for (let i = 0; i < 90; i++) {
      const way = Math.random() * Math.PI * 2;
      const far = Math.max(this.#w, this.#h) * (0.35 + Math.random() * 0.5);
      const life = 500 + Math.random() * 380;
      this.#put({ x: x + Math.cos(way) * far, y: y + Math.sin(way) * far, vx: (-Math.cos(way) * far * 1000) / life, vy: (-Math.sin(way) * far * 1000) / life, turn: way, spin: 0, size: 5 + Math.random() * 8, color: any(PAINTS.gold), born: performance.now(), life, fall: 0 });
    }
  }
  #rain(sprites: HTMLCanvasElement[], count: number) {
    if (this.#ground.still) return;
    for (let i = 0; i < count; i++) this.#put({ x: Math.random() * this.#w, y: -60 - Math.random() * this.#h * 0.9, vx: (Math.random() - 0.5) * 120, vy: 260 + Math.random() * 300, turn: Math.random() * 6, spin: (Math.random() - 0.5) * 9, size: 26 + Math.random() * 30, color: any(PAINTS.gold), sprite: i % 3 ? any(sprites) : undefined, born: performance.now(), life: 3600, fall: 500 });
  }
  #stampede() {
    if (this.#ground.still) return;
    const bird = this.#ground.sprite(18 * 4);
    for (let i = 0; i < (this.#w < 620 ? 22 : 46); i++) this.#put({ x: -80 - Math.random() * this.#w * 0.9, y: this.#h * (0.12 + Math.random() * 0.72), vx: this.#w * (0.95 + Math.random() * 0.5), vy: (Math.random() - 0.5) * 60, turn: (Math.random() - 0.5) * 0.5, spin: (Math.random() - 0.5) * 3, size: 44 + Math.random() * 40, color: '#fff', sprite: bird, born: performance.now(), life: 2300, fall: 0 });
  }
  #put(bit: Bit) { this.#bits.push(bit); if (this.#bits.length > 700) this.#bits.splice(0, this.#bits.length - 700); }

  /** あがった手、役、翻、点を並べた板 */
  #board(sprites: HTMLCanvasElement[], yaku: string[], han: number, stamp: string, total: number, age: number, hit: number, big: boolean) {
    const pen = this.#pen;
    const [w, h] = [this.#w, this.#h];
    const still = this.#ground.still;
    const open = still ? 1 : ease(age / 260);
    const wide = Math.min(w, 1000);
    const tall = Math.min(h * 0.86, 640);
    const top = (h - tall) / 2;
    pen.save();
    pen.fillStyle = 'rgb(12 3 32 / .66)';
    pen.fillRect(0, h / 2 - (tall / 2) * open, w, tall * open);
    pen.fillStyle = '#ffd93b';
    for (const y of [h / 2 - (tall / 2) * open, h / 2 + (tall / 2) * open - 6]) pen.fillRect(0, y, w, 6);
    if (open < 0.9) { pen.restore(); return; }

    const one = Math.min(58, (wide - 40) / (sprites.length + 0.6));
    const left = w / 2 - (one * (sprites.length + 0.4)) / 2;
    for (const [i, sprite] of sprites.entries()) {
      const come = still ? 1 : ease((age - 200 - i * 24) / 260);
      const last = i === sprites.length - 1;
      pen.drawImage(sprite, left + i * one + (last ? one * 0.4 : 0), top + 22 - (1 - come) * 300 - (last && !still ? Math.abs(Math.sin(age / 260)) * 8 : 0), one - 3, (one - 3) * 1.375);
    }
    const list = top + 22 + one * 1.375 + 16;
    const room = tall - (list - top) - Math.min(190, tall * 0.4);
    const two = yaku.length > 4 || room < 150;
    const rows = Math.ceil(Math.max(yaku.length, two ? 6 : 4) / (two ? 2 : 1));
    const size = Math.min(40, room / rows / 1.18, wide / (two ? 20 : 11));
    for (const [i, text] of yaku.entries()) {
      const fresh = i === yaku.length - 1 && !still ? 1 + 1.3 * (1 - ease(hit / 170)) : 1;
      pen.save();
      pen.translate(two ? w / 2 + (i % 2 ? 1 : -1) * wide * 0.24 : w / 2, list + (Math.floor(two ? i / 2 : i) + 0.5) * size * 1.2);
      pen.scale(fresh, fresh);
      this.#plain(text, 0, 0, size, 'center', i === yaku.length - 1 ? '#ffe45c' : '#ffffff');
      pen.restore();
    }
    const floor = top + tall - Math.min(190, tall * 0.4);
    const main = Math.min(92, tall * 0.17, w / 7.5);
    if (stamp) {
      const slam = still ? 1 : 1 + 2 * (1 - ease(hit / 200));
      pen.save();
      pen.translate(w / 2, floor + main * 0.55);
      if (!total || total < 1) pen.scale(slam, slam);
      this.#big(stamp, 0, 0, Math.min(main, (wide * 0.9) / stamp.length), big ? 'rainbow' : 'fire', age);
      pen.restore();
      if (total) this.#big(`${total.toLocaleString()} 点`, w / 2, floor + main * 1.6, main * 0.92, big ? 'rainbow' : 'gold', age);
    } else if (han) {
      const pop = still ? 1 : 1 + 0.5 * (1 - ease(hit / 200));
      pen.save();
      pen.translate(w / 2, floor + main);
      pen.scale(pop, pop);
      this.#big(`${han} 翻`, 0, 0, main * 1.25, han > 5 ? 'rainbow' : 'gold', age);
      pen.restore();
    }
    pen.restore();
  }

  // ---- 毎コマ ----

  #draw(time: number) {
    if (!this.#on) return;
    this.#frame = requestAnimationFrame((next) => this.#draw(next));
    const dt = Math.min(0.05, (time - this.#last) / 1000);
    this.#last = time;
    const { host, table, still } = this.#ground;
    const scale = Math.min(2, devicePixelRatio);
    const [w, h] = [host.clientWidth, host.clientHeight];
    if (w !== this.#w || h !== this.#h || this.#canvas.width !== Math.round(w * scale)) { [this.#w, this.#h] = [w, h]; this.#canvas.width = Math.round(w * scale); this.#canvas.height = Math.round(h * scale); }
    const pen = this.#pen;
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    pen.clearRect(0, 0, w, h);

    // 卓を揺らして、寄せる
    this.#shake *= Math.exp(-dt * 9);
    this.#zoom += ((this.#focus && !still ? this.#focus.zoom : 1) - this.#zoom) * (1 - Math.exp(-dt * 6));
    const shaking = this.#shake > 0.4;
    if (shaking || Math.abs(this.#zoom - 1) > 0.002) {
      const at = this.#focus ? this.#ground.front(this.#focus.seat) : { x: w / 2, y: h / 2 };
      table.style.transformOrigin = `${at.x}px ${at.y}px`;
      table.style.transform = `translate(${shaking ? Math.sin(time / 17) * this.#shake : 0}px, ${shaking ? Math.cos(time / 13) * this.#shake * 0.7 : 0}px) scale(${this.#zoom})`;
    } else if (table.style.transform) table.style.transform = '';

    if (this.#hot || this.juice.fever) this.#edge(time);
    const now = performance.now();
    this.#effects = this.#effects.filter(({ born, life }) => now - born < life);
    for (const { born, life, draw } of [...this.#effects]) { const age = Math.max(0, now - born); draw(age, clamp(age / life)); }

    this.#bits = this.#bits.filter((bit) => now - bit.born < bit.life && bit.y < h + 120);
    for (const bit of this.#bits) {
      bit.vy += bit.fall * dt;
      bit.x += bit.vx * dt;
      bit.y += bit.vy * dt;
      bit.turn += bit.spin * dt;
      pen.save();
      pen.globalAlpha = clamp(((bit.born + bit.life - now) / bit.life) * 3);
      pen.translate(bit.x, bit.y);
      pen.rotate(bit.turn);
      if (bit.sprite) pen.drawImage(bit.sprite, -bit.size / 2, -bit.size * 0.69, bit.size, bit.size * 1.375);
      else if (bit.size > 20) { pen.fillStyle = '#b36200'; pen.beginPath(); pen.ellipse(0, 0, bit.size / 2, (bit.size / 2) * Math.abs(Math.cos(bit.turn * 1.7)) + 2, 0, 0, Math.PI * 2); pen.fill(); pen.fillStyle = bit.color; pen.beginPath(); pen.ellipse(0, 0, bit.size * 0.4, bit.size * 0.4 * Math.abs(Math.cos(bit.turn * 1.7)) + 1, 0, 0, Math.PI * 2); pen.fill(); }
      else { pen.fillStyle = bit.color; pen.fillRect(-bit.size / 2, -bit.size / 5, bit.size, bit.size / 2.5); }
      pen.restore();
    }
    if (!this.#boarding) this.#meter(time, dt);
  }

  /** 立直か FEVER のあいだ、画面のふちが色づく */
  #edge(time: number) {
    const pen = this.#pen;
    const { fever } = this.juice;
    const beat = this.#ground.still ? 0.6 : 0.55 + 0.25 * Math.sin(time / (fever ? 260 : 380));
    const deep = Math.min(this.#w, this.#h) * 0.13;
    const color = fever ? PAINTS.rainbow[Math.floor(time / 900) % 6]! : '#ff1f3d';
    for (const [x0, y0, x1, y1] of [[0, 0, 0, deep], [0, this.#h, 0, this.#h - deep], [0, 0, deep, 0], [this.#w, 0, this.#w - deep, 0]] as const) {
      const shade = pen.createLinearGradient(x0, y0, x1, y1);
      shade.addColorStop(0, color);
      shade.addColorStop(1, `${color}00`);
      pen.globalAlpha = beat;
      pen.fillStyle = shade;
      pen.fillRect(0, 0, this.#w, this.#h);
    }
    pen.globalAlpha = 1;
  }

  #meter(time: number, dt: number) {
    const pen = this.#pen;
    const { points, gauge, combo, fever } = this.juice;
    this.#shown = this.#ground.still ? points : this.#shown + (points - this.#shown) * (1 - Math.exp(-dt * 7));
    this.#bump *= Math.exp(-dt * 10);
    const size = Math.max(20, Math.min(34, this.#w / 26));
    const wide = Math.min(260, this.#w * 0.42);
    this.#plain('脳汁', 12, 20, size * 0.62, 'left', '#ffb8dd');
    pen.save();
    pen.translate(12, 20 + size);
    pen.scale(1 + this.#bump * 0.12, 1 + this.#bump * 0.12);
    this.#plain(Math.round(this.#shown).toLocaleString(), 0, 0, size, 'left', fever ? '#fff04d' : '#ffffff');
    pen.restore();
    const y = 24 + size * 1.65;
    pen.fillStyle = '#12031f';
    pen.fillRect(10, y, wide + 4, 16);
    const bar = pen.createLinearGradient(12, 0, 12 + wide, 0);
    for (const [i, color] of (fever ? PAINTS.rainbow : ['#ff2f92', '#ff8a1f', '#ffe45c']).entries()) bar.addColorStop(i / (fever ? 5 : 2), color);
    pen.fillStyle = bar;
    pen.fillRect(12, y + 2, (wide * gauge) / FULL, 12);
    if (fever) this.#plain('FEVER', 12 + wide / 2, y + 8, 15, 'center', this.#ground.still || Math.sin(time / 260) > -0.4 ? '#ffffff' : '#ffe45c');
    if (this.#hope) this.#plain(`期待度 ${'★'.repeat(this.#hope)}${'☆'.repeat(5 - this.#hope)}`, 12, y + 34, size * 0.62, 'left', this.#hope > 4 ? '#ffe45c' : '#ffffff');
    if (combo > 1) {
      pen.save();
      pen.translate(this.#w - 14, 26 + size * 0.6);
      pen.scale(1 + this.#bump * 0.35, 1 + this.#bump * 0.35);
      this.#plain(`${combo} 連打`, 0, 0, size * (1 + Math.min(0.5, combo / 120)), 'right', combo >= 50 ? '#ff6bd6' : combo >= 20 ? '#ffb02e' : '#ffffff');
      pen.restore();
    }
  }

  // ---- 音。全部その場で作る ----

  #mix(): { box: AudioContext; out: GainNode } | null {
    const box = this.#ground.sound();
    if (!box || document.hidden) return null;
    if (this.#out?.context !== box) { const press = new DynamicsCompressorNode(box, { threshold: -18, ratio: 8 }); this.#out = new GainNode(box, { gain: 0.7 }); this.#out.connect(press).connect(box.destination); }
    return { box, out: this.#out! };
  }
  #tone(type: OscillatorType, from: number, to: number, length: number, gain: number, delay = 0) {
    const mix = this.#mix();
    if (!mix) return;
    const at = mix.box.currentTime + delay;
    const voice = new OscillatorNode(mix.box, { type, frequency: from });
    voice.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + length);
    const loud = new GainNode(mix.box, { gain: 0 });
    loud.gain.setValueAtTime(0, at);
    loud.gain.linearRampToValueAtTime(gain, at + 0.008);
    loud.gain.exponentialRampToValueAtTime(0.0008, at + length);
    voice.connect(loud).connect(mix.out);
    voice.start(at);
    voice.stop(at + length + 0.02);
  }
  #noise(length: number, frequency: number, gain: number, shape: (part: number) => number) {
    const mix = this.#mix();
    if (!mix) return;
    const buffer = mix.box.createBuffer(1, Math.ceil(mix.box.sampleRate * length), mix.box.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * shape(i / data.length);
    const source = new AudioBufferSourceNode(mix.box, { buffer });
    source.connect(new BiquadFilterNode(mix.box, { type: 'lowpass', frequency })).connect(new GainNode(mix.box, { gain })).connect(mix.out);
    source.start();
  }
  #blip(note: number, length: number, type: OscillatorType, gain: number, delay = 0) { const f = 440 * 2 ** (note / 12); this.#tone(type, f, f, length, gain, delay); }
  #chord(notes: number[], length: number, delay = 0) { for (const note of notes) this.#blip(note, length, 'sawtooth', 0.055, delay); }
  #sweep(from: number, to: number, length: number, gain: number) { this.#tone('sawtooth', from, to, length, gain * 0.4); this.#tone('square', from * 1.5, to * 1.5, length, gain * 0.16); }
  #boom(power: number) { this.#tone('sine', 170, 34, 0.7, 0.75 * power); this.#noise(0.5, 900, 0.4 * power, (part) => (1 - part) ** 3); }
  #drum(power: number) { this.#tone('sine', 210, 60, 0.2, 0.6 * power); this.#noise(0.09, 3200, 0.3 * power, (part) => (1 - part) ** 2); }
  #roll(length: number) { this.#noise(length, 1800, 0.3, (part) => part * (0.55 + 0.45 * Math.sin(part * length * 150))); }
  #siren() { for (let i = 0; i < 6; i++) this.#blip(i % 2 ? 19 : 12, 0.11, 'square', 0.05, i * 0.1); }
}
