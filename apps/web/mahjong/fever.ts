// 派手な演出。ふだんは静かにしておいて、立直とあがりだけを大きくする。ずっと派手だと、派手に見えないため。
// 自分で打つときも、全自動のときも出る。卓の上に 1 枚かぶせて描く。進行も点も変えない。
// 光は強く点滅させない。画面が白くなるのは、あいだを 1 秒あける。動きを減らす設定では、絵を止めて見せる。
// 画面とカメラは、くり返し揺らさない。拡大と縮小もくり返さない。画面酔いの元になるため、設定に関係なく、だれにも出さない。迫力は、牌、光、音で出す。
// 絵は全部、3D の卓の中で動く（対局の途中は moments.ts、あがりは theatre.ts）。ここでは、いつ何を流すかを決めて、字だけを重ねる。役と点は、結果の板（result.ts の showResult）の上で、1 回だけ数える。
import type { Result } from './game.ts';
import type { Score } from './score.ts';
import { BLAZE } from './glare.ts';
import { LAID, reachOf, hitOf } from './cues.ts';
import type { Effect as Sting } from './effects.ts';
import { landOf, type Sound } from './sound.ts';
import { RANKS, rankOf } from './ranks.ts';
import type { MomentName } from './moments.ts';
import { hasChange, LAND, PAY } from './payout.ts';
import type { Cue, Payment } from './table.ts';
import type { ActName, Play } from './theatre.ts';
import { LAUNCH } from './launch.ts';
import { clamp } from './props.ts';
import { OMENS, pick, SURES, type SignName } from './signs.ts';
import { LEGENDS } from './yakuman.ts';

export interface Ground {
  host: HTMLElement;
  front(seat: number): { x: number; y: number };
  /** 見た目の牌。赤なしの卓では、赤い 5 も、ただの 5 */
  face(tile: number): number;
  /** 3D の卓の中で、演出を流す。返す関数で、止める */
  perform(name: ActName, play: Play): () => void;
  /** 対局の途中の、短い演出を流す。カメラは動かさず、待たせない */
  moment(name: MomentName, cue: Cue): void;
  hush(): void;
  /** 画面じゅうに光があふれる。1 が、役満の決めどころ */
  flash(power: number, late?: number): void;
  still: boolean;
  /** 音を切っているか、まだ鳴らせなければ null */
  sound(): Sound | null;
  wait(ms: number): Promise<unknown>;
  /** 進む速さ。「速く」なら、1 より大きい */
  speed(): number;
  /** まだ演出を出すか。切ったら、途中でも切り上げる */
  live(): boolean;
}
interface Effect { born: number; life: number; draw(age: number, part: number): void }

const SEATS = ['#ff3b6b', '#2fa8ff', '#33d17a', '#b06bff'];
const FONT = '"Hiragino Mincho ProN", "Yu Mincho", YuMincho, "Noto Serif JP", "Noto Serif CJK JP", serif';
const FACE = '"Hiragino Sans", "Yu Gothic", "BIZ UDPGothic", "Noto Sans JP", "Noto Sans CJK JP", sans-serif';
/** ふちの虹が、1 周する時間（ミリ秒） */
const FLOW = 16_000;
/** ふちの虹の色。明るさと鮮やかさをそろえて、どの色も目立たないようにする。style.css の上の帯と同じ */
const hueOf = (turn: number) => `oklch(0.76 0.13 ${turn % 360})`;
const tint = (seat: number) => Number.parseInt(SEATS[seat]!.slice(1), 16);
const ease = (t: number) => 1 - (1 - clamp(t)) ** 4;

/** 点数の名前。満貫が、高さの 2 */
const TITLES = Object.keys(RANKS);
/** 点の高さ。0 が安い手で、2 が満貫、6 が役満 */
export const tierOf = ({ basic, yakuman }: Pick<Score, 'basic' | 'yakuman'>) => yakuman || basic >= 8000 ? 6 : basic >= 6000 ? 5 : basic >= 4000 ? 4 : basic >= 3000 ? 3 : basic >= 2000 ? 2 : basic >= 960 ? 1 : 0;
/** あがってから、あがり牌に落ちた光が消えるまで。時間はミリ秒。満貫に届かなければ、牌が見えるだけの間を置いて、すぐ結果に進む。大きく見せるために止めたり、ためたりしない。三倍満からは、先に画面が落ちる。役満は、光が消える前に、牌が飛び上がる（launch.ts） */
export const winOf = (tier: number) => ({
  freeze: [0, 0, 0, 0, 0, 600, 800][tier]!,
  /** 光が落ちる時刻 */
  peak: [0, 0, 400, 480, 560, 650, 740][tier]!,
  tail: [600, 600, 600, 650, 700, 750, 400][tier]!,
  power: 0.55 + tier * 0.13,
});
/** 結果の板の上で、役を足しながら、点を数え終わるまで（ミリ秒）。満貫より下は、初めから全部見せる */
export const countOf = (tier: number, rows: number) => tier < 2 ? 0 : Math.min(1300, 420 + rows * 90 + tier * 40);
/** 役満の演出は、決めどころのあと、これだけ見せたら、結果の板に替わる（秒）。続きは、板の後ろで流れる */
const SHOWN = 2.2;
/** 点数の名前の演出が、結果の板の後ろで続く長さ（秒） */
const BEHIND = 5;
/** 役満のムービーは、結果の板が出たら、この秒数で終える。板の後ろには、あがったときのままの卓が見える */
const CUT = 0.15;

/** その手で見せる、役満の専用の演出。複合していたら、役の数だけ続ける。数え役満は、役を数え終わってから見せる */
export const legendsOf = ({ yakuman, yaku }: Pick<Score, 'yakuman' | 'yaku'>) => yakuman ? yaku.map(({ name }) => name).filter((name) => Object.hasOwn(LEGENDS, name)) : [];

export class Fever {
  #ground: Ground;
  #canvas = document.createElement('canvas');
  #pen = this.#canvas.getContext('2d')!;
  #effects: Effect[] = [];
  #w = 0;
  #h = 0;
  #on = false;
  #frame = 0;
  /** 押して、あがりの演出を飛ばした */
  #skipped = false;
  #scene = false;
  /** 卓の中の演出を、止める */
  #halt = () => {};
  #hot = 0;
  /** 曲の激しさ。立直した人数と、残りの牌の少なさで決まる */
  #heat = 0;
  /** 画面のふちの虹。手が高いほど、濃くて深い。0 なら消えている */
  #lamps = 0;
  #rim = document.createElement('canvas').getContext('2d')!;
  #fade: ImageData | null = null;
  #deep = 0;
  #force = 0;
  #wide = 0;
  #many = false;
  /** 何種類かある場面で、前に出した絵 */
  #shown = new Map<readonly SignName[], SignName>();

  constructor(ground: Ground) {
    this.#ground = ground;
    this.#canvas.id = 'fever';
    this.#canvas.setAttribute('aria-hidden', 'true');
    this.#canvas.hidden = true;
    ground.host.append(this.#canvas);
    const skip = () => { if (this.#scene) this.#skipped = true; };
    this.#canvas.addEventListener('click', skip);
    window.addEventListener('keydown', ({ key }) => { if (key === 'Enter' || key === ' ' || key === 'Escape') skip(); });
  }

  set on(on: boolean) {
    if (on === this.#on) return;
    this.#on = on;
    this.#canvas.hidden = !on;
    if (on) { this.#frame = requestAnimationFrame((time) => this.#draw(time)); return; }
    cancelAnimationFrame(this.#frame);
    this.#halt();
    this.#ground.hush();
    this.#ground.flash(0);
    this.#effects = [];
    this.#stage(false);
    this.#hot = 0;
    this.#light(0);
    this.#ground.sound()?.groove(0);
  }
  get on() { return this.#on; }

  // ---- 場面 ----

  async deal(title: string, honba: number) {
    this.#hot = this.#heat = 0;
    this.#word(honba ? `${title}　${honba} 本場` : title, this.#w / 2, this.#h * 0.4, 1000, 1.25);
    this.#play((sound) => { sound.groove(0); sound.fx('開局', 0.34); });
    await this.#ground.wait(500);
  }

  /** 自分にできることが来た。あがれるときだけ、大きく知らせる */
  chance(win: boolean, tile = -1) {
    if (!win) { this.#play((sound) => sound.fx('できる', 0.3)); return; }
    const omen = this.#next(OMENS);
    this.#moment(omen, { marks: [tile] });
    this.#flash(0.34, 550);
    this.#play((sound) => { sound.kyuin('先バレ', 0.4); sound.fx(omen as Sting, 0.34, sound.now + 0.12); sound.heart(0.8, sound.now + 0.6); });
  }

  /** 自分が振り込んだ */
  async ouch(tile: number) {
    this.#moment('放銃', { marks: [tile] });
    this.#flash(0.45, 100);
    this.#title('放銃', '', 1000);
    this.#play((sound) => { sound.impact(0.8); sound.fall(); sound.fx('放銃', 0.5); });
    await this.#ground.wait(950);
  }

  /** 1 枚切る。牌の音だけ。誰かが立直していれば、残りが減るほど、曲が激しくなる */
  discard(seat: number, left: number) {
    const pan = (this.#ground.front(seat).x / (this.#ground.host.clientWidth || Infinity) - 0.5) * 1.4;
    this.#heat = this.#hot ? Math.min(4, this.#hot + Math.floor((70 - left) / 18)) : 0;
    this.#play((sound) => { sound.clack(1, pan); if (this.#hot) sound.groove(this.#heat); });
  }

  /** 自分の手が、あと 1 枚になった。自分の画面にしか出ない */
  ready() { this.#moment('聴牌'); this.#play((sound) => sound.fx('聴牌', 0.36)); }

  /** 自分の聴牌した手が、どの待ちでもこの点に届く。ほかの人の分は出さない。手の高さがばれるため */
  async promise(title: string) {
    const tier = TITLES.indexOf(rankOf(title)) + 2;
    const life = 1300 + (tier - 2) * 320;
    const sure = this.#next(SURES);
    this.#moment(sure, { n: tier, life: life / 1000 });
    this.#title(`${title}確定`, 'あなた', life);
    this.#flash(BLAZE[tier]! * 0.8, 300);
    this.#play((sound) => { const land = sound.kyuin('確定の先バレ', 0.55, sound.now, 0, tier); sound.pearl(0.5 + tier * 0.08, sound.now + land, tier - 2); sound.fx(sure as Sting, 0.42, sound.now + land); sound.heart(1, sound.now + land + 0.5); });
    await this.#ground.wait(life - 100);
  }

  async call(seat: number, word: string) {
    const { x, y } = this.#ground.front(seat);
    this.#word(word, x, y, 750, word === 'カン' ? 1.35 : 1);
    this.#play((sound) => sound.clap(0.5));
    await this.#ground.wait(480);
  }

  /** 鳴いた牌、抜いた北、めくれたドラが、卓に置かれた */
  laid(name: keyof typeof LAID, marks: readonly number[], seat = 0) {
    this.#moment(name, { marks, seat });
    const { name: one, at, gain } = LAID[name];
    this.#play((sound) => sound.fx(one, gain, sound.now + at / this.#ground.speed()));
  }
  /** 打ちかけの局の、途中から見る。もう立直している人の数を伝える */
  join(riichis: number) { this.#hot = riichis; }

  async riichi(seat: number, name: string) {
    this.#hot++;
    // 一度、全部止める
    this.#play((sound) => sound.groove(0));
    await this.#ground.wait(260);
    this.#moment('立直', { seat, n: this.#hot, color: tint(seat) });
    this.#play((sound) => { sound.riser(0.42, 0.7); sound.fx('引き金', 0.5); });
    await this.#ground.wait(420);
    this.#title('立直', name, 1800);
    this.#flash(0.5);
    this.#play((sound) => { sound.impact(1); sound.kyuin('立直', 1.15, sound.now + 0.03, 0, 3); sound.fx(reachOf(this.#hot), 0.5, sound.now + 0.12); });
    await this.#ground.wait(1500);
  }

  /** 立直した人が引くたびに、少しだけ待たせる */
  async tense(seat: number) {
    this.#moment('待つ', { seat, color: tint(seat) });
    this.#play((sound) => { sound.heart(0.7); sound.fx('待つ', 0.22); });
    await this.#ground.wait(150);
  }

  /**
   * あがり。あがり牌に落ちる光、点数の名前の演出、の順に 1 回ずつ見せて、すぐ結果の板に渡す。
   * 役と点は、結果の板の上で数える（count）。ここで先に見せると、結果が 2 回になるため
   */
  async win({ winners }: Result) {
    this.#skipped = false;
    this.#play((sound) => sound.groove(0));
    const gone = () => this.#gone();
    this.#clear();
    const top = Math.max(...winners.map(({ score }) => tierOf(score)));
    // 満貫より下は、あがり牌に細い光が降りるだけ。派手な音も出さない
    if (top < 2) { this.#moment('あがり', { marks: [winners[0]!.tile] }); this.#play((sound) => sound.clack(1.6)); await this.#ground.wait(winOf(top).tail); return; }
    this.#stage(true);
    if (winners.length > 1) await this.#together(winners.map(({ player }) => player), winners[0]!.tile, gone);
    // 1. あがり牌に光が落ちる。同じ牌で何人あがっても、1 回だけ
    if (!gone()) await this.#strike(winners[0]!.tile, top, gone);
    let flown = false;
    for (const { hand, melds, tile, score } of winners) {
      if (gone()) break;
      const tier = tierOf(score);
      const legends = legendsOf(score);
      const all = [...hand, ...melds.flatMap((meld) => meld.tiles), tile];
      // 2. 役満は、牌が飛び上がってから、専用の演出に入る。2 人とも役満でも、複合していても、飛ぶのは 1 回だけ
      if (tier > 5 && !flown && !gone()) { flown = true; await this.#launch(tile, all, gone); }
      // 3. 役満は、役ごとの演出。複合していたら、役の数だけ続けて、「2 倍役満」で締める
      for (const [i, name] of legends.entries()) if (!gone()) await this.#legend(name, tile, all, i + 1 < legends.length, gone);
      if (gone() || !score.title || legends.length === 1) continue;
      // 満貫からは、点数の名前ごとの演出。数え役満には、専用のものがある
      if (score.title === '数え役満') { await this.#legend(score.title, tile, all, false, gone); continue; }
      const { show, hit, cues } = RANKS[rankOf(score.title)]!;
      this.#play((sound) => { const at = sound.now + hit / this.#ground.speed(); sound.kyuin('発表', 1, at, 0, tier); sound.fx('発表', 0.5, at, { way: Math.min(4, Math.max(0, tier - 2)) }); });
      await this.#named(score.title, rankOf(score.title), { hero: tile, tier, life: show + (tier > 5 ? CUT : BEHIND), cue: hit, hand: [tile] }, show, cues, gone, tier > 5 ? undefined : 0.745);
    }
    this.#stage(false);
    // 流れている演出は止めずに、結果の板の後ろで続ける。飛ばしたら、すぐ片付ける
    if (gone()) { this.#clear(); this.#ground.flash(0); } else { this.#effects = []; this.#light(0); }
  }
  /** 結果の板を閉じた。後ろで続いていた演出を、片付ける */
  rest() { this.#clear(); this.#ground.flash(0); }

  /**
   * 結果の板の上で、役を 1 つずつ足しながら、点を数える。paint は、役を rows 個まで、点を part（0 から 1）まで見せる。
   * 板はもう使えるので、待たせない。途中で閉じたら、そこでやめる
   */
  async count(winners: Result['winners'], paint: (rows: number, part: number) => void, closed: () => boolean) {
    const { still, speed, wait } = this.#ground;
    const tier = Math.max(...winners.map(({ score }) => tierOf(score)));
    const { power } = winOf(tier);
    const rows = Math.max(...winners.map(({ score }) => score.yaku.length));
    const long = countOf(tier, rows);
    if (tier < 2) { paint(rows, 1); this.#play((sound) => { sound.fx('小さな勝ち', 0.3); sound.song(tier); }); return; }
    this.#play((sound) => { sound.fx('板', 0.5); sound.kyuin('掛け声', 0.8, sound.now + 0.05, 0, tier); });
    let [t, last, shown, ticks] = [0, performance.now(), 0, 0];
    while (!still && t < long) {
      const part = t / long;
      const now = Math.min(rows, 1 + Math.floor((part / 0.8) * rows));
      paint(now, ease(part));
      if (now > shown) { shown = now; this.#play((sound) => { sound.impact(power * 0.4); sound.fx('役', 0.42, sound.now, { way: Math.min(7, now - 1) }); if (now === rows) sound.kyuin('役', 0.7, sound.now, Math.min(4, now), 1); }); }
      if (t > ticks * 92) { ticks++; this.#play((sound) => sound.fx('数える', 0.24, sound.now, { way: Math.min(5, Math.floor(part * 6)), pan: Math.random() * 1.2 - 0.6 })); }
      await wait(16);
      if (closed()) return;
      const time = performance.now();
      t += (time - last) * speed();
      last = time;
    }
    paint(rows, 1);
    // 数え終わると、勝ちの曲が始まる。結果を見ているあいだ、ずっと続く
    this.#play((sound) => {
      sound.impact(power + 0.2);
      sound.fx('数え終わり', 0.5);
      sound.promote(tier - 2, 0.6);
      sound.fx('昇格', 0.45, sound.now, { way: tier - 2 });
      sound.song(tier);
      if (tier > 2) sound.kyuin('余韻', 0.9, sound.now + 0.9, tier);
    });
    for (let n = 0; n < 4; n++) { await wait(840); if (closed()) return; this.#play((sound) => sound.fx('花火', 0.26 + tier * 0.02, sound.now, { pan: Math.random() * 1.2 - 0.6 })); }
  }

  /** 点が動く。点棒が、払う席から、もらう席へ飛ぶ。返す関数を呼ぶと、途中でも片付く */
  pay(flows: readonly Payment[], tier: number): () => void {
    if (!this.#on) return () => {};
    this.#moment('点棒', { flows, n: tier });
    const late = LAND.from / this.#ground.speed();
    this.#play((sound) => sound.fx('点棒', 0.26 + tier * 0.04, sound.now + late));
    if (hasChange(flows)) this.#play((sound) => sound.fx('点棒', 0.22, sound.now + (PAY.back + PAY.fly) / this.#ground.speed()));
    if (tier > 1) this.#ground.flash(BLAZE[tier]! * 0.4, late * 1000);
    return () => { this.#ground.hush(); this.#ground.flash(0); };
  }

  /** もう見せなくてよい。飛ばしたか、「演出」を切った */
  #gone() { return !this.#on || !this.#ground.live() || this.#skipped; }
  /** 待つ。gone になったら、すぐ切り上げる */
  async #pause(time: number, gone: () => boolean) { for (let left = time; left > 0 && !gone(); left -= 250) await this.#ground.wait(Math.min(250, left)); }

  /** 画面が、古いテレビのように、線になって落ちる。しばらく、何も起きない */
  async #blackout(time: number, gone: () => boolean) {
    this.#play((sound) => { sound.fx('暗転', 0.5); sound.cut(time / 1000 / this.#ground.speed() - 0.1); });
    this.#add(time + 60, (age) => this.#off(age));
    await this.#pause(time, gone);
  }

  /** 役満の入り口。牌が、元の大きさのまま飛び上がる。動きを減らす設定では、飛ばさずに、すぐ役の演出に入る */
  async #launch(tile: number, hand: readonly number[], gone: () => boolean) {
    if (this.#ground.still) return;
    // 光があふれるのは、その前と、そのあとの演出にまかせて、飛んでいく牌を見せる
    const { life, off } = LAUNCH;
    this.#light(6);
    await this.#named('', '打ち上げ', { hero: tile, tier: 1, life, cue: off, hand, hold: true }, life, [{ at: 0, play: (sound) => sound.fx('打ち上げ', 0.56) }], gone);
  }

  /** 役満の、役ごとの演出 */
  async #legend(name: string, tile: number, hand: readonly number[], hold: boolean, gone: () => boolean) {
    const { life, hit, cues } = LEGENDS[name]!;
    this.#light(6);
    const show = Math.min(life, hit + SHOWN);
    await this.#named(name, name, { hero: tile, tier: 6, life: hold ? life : show + CUT, cue: hit, hand, hold }, show, cues, gone);
  }

  /** 名前の付いた演出を、卓の中で見せる。show 秒たったら、次へ進む。名前は、cue 秒に、下に重ねる。y は、字の高さ。卓や手牌が見えているときは、手牌に重ねない */
  async #named(title: string, name: string, play: Play, show: number, cues: readonly { at: number; play(sound: Sound): void }[], gone: () => boolean, y = 0.885) {
    const { still, speed, wait } = this.#ground;
    // 「速く」を途中で押しても、絵と音がずれないように、1 つの時計で進める
    let [t, last] = [0, performance.now()];
    const clock = () => { const now = performance.now(); t += ((now - last) / 1000) * speed(); last = now; return t; };
    this.#effects = [];
    this.#perform(name as ActName, play);
    let lit = false;
    this.#add(600_000, () => {
      if (!lit && t >= play.cue) { lit = true; this.#flash(BLAZE[play.tier]! * 1.15); }
      const on = still ? 1 : clamp((t - play.cue) * 5) * clamp((show - t) * 4);
      if (!on) return;
      const pen = this.#pen;
      const size = Math.min(this.#h * 0.13, (this.#w * 0.8) / Math.max(3, title.length));
      pen.save();
      pen.globalAlpha = on;
      this.#big(title, this.#w / 2, this.#h * y + (1 - on) * size * 0.25, size, 'red');
      pen.restore();
    });
    const todo = [...cues].sort((a, b) => a.at - b.at);
    while (clock() < show && !gone()) {
      while (todo[0] && todo[0].at <= t) this.#play(todo.shift()!.play);
      // 「速く」では、待つ時間も縮む
      await wait(30);
    }
  }

  /** 2 人、3 人が、同じ 1 枚で同時にロンした。それぞれの席から、その牌に光が走る。字は出さない */
  async #together(players: readonly number[], tile: number, gone: () => boolean) {
    const { speed } = this.#ground;
    const count = players.length;
    this.#clear();
    this.#moment(count > 2 ? '三つ巴' : '挟み撃ち', { marks: [tile], rivals: players.map((seat) => ({ seat, color: tint(seat) })) });
    this.#play((sound) => { sound.together(count, speed()); sound.fx(count > 2 ? '三家和' : 'ダブロン', 0.5); });
    this.#flash(count > 2 ? 0.95 : 0.8, count > 2 ? 1350 : 420);
    await this.#pause(count > 2 ? 3000 : 1900, gone);
  }

  /**
   * あがった瞬間。あがり牌のあるところに、そのまま光が落ちる。牌は動かさず、大きくもしない。
   * 満貫からは、光が太くなり、ふちが虹に光って、確定の音が重なる。点数を出す前なので、字は 1 つも出さない
   */
  async #strike(tile: number, tier: number, gone: () => boolean) {
    const { still, speed } = this.#ground;
    const { freeze, peak, tail, power } = winOf(tier);
    if (freeze) await this.#blackout(freeze, gone);
    if (gone()) return;
    this.#light(tier);
    this.#moment('あがり', { marks: [tile], n: tier, life: (peak + tail) / 1000 });
    this.#play((sound) => {
      const rate = speed() * 1000;
      sound.clack(1.8);
      sound.fx('最後の牌', 0.4);
      // キュイーンと伸びるところを、光の落ちるところに合わせる
      const land = sound.now + Math.max(landOf(tier - 2), peak / rate);
      sound.jackpot(tier - 2, (peak + tail) / rate, land - landOf(tier - 2));
      sound.impact(power * 0.6, land);
      sound.fx(hitOf(tier), 0.5, land + 0.2);
    });
    this.#flash(BLAZE[tier]!, peak);
    await this.#pause(peak, gone);
    if (gone()) return;
    if (!still && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(Array.from({ length: tier * 2 }, () => [90, 50]).flat());
    await this.#pause(tail, gone);
  }
  /** 画面じゅうに光があふれる。「速く」なら、待つ時間も縮む */
  #flash(power: number, late = 0) { this.#ground.flash(power, late / this.#ground.speed()); }
  /** 卓の中の演出を流す。前のものが流れていたら、そこから続ける */
  #perform(name: ActName, play: Play) {
    this.#halt = this.#ground.perform(name, { ...play, speed: this.#ground.speed });
  }

  #moment(name: MomentName, cue: Cue = {}) { this.#ground.moment(name, { ...cue, speed: this.#ground.speed }); }

  /** 流局。flow は、流し満貫の人。three は、三家和の 3 人と、その 1 枚 */
  async nothing(title: string, three?: { players: readonly number[]; tile: number }, flow = 0) {
    this.#play((sound) => sound.groove(0));
    if (three) {
      this.#skipped = false;
      this.#stage(true);
      await this.#together(three.players, three.tile, () => this.#gone());
      this.#clear();
      this.#stage(false);
    }
    this.#moment(title === '流し満貫' ? title : /^流/.test(title) ? '流局' : '途中流局', { seat: flow });
    this.#play((sound) => sound.fx(/^流/.test(title) ? '流局' : '途中流局', 0.4));
    this.#word(title, this.#w / 2, this.#h * 0.42, 1300, 1.4);
    await this.#ground.wait(1300);
    this.#clear();
  }

  #clear() { this.#halt(); this.#ground.hush(); this.#effects = []; this.#light(0); }
  /** ふちと、上の帯の虹。0 なら消す */
  #light(tier: number) { this.#lamps = tier; document.documentElement.classList.toggle('jackpot', this.#lamps > 0); }
  /** あがりの演出のあいだだけ、押すと飛ばせるようにする */
  #stage(on: boolean) {
    // 見本では、まだ 1 コマも描いていない。場所を決める前に、大きさを測っておく
    [this.#w, this.#h] = [this.#ground.host.clientWidth, this.#ground.host.clientHeight];
    this.#scene = on; this.#canvas.style.pointerEvents = on ? 'auto' : ''; this.#canvas.style.cursor = on ? 'pointer' : '';
  }

  // ---- 部品 ----

  #add(life: number, draw: Effect['draw']) { this.#effects.push({ born: performance.now(), life, draw }); if (this.#effects.length > 60) this.#effects.shift(); }

  #next(from: readonly SignName[]) { const name = pick(from, this.#shown.get(from)); this.#shown.set(from, name); return name; }
  /** 点と、点数の名前。結果の画面と同じ、牌の象牙色と朱だけで書く */
  #big(text: string, x: number, y: number, size: number, ink: 'ivory' | 'red') {
    const pen = this.#pen;
    pen.font = `${ink === 'red' ? `900 ${size}px ${FONT}` : `700 ${size}px ${FACE}`}`;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.lineJoin = 'round';
    pen.lineWidth = size * 0.1;
    pen.strokeStyle = '#16171a';
    pen.strokeText(text, x, y);
    pen.fillStyle = ink === 'red' ? '#f45b3f' : '#f7f2e4';
    pen.fillText(text, x, y);
  }
  #plain(text: string, x: number, y: number, size: number, color = '#fbf6e9') {
    const pen = this.#pen;
    pen.font = `900 ${size}px ${FACE}`;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.lineJoin = 'round';
    pen.lineWidth = size * 0.2;
    pen.strokeStyle = '#16171a';
    pen.strokeText(text, x, y);
    pen.fillStyle = color;
    pen.fillText(text, x, y);
  }
  /** 小さめの一言。帯も揺れもなし */
  #word(text: string, x: number, y: number, life: number, scale = 1) {
    this.#add(life, (_, part) => {
      const pen = this.#pen;
      const size = Math.min(46, this.#w / 11) * scale;
      const half = (text.length * size) / 2 + 14;
      pen.save();
      pen.globalAlpha = clamp((1 - part) * 4);
      pen.translate(Math.min(this.#w - half, Math.max(half, x)), y);
      this.#big(text, 0, 0, size * 1.15, 'ivory');
      pen.restore();
    });
  }
  /** 卓の中の演出に重ねる、大きな字。上のほうに出して、卓を隠さない */
  #title(text: string, sub: string, life: number) {
    this.#add(life / this.#ground.speed(), (age, part) => {
      const pen = this.#pen;
      const size = Math.min(this.#h * 0.15, this.#w * 0.2);
      pen.save();
      pen.globalAlpha = (this.#ground.still ? 1 : clamp((age - 60) / 160)) * clamp((1 - part) * 5);
      this.#big(text, this.#w / 2, this.#h * 0.2, size, 'red');
      if (sub) this.#plain(sub, this.#w / 2, this.#h * 0.2 - size * 0.8, size * 0.26);
      pen.restore();
    });
  }
  /** 画面のふちから、内側へとけていく光。粒も、線も、色の境目もない。色は 1 周で 1 回だけ変わり、ゆっくり流れる */
  #glow(time: number, rainbow: boolean, deep: number, force: number) {
    const [w, h] = [this.#w, this.#h];
    if (!w || !h || force < 0.005) return;
    // ぼけた光なので、小さく描いて、広げる
    const k = 128 / Math.max(w, h);
    const [sw, sh] = [Math.max(8, Math.round(w * k)), Math.max(8, Math.round(h * k))];
    const { canvas } = this.#rim;
    if (canvas.width !== sw || canvas.height !== sh || this.#deep !== deep) {
      [canvas.width, canvas.height, this.#deep] = [sw, sh, deep];
      const fade = this.#rim.createImageData(sw, sh);
      const reach = deep * k;
      // 角を丸くした四角からの近さ。ふちで濃く、内側へなめらかに薄くなる
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
        const [a, b] = [Math.max(0, 1 - Math.min(x, sw - 1 - x) / reach), Math.max(0, 1 - Math.min(y, sh - 1 - y) / reach)];
        const near = Math.min(1, Math.hypot(a, b));
        fade.data[(y * sw + x) * 4 + 3] = 255 * near * near * (3 - 2 * near) * (0.35 + 0.65 * near);
      }
      this.#fade = fade;
    }
    const rim = this.#rim;
    rim.putImageData(this.#fade!, 0, 0);
    rim.globalCompositeOperation = 'source-in';
    if (rainbow) {
      const ring = rim.createConicGradient(this.#ground.still ? 0 : (time / FLOW) * Math.PI * 2, sw / 2, sh / 2);
      for (let i = 0; i <= 24; i++) ring.addColorStop(i / 24, hueOf(i * 15));
      rim.fillStyle = ring;
    } else rim.fillStyle = '#f0455c';
    rim.fillRect(0, 0, sw, sh);
    rim.globalCompositeOperation = 'source-over';
    const pen = this.#pen;
    pen.save();
    pen.globalAlpha = Math.min(1, force);
    pen.globalCompositeOperation = 'lighter';
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(canvas, 0, 0, w, h);
    pen.restore();
  }
  /** 画面が線になって、点になって、消える */
  #off(age: number) {
    const pen = this.#pen;
    const [w, h] = [this.#w, this.#h];
    const shut = this.#ground.still ? 1 : ease(age / 170);
    pen.save();
    pen.fillStyle = '#000';
    const open = (h / 2) * (1 - shut);
    pen.fillRect(0, 0, w, h / 2 - open);
    pen.fillRect(0, h / 2 + open, w, h / 2 - open);
    const thin = clamp(1 - (age - 150) / 260);
    if (age > 90 && thin > 0 && !this.#ground.still) { pen.fillStyle = '#eafcff'; pen.fillRect(w / 2 - (w / 2) * thin, h / 2 - 2, w * thin, 4); }
    pen.restore();
  }

  // ---- 毎コマ ----

  #draw(time: number) {
    if (!this.#on) return;
    this.#frame = requestAnimationFrame((next) => this.#draw(next));
    const { host } = this.#ground;
    const scale = Math.min(2, devicePixelRatio);
    const [w, h] = [host.clientWidth, host.clientHeight];
    if (w !== this.#w || h !== this.#h || this.#canvas.width !== Math.round(w * scale)) { [this.#w, this.#h] = [w, h]; this.#canvas.width = Math.round(w * scale); this.#canvas.height = Math.round(h * scale); }
    const pen = this.#pen;
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    pen.clearRect(0, 0, w, h);

    this.#edge(time);
    const now = performance.now();
    this.#effects = this.#effects.filter(({ born, life }) => now - born < life);
    for (const { born, life, draw } of [...this.#effects]) { const age = Math.max(0, now - born); draw(age, clamp(age / life)); }

    if (this.#scene) this.#plain('SKIP ▶▶', w / 2, h - 20, 15, '#d8d2ea');
  }

  /** 画面のふちの光。立直のあいだは赤く、2 人からと、満貫からのあがりでは、虹になる。急につけたり消したりしない */
  #edge(time: number) {
    const side = Math.min(this.#w, this.#h);
    // 濃さは、曲の激しさと、手の高さだけで決まる。脈のように明るさを変えると、画面酔いの元になる
    const goal = this.#lamps ? 0.62 + this.#lamps * 0.05 : this.#hot ? 0.2 + this.#heat * 0.13 : 0;
    this.#force += (goal - this.#force) * (this.#ground.still ? 1 : 0.08);
    if (goal) [this.#wide, this.#many] = [Math.round(side * (this.#lamps ? 0.13 + this.#lamps * 0.016 : 0.15)), this.#lamps > 0 || this.#hot > 1];
    this.#glow(time, this.#many, this.#wide, this.#force);
  }

  /** 音を鳴らす。見えていないときは鳴らさない */
  #play(work: (sound: Sound) => void) { const sound = this.#ground.sound(); if (sound && !document.hidden) work(sound); }
}
