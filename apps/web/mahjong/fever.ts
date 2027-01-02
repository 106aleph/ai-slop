// 派手な演出。ふだんは静かにしておいて、立直とあがりだけを大きくする。ずっと派手だと、派手に見えないため。
// 自分で打つときも、全自動のときも出る。卓の上に 1 枚かぶせて描く。進行も点も変えない。
// 光は強く点滅させない。画面が白くなるのは、あいだを 1 秒あける。動きを減らす設定では、絵を止めて見せる。
// 画面とカメラは、くり返し揺らさない。拡大と縮小もくり返さない。画面酔いの元になるため、設定に関係なく、だれにも出さない。迫力は、牌、光、音で出す。
// 場面ごとの絵は scenes.ts、役満の絵は yakuman.ts にある。ここに残した部品も、なるべく 1 つの場面だけで使う。
import type { Result } from './game.ts';
import type { Score } from './score.ts';
import { callOf, reachOf } from './cues.ts';
import type { Effect as Sting } from './effects.ts';
import type { Sound } from './sound.ts';
import { RANKS, rankOf } from './ranks.ts';
import type { MomentName } from './moments.ts';
import type { Cue } from './table.ts';
import type { ActName, Play } from './theatre.ts';
import { OMENS, pick, prizeOf, SCENES, SURES, type SceneName, type Stage } from './scenes.ts';
import { LEGENDS } from './yakuman.ts';

export interface Ground {
  host: HTMLElement;
  front(seat: number): { x: number; y: number };
  /** 牌が、画面のどこに、どのくらいの幅で見えるか。卓になければ null */
  spot(tile: number): { x: number; y: number; wide: number } | null;
  sprite(tile: number): HTMLCanvasElement;
  /** 3D の卓の中で、演出を流す。返す関数で、止める */
  perform(name: ActName, play: Play): () => void;
  /** 対局の途中の、短い演出を流す。カメラは動かさず、待たせない */
  moment(name: MomentName, cue: Cue): void;
  hush(): void;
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
interface Bit { x: number; y: number; vx: number; vy: number; turn: number; spin: number; size: number; color: string; sprite?: HTMLCanvasElement | undefined; ball?: boolean; born: number; life: number; fall: number }
/** あがり牌。卓の上の場所 from から、見せる場所 to へ浮き上がる。leapt は浮いた時刻、hit は最後に光った時刻 */
interface Hero { sprite: HTMLCanvasElement; from: { x: number; y: number; wide: number }; leapt: number; hit: number; tier: number }
interface Board { who: string; /** ツモかロン */ word: string; tiles: HTMLCanvasElement[]; laid: number; yaku: string[]; han: number; /** 満貫、跳満、役満など */ stamp: string; total: number; born: number; hit: number }
type Paint = 'gold' | 'fire' | 'ice' | 'rainbow';

const SEATS = ['#ff3b6b', '#2fa8ff', '#33d17a', '#b06bff'];
const FONT = '"Hiragino Mincho ProN", "Yu Mincho", YuMincho, "Noto Serif JP", "Noto Serif CJK JP", serif';
const FACE = '"Hiragino Sans", "Yu Gothic", "BIZ UDPGothic", "Noto Sans JP", "Noto Sans CJK JP", sans-serif';
const PAINTS: Record<Paint, string[]> = {
  gold: ['#fffbd0', '#ffd93b', '#ff9500', '#fff2a8', '#d96a00'],
  fire: ['#fff3a0', '#ff9a1f', '#ff2d2d', '#ffb13b', '#b3001b'],
  ice: ['#ffffff', '#a8ecff', '#2fa8ff', '#d8f7ff', '#1456c0'],
  rainbow: ['#ff4d6d', '#ffb02e', '#fff04d', '#3ddc84', '#35b6ff', '#b06bff'],
};
const tint = (seat: number) => Number.parseInt(SEATS[seat]!.slice(1), 16);
const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 4;
const clamp = (t: number) => Math.min(1, Math.max(0, t));
const any = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;

/** その翻と符で、どこまで届いたか。満貫より下なら空 */
export const limitOf = (han: number, fu: number) => han >= 13 ? '数え役満' : han >= 11 ? '三倍満' : han >= 8 ? '倍満' : han >= 6 ? '跳満' : fu * 2 ** (han + 2) >= 2000 ? '満貫' : '';

/** 満貫から役満までの段。2 が満貫、6 が役満。満貫より下は 0 */
export const stepOf = (title: string) => ({ '': 0, 満貫: 2, 跳満: 3, 倍満: 4, 三倍満: 5 } as Record<string, number>)[title] ?? 6;

/** 点の高さ。0 が安い手で、2 が満貫、6 が役満 */
export const tierOf = ({ basic, yakuman }: Pick<Score, 'basic' | 'yakuman'>) => yakuman || basic >= 8000 ? 6 : basic >= 6000 ? 5 : basic >= 4000 ? 4 : basic >= 3000 ? 3 : basic >= 2000 ? 2 : basic >= 960 ? 1 : 0;
/** 満貫からは、あがった瞬間に、光と音だけで知らせる。手の高さを先に言わないように、字は出さない。点が高いほど、長くて、何度も叩きつける。三倍満からは、先に画面が落ちる。時間はミリ秒 */
export const jackpotOf = (tier: number) => ({
  freeze: [0, 0, 0, 0, 0, 1300, 2000][tier]!,
  shout: [0, 0, 2000, 2800, 3700, 4600, 5700][tier]!,
  /** 何回叩きつけるか */
  slams: [0, 0, 1, 1, 3, 4, 5][tier]!,
});
/** 高いほど、長くなる。時間はミリ秒 */
export const planOf = (tier: number) => ({
  hearts: tier > 1 ? tier : 0,
  /** 満貫からは、牌を叩きつける前に、ためる */
  charge: tier > 1 ? tier * 260 - 250 : 0,
  lay: [22, 30, 36, 40, 44, 48, 52][tier]!,
  /** 役を 1 つ、一覧に足すあいだ */
  yaku: [200, 240, 300, 330, 360, 400, 460][tier]!,
  roll: 10 + tier * 5,
  /** 花火を、曲に合わせて何回り上げるか */
  laps: [0, 1, 1, 2, 2, 3, 4][tier]!,
  power: 0.55 + tier * 0.13,
});

/** その手で見せる、役満の専用の演出。複合していたら、役の数だけ続ける。数え役満は、役を数え終わってから見せる */
export const legendsOf = ({ yakuman, yaku }: Pick<Score, 'yakuman' | 'yaku'>) => yakuman ? yaku.map(({ name }) => name).filter((name) => Object.hasOwn(LEGENDS, name)) : [];

export class Fever {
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
  /** 押して、あがりの演出を飛ばした */
  #skipped = false;
  #scene = false;
  #hero: Hero | null = null;
  /** 卓の中の演出を、止める */
  #halt = () => {};
  #hot = 0;
  /** 曲の激しさ。立直した人数と、残りの牌の少なさで決まる */
  #heat = 0;
  /** 画面のふちを回る電球。点の高さで、色が変わる。0 なら消えている */
  #lamps = 0;
  /** 何種類かある場面で、前に出した絵 */
  #shown = new Map<readonly SceneName[], SceneName>();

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
    if (on) { this.#last = performance.now(); this.#frame = requestAnimationFrame((time) => this.#draw(time)); return; }
    cancelAnimationFrame(this.#frame);
    this.#halt();
    this.#ground.hush();
    this.#effects = [];
    this.#bits = [];
    this.#hero = null;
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
  chance(win: boolean) {
    if (!win) { this.#play((sound) => sound.fx('できる', 0.3)); return; }
    this.#dark(1300);
    const omen = this.#next(OMENS);
    this.#show(omen, 1300);
    this.#play((sound) => { sound.kyuin('先バレ', 0.4); sound.fx(omen as Sting, 0.34, sound.now + 0.12); sound.heart(0.8, sound.now + 0.6); });
  }

  /** 自分が振り込んだ */
  async ouch(tile: number) {
    this.#moment('放銃', { marks: [tile] });
    this.#title('放銃', '', 1000);
    this.#play((sound) => { sound.impact(0.8); sound.fall(); sound.fx('放銃', 0.5); });
    await this.#ground.wait(950);
  }

  /** 1 枚切る。牌の音だけ。誰かが立直していれば、残りが減るほど、曲が激しくなる */
  discard(seat: number, left: number) {
    const pan = (this.#ground.front(seat).x / this.#w - 0.5) * 1.4;
    this.#heat = this.#hot ? Math.min(4, this.#hot + Math.floor((70 - left) / 18)) : 0;
    this.#play((sound) => { sound.clack(1, pan); if (this.#hot) sound.groove(this.#heat); });
  }

  /** 自分の手が、あと 1 枚になった。自分の画面にしか出ない */
  ready() { this.#moment('聴牌'); this.#play((sound) => sound.fx('聴牌', 0.36)); }

  /** 自分の聴牌した手が、どの待ちでもこの点に届く。ほかの人の分は出さない。手の高さがばれるため */
  async promise(title: string) {
    const tier = ['満貫', '跳満', '倍満', '三倍満'].includes(title) ? ['満貫', '跳満', '倍満', '三倍満'].indexOf(title) + 2 : 6;
    const life = 1300 + (tier - 2) * 320;
    this.#dark(life);
    const sure = this.#next(SURES);
    this.#show(sure, life, { text: `${title}確定`, sub: 'あなた', n: tier });
    this.#play((sound) => { const land = sound.kyuin('確定の先バレ', 0.55, sound.now, 0, tier); sound.pearl(0.5 + tier * 0.08, sound.now + land, tier - 2); sound.fx(sure as Sting, 0.42, sound.now + land); sound.heart(1, sound.now + land + 0.5); });
    await this.#ground.wait(life - 100);
  }

  async call(seat: number, word: string) {
    const { x, y } = this.#ground.front(seat);
    this.#word(word, x, y, 750, word === 'カン' ? 1.35 : 1);
    this.#play((sound) => { sound.clap(0.5); sound.fx(callOf(word), word === 'カン' ? 0.55 : 0.42); });
    await this.#ground.wait(480);
  }

  /** 鳴いた牌、抜いた北、めくれたドラが、卓に置かれた */
  laid(name: 'ポン' | 'チー' | 'カン' | '北' | 'ドラ', marks: readonly number[], seat = 0) { this.#moment(name, { marks, seat }); }
  /** 牌が配られた */
  dawn() { this.#moment('開局'); }

  async riichi(seat: number, name: string) {
    this.#hot++;
    // 一度、全部止める
    this.#play((sound) => sound.groove(0));
    await this.#ground.wait(260);
    this.#moment('立直', { seat, n: this.#hot, color: tint(seat) });
    this.#play((sound) => { sound.riser(0.42, 0.7); sound.fx('引き金', 0.5); });
    await this.#ground.wait(420);
    this.#title('立直', name, 1800);
    this.#play((sound) => { sound.impact(1); sound.kyuin('立直', 1.15, sound.now + 0.03, 0, 3); sound.fx(reachOf(this.#hot), 0.5, sound.now + 0.12); });
    await this.#ground.wait(1500);
  }

  /** 立直した人が引くたびに、少しだけ待たせる */
  async tense(seat: number) {
    this.#moment('待つ', { seat, color: tint(seat) });
    this.#play((sound) => { sound.heart(0.7); sound.fx('待つ', 0.22); });
    await this.#ground.wait(150);
  }

  /** あがり。卓の中で、あがり牌の演出を見せて、点数の板を出して、花火を上げる。卓の中の演出のあとに、平らな絵は重ねない */
  async win(result: Result, names: readonly string[]) {
    const tsumo = result.from === null;
    const { wait, sprite } = this.#ground;
    this.#skipped = false;
    this.#stage(true);
    this.#play((sound) => sound.groove(0));
    const gone = () => !this.#on || !this.#ground.live() || this.#skipped;
    if (result.winners.length > 1) await this.#together(result.winners.map(({ player }) => player), result.winners[0]!.tile, result.from ?? 0, gone);
    for (const [order, { player, hand, melds, tile, score, points }] of result.winners.entries()) {
      if (gone()) break;
      this.#clear();
      const tier = tierOf(score);
      const legends = legendsOf(score);
      const counted = score.title === '数え役満';
      // 本物の役満は、役ごとの専用の演出が続くので、ためるところは省く
      const plan = legends.length ? { ...planOf(tier), hearts: 0, charge: 0 } : planOf(tier);
      const { power, charge } = plan;
      const all = [...hand, ...melds.flatMap((meld) => meld.tiles), tile];
      const { scene, n } = prizeOf(tile);

      // 0. 満貫からは、あがった瞬間に、光と音。そのあと、音も動きも止める。次を大きく見せるため
      if (tier > 1) { await this.#jackpot(tile, tier, true, gone); if (gone()) break; await wait(260 + tier * 70); }
      if (gone()) break;
      if (charge) this.#perform('ため', { hero: tile, tier, life: (plan.hearts * 440 + charge) / 1000, cue: plan.hearts * 0.44, beats: plan.hearts, hold: !order });
      // 1. 心臓が鳴るあいだに、少しずつ寄る
      for (let beat = 0; beat < plan.hearts && !gone(); beat++) { this.#play((sound) => sound.heart(0.8 + beat * 0.08)); await wait(440); }
      if (gone()) break;
      // 2. 光を集めて、ためる
      if (charge) this.#play((sound) => sound.riser(charge / 1000, power));
      for (let left = charge; left > 0 && !gone(); left -= 500) await wait(Math.min(500, left));
      if (gone()) break;

      // 3. あがり牌を叩きつけると、牌の種類ごとに、違うことが起きる。中なら、ビームを撃つ
      // 2 人目からは、同じ牌なので、くり返さない
      const proof = order ? 0 : 1380 + tier * 70 + (charge ? 700 : 0);
      const peak = charge ? 850 : 560;
      if (proof) {
        this.#perform(scene, { hero: tile, tier, life: proof / 1000, cue: peak / 1000, beats: n, hold: legends.length > 0 });
        const speed = this.#ground.speed() * 1000;
        this.#play((sound) => { sound.clack(1.8); sound.impact(power * 0.6); if (scene === '中') sound.beam(peak / speed, (proof - peak - 420) / speed); else sound.prize(scene, n, this.#ground.speed(), sound.now + (peak - 300) / speed); });
        await wait(peak);
        if (gone()) break;
        await wait(proof - peak);
        if (gone()) break;
      }
      // 役満は、続けて、役ごとの演出を見せる。複合していたら、役の数だけ続ける
      for (const [i, name] of legends.entries()) { await this.#legend(name, tile, all, i + 1 < legends.length, gone); if (gone()) break; }
      if (gone()) break;
      this.#halt();

      // 4. 板を出して、手を並べて、あがり牌を最後に置く。鳴いた牌も、いっしょに並べる
      const rest = [...hand, ...melds.flatMap((meld) => meld.tiles)];
      const tiles = [...rest, tile].map((one) => sprite(one));
      const board: Board = { who: names[player]!, word: tsumo ? 'ツモ' : 'ロン', tiles, laid: 0, yaku: [], han: 0, stamp: '', total: 0, born: performance.now(), hit: performance.now() };
      this.#add(300_000, () => this.#board(board));
      this.#play((sound) => { sound.impact(power * 0.8); sound.fx('板', 0.55); if (tier) sound.kyuin('掛け声', 1, sound.now + 0.05, 0, tier); });
      await wait(260);
      for (let i = 0; i < rest.length && !gone(); i++) { board.laid++; this.#play((sound) => sound.clack(0.9, (i / rest.length - 0.5) * 1.4)); await wait(plan.lay); }
      if (gone()) break;
      await wait(120);
      board.laid++;
      this.#play((sound) => { sound.clack(1.6); sound.impact(power * 0.6); sound.fx('最後の牌', 0.45); });
      await wait(240);

      // 5. 役を 1 つずつ、一覧に足す。満貫、跳満、倍満と上がるたびに、音を 1 段ずつ足していく
      this.#counting = true;
      this.#light(0);
      for (const [step, one] of score.yaku.entries()) {
        if (gone()) break;
        const heavy = score.yakuman > 0 || one.han > 1;
        board.yaku.push(score.yakuman ? one.name : `${one.name}　${one.han}`);
        board.han += score.yakuman ? 0 : one.han;
        board.hit = performance.now();
        this.#play((sound) => { sound.impact(heavy ? power : power * 0.7); sound.fx('役', 0.46, sound.now, { way: Math.min(7, step) }); if (heavy && tier > 1) sound.kyuin('役', 0.8, sound.now + 0.05, Math.min(4, step), 1); });
        await wait(plan.yaku * (heavy ? 1.3 : 1));
        // 翻が増えて、満貫や跳満に届いたら、その場で書く
        const limit = score.yakuman ? '' : limitOf(board.han, score.fu);
        if (gone() || limit === board.stamp) continue;
        const level = stepOf(limit);
        board.stamp = limit;
        board.hit = performance.now();
        this.#play((sound) => { sound.promote(level - 2, 0.6); sound.fx('昇格', 0.5, sound.now, { way: Math.min(4, Math.max(0, level - 2)) }); });
        await wait(420);
      }
      if (gone()) break;
      await wait(120 + tier * 60);
      if (gone()) break;

      // 6. 満貫からは、点数の名前ごとの演出を、卓の中で見せる。高いほど、長くて豪華。そのまま、点数の板の後ろで続く
      const long = plan.laps ? plan.laps * 3080 + 1800 : 900;
      const later = (plan.roll * 46 + tier * 55 + long) / 1000;
      const rank = RANKS[rankOf(score.title)]!;
      if (score.title) {
        board.stamp = score.title;
        // 数え役満は、ここで専用の演出
        if (counted) await this.#legend(score.title, tile, all, false, gone, later);
        else {
          this.#play((sound) => { const at = sound.now + rank.hit / this.#ground.speed(); sound.kyuin('発表', 1, at, 0, tier); sound.fx('発表', 0.5, at, { way: Math.min(4, Math.max(0, tier - 2)) }); });
          await this.#named(score.title, rankOf(score.title), { hero: tile, tier, life: rank.show + later, cue: rank.hit, hand: [tile] }, rank.show, rank.cues, gone);
        }
        if (gone()) break;
        board.hit = performance.now();
      } else if (tier) this.#perform('花火', { hero: tile, tier, life: later, cue: 0.5 });
      // 7. 点が、回りながら上がる
      this.#play((sound) => sound.riser((plan.roll * 46) / 1000, power * 0.7));
      for (let n = 1; n <= plan.roll && !gone(); n++) {
        board.total = Math.round((points * ease(n / plan.roll)) / 100) * 100;
        if (n % 2) this.#play((sound) => sound.fx('数える', 0.26, sound.now, { way: Math.min(5, Math.floor((n / plan.roll) * 6)), pan: Math.random() * 1.2 - 0.6 }));
        await wait(46);
      }
      if (gone()) break;
      await wait(tier * 55);
      board.total = points;
      board.hit = performance.now();

      // 8. 勝ちの曲が始まる。曲は、結果を見ているあいだも続く
      this.#play((sound) => { sound.impact(power + 0.2); sound.fx('数え終わり', 0.5); if (tier < 2) sound.fx('小さな勝ち', 0.34, sound.now + 0.25); sound.song(tier); if (tier > 2) sound.kyuin('余韻', 0.9, sound.now + 0.9, tier); });
      for (let left = long; left > 0 && !gone(); left -= 420) { if (tier && left > 900) this.#play((sound) => sound.fx('花火', 0.28 + tier * 0.02, sound.now, { pan: Math.random() * 1.2 - 0.6 })); await wait(Math.min(420, left)); }
    }
    this.#stage(false);
    this.#clear();
  }

  /** 画面が、古いテレビのように、線になって落ちる。しばらく、何も起きない */
  async #blackout(time: number, gone: () => boolean) {
    this.#play((sound) => { sound.fx('暗転', 0.5); sound.cut(time / 1000 / this.#ground.speed() - 0.1); });
    this.#add(time + 60, (age) => this.#off(age));
    for (let left = time; left > 0 && !gone(); left -= 250) await this.#ground.wait(Math.min(250, left));
  }

  /** 役満の、役ごとの演出。later 秒だけ、そのまま後ろで続く */
  async #legend(name: string, tile: number, hand: readonly number[], hold: boolean, gone: () => boolean, later = 0) {
    const { life, hit, cues } = LEGENDS[name]!;
    this.#light(6);
    await this.#named(name, name, { hero: tile, tier: 6, life: life + later, cue: hit, hand, hold }, life, cues, gone);
  }

  /** 名前の付いた演出を、卓の中で見せる。点数の板は、よけておいて、show 秒たったら戻す。名前は、cue 秒に、下に重ねる */
  async #named(title: string, name: string, play: Play, show: number, cues: readonly { at: number; play(sound: Sound): void }[], gone: () => boolean) {
    const { still, speed, wait } = this.#ground;
    // 「速く」を途中で押しても、絵と音がずれないように、1 つの時計で進める
    let [t, last] = [0, performance.now()];
    const clock = () => { const now = performance.now(); t += ((now - last) / 1000) * speed(); last = now; return t; };
    const under = this.#effects;
    this.#effects = [];
    this.#perform(name as ActName, play);
    this.#add(600_000, () => {
      const on = still ? 1 : clamp((t - play.cue) * 5) * clamp((show - t) * 4);
      if (!on) return;
      const pen = this.#pen;
      const size = Math.min(this.#h * 0.13, (this.#w * 0.8) / Math.max(3, title.length));
      pen.save();
      pen.globalAlpha = on;
      this.#big(title, this.#w / 2, this.#h * 0.885 + (1 - on) * size * 0.25, size, 'red');
      pen.restore();
    });
    const todo = [...cues].sort((a, b) => a.at - b.at);
    while (clock() < show && !gone()) {
      while (todo[0] && todo[0].at <= t) this.#play(todo.shift()!.play);
      // 「速く」では、待つ時間も縮む
      await wait(30);
    }
    if (!gone()) this.#effects = under;
  }

  /** その席のほうの、画面の端に近いところ。光が長く走って見えるように、席の前より外へ出す */
  #edgeOf(seat: number) {
    const [near, mine] = [[0, 1, 2, 3].map((one) => this.#ground.front(one)), this.#ground.front(seat)];
    const [cx, cy] = [near.reduce((sum, { x }) => sum + x, 0) / 4, near.reduce((sum, { y }) => sum + y, 0) / 4];
    const far = Math.hypot(mine.x - cx, mine.y - cy) || 1;
    const long = Math.max(far * 1.8, Math.min(this.#w, this.#h) * 0.46) / far;
    return { x: Math.min(this.#w * 0.93, Math.max(this.#w * 0.07, cx + (mine.x - cx) * long)), y: Math.min(this.#h * 0.92, Math.max(this.#h * 0.08, cy + (mine.y - cy) * long)) };
  }
  /** 2 人、3 人が、同じ 1 枚で同時にロンした。それぞれの席から、その牌に光が走る。字は出さない */
  async #together(players: readonly number[], tile: number, from: number, gone: () => boolean) {
    const { wait, front, sprite, speed } = this.#ground;
    const count = players.length;
    this.#clear();
    this.#hero = { sprite: sprite(tile), from: this.#ground.spot(tile) ?? { ...front(from), wide: 30 }, leapt: 0, hit: 0, tier: count };
    const long = count > 2 ? 3000 : 1900;
    this.#dark(long / speed(), 0.6);
    this.#leap();
    const { x, y, wide } = this.#stand();
    this.#show(count > 2 ? '三つ巴' : '挟み撃ち', long, { x, y, n: wide, tile: sprite(tile), seats: players.map((player) => ({ ...this.#edgeOf(player), color: SEATS[player]! })) });
    this.#play((sound) => { sound.together(count, speed()); sound.fx(count > 2 ? '三家和' : 'ダブロン', 0.5); });
    const colors = players.map((player) => SEATS[player]!);
    // ぶつかる瞬間と、牌が分かれる（三家和なら、吸い込まれる）瞬間
    let spent = 0;
    for (const at of count > 2 ? [1350, 2450] : [420, 1200]) {
      await wait(at - spent);
      spent = at;
      if (gone()) return;
      this.#hit();
      this.#burst(x, y, 60 * count, colors, 800);
      for (const [i, color] of colors.entries()) this.#ring(x, y, color, 700 + i * 160);
    }
    await wait(long - spent);
  }

  /** あがった瞬間。ふちの電球がつき、卓の中で、あがり牌のまわりに、牌が舞う。点数を出す前なので、字は 1 つも出さない。hold なら、次の演出が続く */
  async #jackpot(tile: number, tier: number, hold: boolean, gone: () => boolean) {
    const { wait, still } = this.#ground;
    const plan = jackpotOf(tier);
    const step = async (ms: number) => { for (let left = ms; left > 0 && !gone(); left -= 250) await wait(Math.min(250, left)); };
    if (plan.freeze) await this.#blackout(plan.freeze, gone);
    if (gone()) return;
    const long = plan.shout;
    this.#light(tier);
    let land = 500;
    this.#play((sound) => { land = Math.min(long * 0.45, sound.jackpot(tier - 2, long / 1000) * 1000); });
    // 牌は、本物が卓から飛び上がるので、絵のほうは出さない
    this.#hero = null;
    this.#perform('確定', { hero: tile, tier, life: long / 1000, cue: land / 1000, beats: plan.slams, hold });
    await step(land);
    if (gone()) return;
    if (!still && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(Array.from({ length: tier * 2 }, () => [90, 50]).flat());
    // 高い手では、止まらずに、何度も叩きつける
    for (let n = 0; n < plan.slams && !gone(); n++) {
      if (n) this.#play((sound) => { sound.impact(0.7 + n * 0.1); sound.fx('叩き直し', 0.5); });
      await step(n + 1 < plan.slams ? 900 : long - land - n * 900);
    }
  }
  /** 卓の中の演出を流す。前のものが流れていたら、そこから続ける */
  #perform(name: ActName, play: Play) {
    this.#play((sound) => sound.act(name, play, this.#ground.speed()));
    this.#halt = this.#ground.perform(name, { ...play, speed: this.#ground.speed });
  }

  #moment(name: MomentName, cue: Cue = {}) { this.#ground.moment(name, { ...cue, speed: this.#ground.speed }); }

  /** 流局。flow は、流し満貫の人。three は、三家和の 3 人と、その 1 枚 */
  async nothing(title: string, three?: { players: readonly number[]; tile: number; from: number }, flow = 0) {
    this.#play((sound) => sound.groove(0));
    if (three) {
      this.#skipped = false;
      this.#stage(true);
      await this.#together(three.players, three.tile, three.from, () => !this.#on || !this.#ground.live() || this.#skipped);
      this.#clear();
      this.#stage(false);
    }
    this.#moment(title === '流し満貫' ? title : /^流/.test(title) ? '流局' : '途中流局', { seat: flow });
    this.#play((sound) => sound.fx(/^流/.test(title) ? '流局' : '途中流局', 0.4));
    this.#word(title, this.#w / 2, this.#h * 0.42, 1300, 1.4);
    await this.#ground.wait(1300);
    this.#clear();
  }

  #clear() { this.#halt(); this.#ground.hush(); this.#effects = []; this.#hero = null; this.#counting = false; this.#light(0); }
  /** 点を数えているあいだ。ここからは点がいちばん大事なので、ふちの電球も上の帯の虹も消しておく */
  #counting = false;
  /** ふちの電球と、上の帯の色。0 なら消す */
  #light(tier: number) { this.#lamps = this.#counting ? 0 : tier; document.documentElement.classList.toggle('jackpot', this.#lamps > 0); }
  /** あがりの演出のあいだだけ、押すと飛ばせるようにする */
  #stage(on: boolean) {
    // 見本では、まだ 1 コマも描いていない。場所を決める前に、大きさを測っておく
    [this.#w, this.#h] = [this.#ground.host.clientWidth, this.#ground.host.clientHeight];
    this.#scene = on; this.#canvas.style.pointerEvents = on ? 'auto' : ''; this.#canvas.style.cursor = on ? 'pointer' : '';
  }

  // ---- 部品 ----

  #add(life: number, draw: Effect['draw']) { this.#effects.push({ born: performance.now(), life, draw }); if (this.#effects.length > 60) this.#effects.shift(); }

  #next(from: readonly SceneName[]) { const name = pick(from, this.#shown.get(from)); this.#shown.set(from, name); return name; }
  /** その場面だけの絵を出す。n は、あとから変えてもいい */
  #show(name: SceneName, ms: number, now: Partial<Pick<Stage, 'text' | 'sub' | 'n' | 'color' | 'x' | 'y' | 'tile' | 'seats'>> = {}) {
    // 「速く」では、絵も速く終わらせて、次の絵と重ならないようにする
    const life = ms / 1000;
    const speed = this.#ground.speed();
    this.#add(ms / speed, (age) => {
      const pen = this.#pen;
      const { still, draw } = SCENES[name];
      pen.save();
      draw({ pen, w: this.#w, h: this.#h, t: this.#ground.still ? life * still : (age / 1000) * speed, life, text: '', sub: '', n: 0, color: '#ffffff', x: 0, y: 0, ...now });
      pen.restore();
    });
  }

  #dark(life: number, deep = 0.72) { this.#add(life, (_age, part) => { this.#pen.fillStyle = `rgb(4 2 20 / ${deep * Math.min(1, part * 6, (1 - part) * 6)})`; this.#pen.fillRect(0, 0, this.#w, this.#h); }); }

  // ---- あがり牌。光を集めるときも、上に重ねて、隠さない ----

  /** 浮き上がったあとの、牌の場所と幅。卓の上の場所から、画面の真ん中へ寄せて、まわりの光が切れないようにする */
  #stand() {
    const { from, tier } = this.#hero!;
    const wide = Math.min(this.#w * 0.25, this.#h * 0.16) * (1 + tier * 0.05);
    const far = wide * 1.7;
    return { x: Math.min(this.#w - far, Math.max(far, from.x + (this.#w / 2 - from.x) * 0.5)), y: Math.min(this.#h * 0.62, Math.max(this.#h * 0.34, from.y + (this.#h * 0.44 - from.y) * 0.6)), wide };
  }
  #leap() { const hero = this.#hero; if (hero && !hero.leapt) { hero.leapt = hero.hit = performance.now(); } }
  /** 牌のふちを、光らせる。大きさは変えない */
  #hit() { if (this.#hero) this.#hero.hit = performance.now(); }
  #won({ sprite, from, leapt, hit }: Hero, now: number) {
    const pen = this.#pen;
    const { still } = this.#ground;
    const to = this.#stand();
    const p = leapt ? still ? 1 : ease((now - leapt) / 320) : 0;
    const [x, y] = [from.x + (to.x - from.x) * p, from.y + (to.y - from.y) * p];
    const beat = still || !leapt ? 0 : Math.max(0, 1 - (now - hit) / 380) ** 2;
    const wide = (Math.max(from.wide, 34) + (to.wide - Math.max(from.wide, 34)) * p);
    pen.save();
    // もとの場所と、光の糸でつなぐ。卓のどの牌だったかが、分かるように
    if (p) {
      const line = pen.createLinearGradient(from.x, from.y, x, y);
      line.addColorStop(0, 'rgb(255 226 120 / .9)'); line.addColorStop(1, 'rgb(255 226 120 / .15)');
      pen.strokeStyle = line; pen.lineWidth = 5; pen.beginPath(); pen.moveTo(from.x, from.y); pen.lineTo(x, y); pen.stroke();
      pen.lineWidth = 3; pen.strokeStyle = '#ffe278'; pen.beginPath(); pen.ellipse(from.x, from.y, from.wide * 0.95, from.wide * 0.6, 0, 0, Math.PI * 2); pen.stroke();
    }
    pen.translate(x, y);
    pen.shadowColor = 'rgb(255 214 70 / .95)'; pen.shadowBlur = 20 + beat * 50;
    const edge = wide * 0.055;
    pen.fillStyle = beat > 0.3 ? '#fff3b0' : '#ffc21a';
    pen.beginPath(); pen.roundRect(-wide / 2 - edge, -wide * 0.6875 - edge, wide + edge * 2, wide * 1.375 + edge * 2, edge * 2); pen.fill();
    pen.shadowBlur = 0;
    pen.drawImage(sprite, -wide / 2, -wide * 0.6875, wide, wide * 1.375);
    pen.restore();
  }

  /** 点と、点数の名前。結果の画面と同じ、牌の象牙色と朱だけで書く */
  #big(text: string, x: number, y: number, size: number, ink: 'ivory' | 'red') {
    const pen = this.#pen;
    pen.font = `${ink === 'red' ? `900 ${size}px ${FONT}` : `700 ${size}px ${FACE}`}`;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.lineJoin = 'round';
    pen.lineWidth = size * 0.1;
    pen.strokeStyle = '#0b2821';
    pen.strokeText(text, x, y);
    pen.fillStyle = ink === 'red' ? '#f45b3f' : '#f7f2e4';
    pen.fillText(text, x, y);
  }
  #plain(text: string, x: number, y: number, size: number, align: CanvasTextAlign = 'center', color = '#fbf6e9') {
    const pen = this.#pen;
    pen.font = `900 ${size}px ${FACE}`;
    pen.textAlign = align;
    pen.textBaseline = 'middle';
    pen.lineJoin = 'round';
    pen.lineWidth = size * 0.2;
    pen.strokeStyle = '#0a1f18';
    pen.strokeText(text, x, y);
    pen.fillStyle = color;
    pen.fillText(text, x, y);
  }
  /** 小さめの一言。帯も揺れもなし */
  #word(text: string, x: number, y: number, life: number, scale = 1) {
    this.#add(life, (age, part) => {
      const pen = this.#pen;
      const size = Math.min(46, this.#w / 11) * scale;
      const half = (text.length * size) / 2 + 14;
      const pop = this.#ground.still ? 1 : 1 + 0.35 * (1 - ease(age / 150));
      pen.save();
      pen.globalAlpha = clamp((1 - part) * 4);
      pen.translate(Math.min(this.#w - half, Math.max(half, x)), y);
      pen.scale(pop, pop);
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
  #ring(x: number, y: number, color: string, life: number) {
    if (this.#ground.still) return;
    this.#add(life, (_age, part) => { const pen = this.#pen; pen.save(); pen.globalAlpha = 1 - part; pen.strokeStyle = color; pen.lineWidth = 26 * (1 - part) + 2; pen.beginPath(); pen.arc(x, y, ease(part) * Math.max(this.#w, this.#h) * (life > 600 ? 0.7 : 0.16), 0, Math.PI * 2); pen.stroke(); pen.restore(); });
  }
  #burst(x: number, y: number, count: number, colors: readonly string[], speed: number) {
    if (this.#ground.still) return;
    for (let i = 0; i < count; i++) {
      const way = Math.random() * Math.PI * 2;
      const fast = speed * (0.25 + Math.random());
      this.#put({ x, y, vx: Math.cos(way) * fast, vy: Math.sin(way) * fast - speed * 0.3, turn: way, spin: (Math.random() - 0.5) * 14, size: 5 + Math.random() * 13, color: any(colors), born: performance.now(), life: 500 + Math.random() * 600, fall: 900 });
    }
  }
  /** ふちを回る電球。1 つの電球がつくのは、1 秒に 1 回ほど */
  #bulbs(time: number) {
    const pen = this.#pen;
    const [w, h] = [this.#w, this.#h];
    const r = Math.max(7, Math.min(13, w / 62));
    const gap = r * 3.1;
    const [across, down] = [Math.round(w / gap), Math.round(h / gap)];
    const all = (across + down) * 2;
    const wide = this.#lamps > 2 ? 2 : 1; // 跳満からは、2 重
    const run = this.#ground.still ? 0 : time / 170;
    pen.save();
    // ふちに沿って、虹の管が光る
    const tube = pen.createConicGradient(run / 9, w / 2, h / 2);
    for (let i = 0; i <= 12; i++) tube.addColorStop(i / 12, `hsl(${(i * 60) % 360} 100% 58%)`);
    pen.strokeStyle = tube;
    for (const [width, alpha] of [[r * 9, 0.16], [r * 5.5, 0.28], [r * 2.6, 0.85]] as const) { pen.globalAlpha = alpha; pen.lineWidth = width; pen.strokeRect(0, 0, w, h); }
    for (let ring = 0; ring < wide; ring++) for (let i = 0; i < all; i++) {
      const inset = ring * r * 3;
      const [x0, y0] = i < across ? [(i / across) * w, 0] : i < across + down ? [w, ((i - across) / down) * h] : i < across * 2 + down ? [w - ((i - across - down) / across) * w, h] : [0, h - ((i - across * 2 - down) / down) * h];
      const [x, y] = [Math.min(w - inset, Math.max(inset, x0)), Math.min(h - inset, Math.max(inset, y0))];
      const way = ring % 2 ? i + run : i - run;
      const lit = this.#ground.still ? 1 : 0.25 + 0.75 * Math.max(0, Math.cos((way / 6) * Math.PI * 2));
      const color = `hsl(${(i * 14 + run * 26) % 360} 100% 60%)`;
      pen.globalAlpha = lit * 0.4;
      pen.fillStyle = color;
      pen.beginPath(); pen.arc(x, y, r * 2.5, 0, Math.PI * 2); pen.fill();
      pen.globalAlpha = 0.35 + lit * 0.65;
      pen.beginPath(); pen.arc(x, y, r, 0, Math.PI * 2); pen.fill();
      pen.globalAlpha = lit;
      pen.fillStyle = '#ffffff';
      pen.beginPath(); pen.arc(x, y, r * 0.55, 0, Math.PI * 2); pen.fill();
    }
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
  #put(bit: Bit) { this.#bits.push(bit); if (this.#bits.length > 700) this.#bits.splice(0, this.#bits.length - 700); }

  /** あがった手、役、翻、点を並べた板 */
  #board({ who, word, tiles: sprites, laid, yaku, han, stamp, total, born, hit: struck }: Board) {
    const age = performance.now() - born;
    const hit = performance.now() - struck;
    const pen = this.#pen;
    const [w, h] = [this.#w, this.#h];
    const still = this.#ground.still;
    const open = still ? 1 : ease(age / 260);
    const wide = Math.min(w, 1000);
    const tall = Math.min(h * 0.86, 640);
    const top = (h - tall) / 2;
    pen.save();
    // 後ろの卓と花火が見えるように、字のあるところだけを暗くする
    const shade = pen.createLinearGradient(0, top, 0, top + tall);
    for (const [at, deep] of [[0, 0.78], [0.3, 0.42], [0.5, 0.12], [0.68, 0.3], [1, 0.78]] as const) shade.addColorStop(at, `rgb(4 22 17 / ${deep})`);
    pen.fillStyle = shade;
    pen.fillRect(0, h / 2 - (tall / 2) * open, w, tall * open);
    if (open < 0.9) { pen.restore(); return; }

    const head = Math.min(26, (wide * 0.9) / (who.length + 3));
    const middle = w / 2 + ((who.length - 2.6) * head) / 2;
    this.#plain(who, middle - head * 0.3, top + 14 + head * 0.7, head, 'right');
    this.#plain(word, middle + head * 0.3, top + 14 + head * 0.7, head, 'left');
    const one = Math.min(58, (wide - 84) / (sprites.length + 1.2));
    const left = w / 2 - (one * (sprites.length + 1)) / 2;
    for (const [i, sprite] of sprites.entries()) {
      if (i >= laid) break;
      const last = i === sprites.length - 1;
      // あがり牌は、離して置く
      const [x, y, size] = last ? [left + i * one + one * 0.45, top + head * 1.6 + 22 + one * 0.3, one - 3] : [left + i * one, top + head * 1.6 + 22 + one * 0.3, one - 3];
      pen.drawImage(sprite, x, y, size, size * 1.375);
    }
    const list = top + head * 1.6 + 22 + one * 1.78 + 14;
    const room = tall - (list - top) - Math.min(190, tall * 0.4);
    const two = yaku.length > 4 || room < 150;
    const rows = Math.ceil(Math.max(yaku.length, two ? 6 : 4) / (two ? 2 : 1));
    // 役は、点の 3 分の 1 より小さく。点と張り合わせない
    const size = Math.min(26, room / rows / 1.18, wide / (two ? 20 : 11));
    for (const [i, text] of yaku.entries()) {
      const fresh = i === yaku.length - 1 && !still ? 1 + 0.3 * (1 - ease(hit / 170)) : 1;
      pen.save();
      pen.translate(two ? w / 2 + (i % 2 ? 1 : -1) * wide * 0.24 : w / 2, list + (Math.floor(two ? i / 2 : i) + 0.5) * size * 1.2);
      pen.scale(fresh, fresh);
      // 名前は左、翻は右にそろえる
      const [name, value = ''] = text.split('　');
      const half = Math.min(wide * (two ? 0.21 : 0.3), size * 4.2);
      if (value) { this.#plain(name!, -half, 0, size, 'left', '#f7f2e4'); this.#plain(value, half, 0, size, 'right', '#f7f2e4'); } else this.#plain(text, 0, 0, size, 'center', '#f7f2e4');
      pen.restore();
    }
    const floor = top + tall - Math.min(190, tall * 0.4);
    const main = Math.min(92, tall * 0.17, w / 7.5);
    // 上に「倍満」と翻、下に点。点が出るまでは、真ん中に大きく
    const first = stamp || (han ? `${han} 翻` : '');
    if (first) {
      const pop = still || total ? 1 : 1 + (stamp ? 0.5 : 0.2) * (1 - ease(hit / 200));
      const tall = main;
      pen.save();
      pen.translate(w / 2, floor + main * (total ? 0.55 : 1));
      pen.scale(pop, pop);
      this.#big(first, 0, 0, tall, stamp ? 'red' : 'ivory');
      if (stamp && han) this.#plain(`${han} 翻`, (stamp.length * tall) / 2 + tall * 0.25, tall * 0.2, Math.min(26, tall * 0.42), 'left', '#f7f2e4');
      pen.restore();
    }
    if (total) this.#big(total.toLocaleString(), w / 2, floor + main * 1.7, main, 'ivory');
    pen.restore();
  }

  // ---- 毎コマ ----

  #draw(time: number) {
    if (!this.#on) return;
    this.#frame = requestAnimationFrame((next) => this.#draw(next));
    const dt = Math.min(0.05, (time - this.#last) / 1000);
    this.#last = time;
    const { host } = this.#ground;
    const scale = Math.min(2, devicePixelRatio);
    const [w, h] = [host.clientWidth, host.clientHeight];
    if (w !== this.#w || h !== this.#h || this.#canvas.width !== Math.round(w * scale)) { [this.#w, this.#h] = [w, h]; this.#canvas.width = Math.round(w * scale); this.#canvas.height = Math.round(h * scale); }
    const pen = this.#pen;
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    pen.clearRect(0, 0, w, h);

    if (this.#hot) this.#edge(time);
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
      if (bit.ball) { const r = bit.size / 2; for (const [color, size, off] of [['#5b6470', 1, 0], ['#c3ccd6', 0.84, -0.08], ['#ffffff', 0.32, -0.36]] as const) { pen.fillStyle = color; pen.beginPath(); pen.arc(off * r, off * r, size * r, 0, Math.PI * 2); pen.fill(); } }
      else if (bit.sprite) pen.drawImage(bit.sprite, -bit.size / 2, -bit.size * 0.69, bit.size, bit.size * 1.375);
      else if (bit.size > 20) { pen.fillStyle = '#b36200'; pen.beginPath(); pen.ellipse(0, 0, bit.size / 2, (bit.size / 2) * Math.abs(Math.cos(bit.turn * 1.7)) + 2, 0, 0, Math.PI * 2); pen.fill(); pen.fillStyle = bit.color; pen.beginPath(); pen.ellipse(0, 0, bit.size * 0.4, bit.size * 0.4 * Math.abs(Math.cos(bit.turn * 1.7)) + 1, 0, 0, Math.PI * 2); pen.fill(); }
      else { pen.fillStyle = bit.color; pen.fillRect(-bit.size / 2, -bit.size / 5, bit.size, bit.size / 2.5); }
      pen.restore();
    }
    if (this.#hero) this.#won(this.#hero, now);
    if (this.#lamps) this.#bulbs(time);
    if (this.#scene) this.#plain('SKIP ▶▶', w / 2, h - 20, 15, 'center', '#d8d2ea');
  }

  /** 立直のあいだ、画面のふちが色づく。2 人からは、虹になる */
  #edge(time: number) {
    const pen = this.#pen;
    const fever = this.#hot > 1;
    // 濃さは、曲の激しさだけで決まる。脈のように明るさを変えると、画面酔いの元になる
    const force = 0.14 + this.#heat * 0.13;
    const deep = Math.min(this.#w, this.#h) * 0.13;
    const color = fever ? PAINTS.rainbow[Math.floor(time / 900) % 6]! : '#ff1f3d';
    for (const [x0, y0, x1, y1] of [[0, 0, 0, deep], [0, this.#h, 0, this.#h - deep], [0, 0, deep, 0], [this.#w, 0, this.#w - deep, 0]] as const) {
      const shade = pen.createLinearGradient(x0, y0, x1, y1);
      shade.addColorStop(0, color);
      shade.addColorStop(1, `${color}00`);
      pen.globalAlpha = force;
      pen.fillStyle = shade;
      pen.fillRect(0, 0, this.#w, this.#h);
    }
    pen.globalAlpha = 1;
  }

  /** 音を鳴らす。見えていないときは鳴らさない */
  #play(work: (sound: Sound) => void) { const sound = this.#ground.sound(); if (sound && !document.hidden) work(sound); }
}
