// 演出の光を、卓の外まであふれさせる。上の帯、ボタン、名札の上にも光がかかり、光と反対の側へ影が伸びる。
// もとになるのは、3D の卓の中で光っているものだけを、小さく描き直した絵。それを光の元から外へ引き伸ばすので、桜なら桃色、ビームなら赤の光が、形を残して画面じゅうに流れる。
// 大きく光るのは、決めどころの 1 回だけ。強く光ってから引く。続けて呼ばれても、あいだを空ける。光に敏感な人のため、1 秒に 3 回より多くは光らせない。
// あがり牌のところは、光を抜いて、いつも読めるようにする。「演出」を切ったときと、動きを減らす設定では、出さない。

/** 卓の中の光。x と y は、卓の左上から。単位は画面の点 */
export interface Light {
  /** 光だけを小さく描いた絵と、その中の使うところ */
  picture: CanvasImageSource; from: number; wide: number; high: number;
  x: number; y: number; color: readonly [number, number, number];
  tile: { x: number; y: number; r: number } | null;
  /** 手の牌のところ */
  hand?: readonly { x: number; y: number; r: number }[];
  /** ずっとあふれている強さ */
  level: number;
}

/** 光の絵の幅。ぼけて広がるものなので、小さくてよい */
export const SMALL = 224;
/** 大きく光るまでの、あいだ（ミリ秒）。1 秒に 3 回より少なくなる */
export const GAP = 450;
/** 役の高さごとの、あふれる強さ。0 が安い手で、2 が満貫、6 が役満。安い手では、ほとんど出さない */
export const SPILL = [0, 0.1, 0.62, 0.78, 0.94, 1.08, 1.2] as const;
/** 対局の途中の場面の、あふれる強さ。ここにない場面は、卓の中だけで光る */
export const LEAK: Readonly<Record<string, number>> = { カン: 0.3, 立直: 0.6, 放銃: 0.5, 流し満貫: 0.6, 糸: 0.4, 蛍: 0.4, 流れ星: 0.4, 蝶: 0.4, 霜: 0.4, 提灯: 0.5, 障子: 0.5, 虹の橋: 0.5, 挟み撃ち: 0.85, 三つ巴: 0.95 };
/** 役の高さごとの、決めどころで光る強さ */
export const BLAZE = [0, 0.14, 0.62, 0.78, 0.96, 1.14, 1.32] as const;
/** 光ってから、引くまで。すばやく上がって、ゆっくり消える。強い光ほど、長く残る */
export const swellOf = (age: number, power = 0) => age < 0 ? 0 : age < 70 ? age / 70 : Math.exp(-(age - 70) / (300 + Math.max(0, power - 0.5) * 520));
/** 光の粒が、画面の端まで飛ぶ時間（ミリ秒） */
const FLY = 1500;

const clamp = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n));
const css = ([r, g, b]: readonly number[], a: number) => `rgb(${Math.round(r! * 255)} ${Math.round(g! * 255)} ${Math.round(b! * 255)} / ${clamp(a).toFixed(3)})`;
/** 照らされるもの */
const THINGS = 'header .sill > *, header .tools button, #doras .dora, #habits button, #tags b, #pause';

export class Glare {
  #stage: HTMLElement;
  #canvas = document.createElement('canvas');
  #pen = this.#canvas.getContext('2d')!;
  #soft = document.createElement('canvas').getContext('2d')!;
  #power = 0;
  #born = -1e9;
  /** 1 つ前の光。まだ残っているうちに次が来ても、暗くしない */
  #last = { power: 0, born: -1e9 };
  #level = 0;
  #spot: { x: number; y: number } | null = null;
  #things: { one: HTMLElement; x: number; y: number }[] = [];

  constructor(stage: HTMLElement) {
    this.#stage = stage;
    this.#canvas.id = 'glare';
    this.#canvas.setAttribute('aria-hidden', 'true');
    this.#canvas.hidden = true;
    document.body.append(this.#canvas);
  }

  /** 決めどころで、大きく光る。power は 1 が役満。late ミリ秒だけ待つ。前に光ってから間がなければ、光らない。0 なら、光っていても消す */
  flash(power: number, late = 0) {
    if (!power) { [this.#power, this.#born, this.#last] = [0, -1e9, { power: 0, born: -1e9 }]; return; }
    const at = performance.now() + late;
    if (at - this.#born < GAP) return;
    this.#last = { power: this.#power, born: this.#born };
    [this.#power, this.#born] = [power, at];
  }

  /** 大きく光っている途中か、これから光る */
  get hot() { return this.#power > 0 && performance.now() - this.#born < 2400; }
  /** 1 コマ。光るものがなければ null */
  draw(light: Light | null) {
    if (!light) { if (!this.#canvas.hidden) this.#rest(); return; }
    const pen = this.#pen;
    const [vw, vh] = [innerWidth, innerHeight];
    const k = SMALL / Math.max(vw, vh);
    const [w, h] = [Math.round(vw * k), Math.round(vh * k)];
    if (this.#canvas.hidden) this.#begin();
    if (this.#canvas.width !== w || this.#canvas.height !== h) [this.#canvas.width, this.#canvas.height] = [w, h];
    const top = this.#stage.getBoundingClientRect().top;
    this.#level += (light.level - this.#level) * 0.12;
    const now = performance.now();
    const flash = Math.max(this.#power * swellOf(now - this.#born, this.#power), this.#last.power * swellOf(now - this.#last.born, this.#last.power));
    const force = this.#level;
    const goal = { x: clamp(light.x, 0, vw), y: clamp(light.y + top, 0, vh) };
    // 光の元が、いきなり飛ばないように、少しずつ寄せる
    const spot = this.#spot = this.#spot ? { x: this.#spot.x + (goal.x - this.#spot.x) * 0.25, y: this.#spot.y + (goal.y - this.#spot.y) * 0.25 } : goal;
    const [x, y] = [spot.x * k, spot.y * k];
    const far = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));

    pen.globalCompositeOperation = 'source-over';
    pen.globalAlpha = 1;
    pen.clearRect(0, 0, w, h);
    // 1. 卓の中の光を、そのままの場所に置いて、光の元から外へ、引き伸ばして重ねる
    // 一度、うんと小さくしてから広げると、ふちがぼけて、にじんだ光になる
    const soft = this.#soft;
    const [sw, sh] = [Math.round(light.wide / 5), Math.round(light.high / 5)];
    if (soft.canvas.width !== sw || soft.canvas.height !== sh) [soft.canvas.width, soft.canvas.height] = [sw, sh];
    soft.drawImage(light.picture, 0, light.from, light.wide, light.high, 0, 0, sw, sh);
    pen.globalAlpha = clamp(force * 0.6 + flash * 0.12);
    pen.drawImage(soft.canvas, 0, 0, sw, sh, 0, top * k, w, h - top * k);
    pen.globalCompositeOperation = 'lighter';
    // 大きく光るときは、重ねすぎて真っ白にならないように、控える。色を残すため
    for (const grow of [1.09, 1.19, 1.42, 2]) {
      pen.globalAlpha = clamp((0.34 + force * 0.12) * (1 - 0.5 * Math.min(1, flash)));
      pen.drawImage(this.#canvas, 0, 0, w, h, x - x * grow, y - y * grow, w * grow, h * grow);
    }
    // 2. 光の元から、画面の端まで、色がかぶる
    const [r, g, b] = light.color;
    // 濃い赤だけで光らせない。目にきついので、白を混ぜる
    const pale = [r, g, b].map((one) => one + (1 - one) * 0.42);
    const wash = pen.createRadialGradient(x, y, 0, x, y, far);
    wash.addColorStop(0, css(pale, Math.min(0.94, force * 0.34 + flash * 0.95)));
    wash.addColorStop(0.22, css(light.color, Math.min(0.9, force * 0.28 + flash * 0.72)));
    wash.addColorStop(1, css(light.color, Math.min(0.72, force * 0.15 + flash * 0.5)));
    pen.globalAlpha = 1;
    pen.fillStyle = wash;
    pen.fillRect(0, 0, w, h);
    // 3. 決めどころだけ、光の筋が、画面の外まで突き抜ける
    if (flash > 0.02) {
      const beam = pen.createRadialGradient(x, y, 0, x, y, far);
      beam.addColorStop(0, css(pale, flash * 0.9));
      beam.addColorStop(1, css(pale, flash * 0.25));
      pen.fillStyle = beam;
      pen.beginPath();
      const many = 9 + Math.round(Math.min(1.4, this.#power) * 8);
      for (let i = 0; i < many; i++) {
        const a = ((i + Math.sin(i * 5.3) * 0.32) / many) * Math.PI * 2;
        const half = 0.025 + 0.05 * Math.abs(Math.sin(i * 2.7));
        pen.moveTo(x, y);
        pen.lineTo(x + Math.cos(a - half) * far * 1.2, y + Math.sin(a - half) * far * 1.2);
        pen.lineTo(x + Math.cos(a + half) * far * 1.2, y + Math.sin(a + half) * far * 1.2);
      }
      pen.fill();
      const line = pen.createLinearGradient(0, 0, w, 0);
      const at = clamp(x / w, 0.02, 0.98);
      line.addColorStop(0, css(pale, flash * 0.15)); line.addColorStop(at, css([1, 1, 1], flash)); line.addColorStop(1, css(pale, flash * 0.15));
      pen.fillStyle = line;
      pen.fillRect(0, y - 1.4, w, 2.8);
    }
    // 満貫からは、光の粒が、ボタンの上も通って、画面の端まで飛び散る
    const fly = (now - this.#born) / FLY;
    if (this.#power > 0.55 && fly > 0 && fly < 1) {
      const count = Math.round(this.#power * 34);
      for (let i = 0; i < count; i++) {
        const [a, b, c] = [Math.sin(i * 12.9898) * 43758.5453, Math.sin(i * 78.233) * 24634.6345, Math.sin(i * 39.425) * 9631.5431].map((one) => one - Math.floor(one)) as [number, number, number];
        const out = (0.16 + 0.95 * (1 - (1 - fly) ** 3) * (0.45 + 0.55 * b)) * far;
        const size = (0.9 + c * 2.6) * (1 - fly * 0.5);
        const [px, py] = [x + Math.cos(a * Math.PI * 2) * out, y + Math.sin(a * Math.PI * 2) * out + fly * fly * h * 0.08];
        const dot = pen.createRadialGradient(px, py, 0, px, py, size);
        const deep = Math.min(1, fly * 8) * (1 - fly) ** 1.2;
        dot.addColorStop(0, css([1, 1, 1], deep)); dot.addColorStop(0.45, css(pale, deep * 0.8)); dot.addColorStop(1, css(light.color, 0));
        pen.fillStyle = dot;
        pen.fillRect(px - size, py - size, size * 2, size * 2);
      }
    }
    // 4. あがり牌のところは、光を抜く
    if (light.tile) {
      const [tx, ty, tr] = [light.tile.x * k, (light.tile.y + top) * k, light.tile.r * k];
      const hole = pen.createRadialGradient(tx, ty, tr * 0.5, tx, ty, tr * 0.98);
      hole.addColorStop(0, 'rgb(0 0 0 / .88)');
      hole.addColorStop(1, 'rgb(0 0 0 / 0)');
      pen.globalCompositeOperation = 'destination-out';
      pen.fillStyle = hole;
      pen.fillRect(0, 0, w, h);
    }
    // 手の牌も大きくしないので、光に埋もれて読めなくならないように、薄く抜く
    for (const one of light.hand ?? []) {
      const [tx, ty, tr] = [one.x * k, (one.y + top) * k, one.r * k];
      const hole = pen.createRadialGradient(tx, ty, tr * 0.5, tx, ty, tr);
      hole.addColorStop(0, 'rgb(0 0 0 / .62)');
      hole.addColorStop(1, 'rgb(0 0 0 / 0)');
      pen.globalCompositeOperation = 'destination-out';
      pen.fillStyle = hole;
      pen.fillRect(tx - tr, ty - tr, tr * 2, tr * 2);
    }
    // 5. ボタンや名札も、光の来るほうのふちが光って、反対へ影が伸びる
    const lit = clamp(force * 0.55 + flash);
    for (const { one, x: ox, y: oy } of this.#things) {
      const [dx, dy] = [ox - spot.x, oy - spot.y];
      const long = Math.hypot(dx, dy) || 1;
      const [ux, uy] = [dx / long, dy / long];
      one.style.boxShadow = `${(ux * 16 * lit).toFixed(1)}px ${(uy * 16 * lit).toFixed(1)}px ${(6 + lit * 8).toFixed(1)}px rgb(0 0 0 / ${(lit * 0.75).toFixed(2)}), inset ${(-ux * 5 * lit).toFixed(1)}px ${(-uy * 5 * lit).toFixed(1)}px ${(3 + lit * 5).toFixed(1)}px ${css(pale, lit)}`;
    }
  }

  #begin() {
    this.#canvas.hidden = false;
    this.#level = 0;
    this.#spot = null;
    this.#things = [...document.querySelectorAll<HTMLElement>(THINGS)].flatMap((one) => { const { left, top, width, height } = one.getBoundingClientRect(); return width ? [{ one, x: left + width / 2, y: top + height / 2 }] : []; });
  }
  #rest() {
    this.#canvas.hidden = true;
    for (const { one } of this.#things) one.style.boxShadow = '';
    this.#things = [];
  }
}
