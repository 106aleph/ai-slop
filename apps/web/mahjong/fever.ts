// 派手な演出。ふだんは静かにしておいて、立直とあがりだけを大きくする。ずっと派手だと、派手に見えないため。
// 自分で打つときも、全自動のときも出る。卓の上に 1 枚かぶせて描く。進行も点も変えない。
// 光は強く点滅させない。画面が白くなるのは、あいだを 1 秒あける。動きを減らす設定では、絵を止めて見せる。
// 場面ごとの絵は scenes.ts、役満の絵は yakuman.ts にある。ここに残した部品も、なるべく 1 つの場面だけで使う。
import type { Result } from './game.ts';
import type { Score } from './score.ts';
import type { Sound } from './sound.ts';
import { kindOf } from './tiles.ts';
import { FULL, GLOWS, OMENS, pick, prizeOf, SCENES, styleOf, SURES, type SceneName, type Stage } from './scenes.ts';
import { LEGENDS, type View } from './yakuman.ts';

export interface Ground {
  host: HTMLElement;
  /** 揺らしたり、寄せたりするもの */
  table: HTMLElement;
  front(seat: number): { x: number; y: number };
  /** 牌が、画面のどこに、どのくらいの幅で見えるか。卓になければ null */
  spot(tile: number): { x: number; y: number; wide: number } | null;
  sprite(tile: number): HTMLCanvasElement;
  /** 大きく見せる牌。種類で渡す。-1 なら裏 */
  thick(kind: number): HTMLCanvasElement;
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
interface Board { tiles: HTMLCanvasElement[]; laid: number; yaku: string[]; han: number; /** 満貫、跳満、役満など */ stamp: string; total: number; born: number; hit: number; grand: boolean }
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
const LADDER = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31, 33, 36];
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
  /** こぼれてくる玉の数。0.25 秒ごと */
  balls: [0, 0, 14, 34, 50, 66, 80][tier]!,
  /** 回る赤い灯 */
  beacon: tier > 2,
});
/** 高いほど、長く、派手になる。時間はミリ秒 */
export const planOf = (tier: number) => ({
  hearts: tier,
  charge: 450 + tier * 260,
  slams: tier > 0,
  shout: 800 + tier * 260,
  lay: [22, 40, 65, 75, 90, 105, 130][tier]!,
  /** 役を 1 つ出すのにかける時間。0 なら、一覧に足すだけ */
  yaku: [0, 420, 600, 680, 760, 860, 1100][tier]!,
  /** 点数の名前を見せる時間 */
  title: [0, 0, 1700, 2000, 2200, 2900, 2200][tier]!,
  /** 出し物。跳満は群れ、倍満は稲妻、三倍満は竜。下の段のものを、上の段でもう一度は見せない */
  acts: [[], [], [], ['群れ'], ['稲妻'], ['竜'], []][tier]!,
  roll: 10 + tier * 6,
  /** 花火を、曲に合わせて何回り上げるか */
  laps: [0, 1, 1, 2, 2, 3, 4][tier]!,
  gap: 420 - tier * 42,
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
  #shake = 0;
  /** 押して、あがりの演出を飛ばした */
  #skipped = false;
  #scene = false;
  #flashed = -1e9;
  #focus: { seat?: number; x?: number; y?: number; zoom: number } | null = null;
  #hero: Hero | null = null;
  #zoom = 1;
  #hot = 0;
  /** 曲の激しさ。立直した人数と、残りの牌の少なさで決まる */
  #heat = 0;
  /** 画面のふちを回る電球。点の高さで、色が変わる。0 なら消えている */
  #lamps = 0;
  /** 何種類かある場面で、前に出した絵 */
  #shown = new Map<readonly SceneName[], SceneName>();
  #thick = new Map<number, HTMLCanvasElement>();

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
    this.#effects = [];
    this.#bits = [];
    this.#focus = null;
    this.#hero = null;
    this.#stage(false);
    this.#zoom = 1;
    this.#shake = this.#hot = 0;
    this.#light(0);
    this.#ground.sound()?.groove(0);
    this.#ground.table.style.transform = '';
  }
  get on() { return this.#on; }

  // ---- 場面 ----

  async deal(title: string, honba: number) {
    this.#hot = this.#heat = 0;
    this.#word(honba ? `${title}　${honba} 本場` : title, this.#w / 2, this.#h * 0.4, 1000, 1.25);
    this.#play((sound) => sound.groove(0));
    await this.#ground.wait(500);
  }

  /** 自分にできることが来た。あがれるときだけ、大きく知らせる */
  chance(win: boolean) {
    if (!win) { this.#play((sound) => { sound.bell(7, 0.5, 0.16); sound.bell(14, 0.7, 0.16, sound.now + 0.09); }); return; }
    this.#dark(1300);
    this.#show(this.#next(OMENS), 1300);
    this.#play((sound) => { sound.kyuin('先バレ', 0.45); sound.heart(0.8, sound.now + 0.6); });
    this.#jolt(20);
  }

  /** 自分が振り込んだ */
  async ouch() {
    this.#show('放銃', 1000, { text: '放銃' });
    this.#jolt(44);
    this.#play((sound) => { sound.impact(1); sound.fall(); });
    await this.#ground.wait(950);
  }

  /** 1 枚切る。牌の音だけ。誰かが立直していれば、残りが減るほど、曲が激しくなる */
  discard(seat: number, left: number) {
    const pan = (this.#ground.front(seat).x / this.#w - 0.5) * 1.4;
    this.#heat = this.#hot ? Math.min(4, this.#hot + Math.floor((70 - left) / 18)) : 0;
    this.#play((sound) => { sound.clack(1, pan); if (this.#hot) sound.groove(this.#heat); });
  }

  /** 自分の手が、あと 1 枚になった */
  ready() { this.#play((sound) => { for (const [i, note] of [0, 7, 12].entries()) sound.bell(note, 0.6, 0.11, sound.now + i * 0.07); }); }

  /** 自分の聴牌した手が、どの待ちでもこの点に届く。ほかの人の分は出さない。手の高さがばれるため */
  async promise(title: string) {
    const tier = ['満貫', '跳満', '倍満', '三倍満'].includes(title) ? ['満貫', '跳満', '倍満', '三倍満'].indexOf(title) + 2 : 6;
    const life = 1300 + (tier - 2) * 320;
    this.#dark(life);
    this.#show(this.#next(SURES), life, { text: `${title}確定`, sub: 'あなた', n: tier });
    this.#play((sound) => { const land = sound.kyuin('確定の先バレ', 0.55, sound.now, 0, tier); sound.pearl(0.5 + tier * 0.08, sound.now + land, tier - 2); sound.heart(1, sound.now + land + 0.5); });
    await this.#ground.wait(life - 100);
  }

  async call(seat: number, word: string) {
    const { x, y } = this.#ground.front(seat);
    this.#word(word, x, y, 750, word === 'カン' ? 1.35 : 1);
    this.#play((sound) => { sound.clap(0.7); if (word === 'カン') sound.impact(0.45); });
    await this.#ground.wait(480);
  }

  async riichi(seat: number, name: string) {
    this.#hot++;
    // 一度、全部止める
    this.#play((sound) => sound.groove(0));
    await this.#ground.wait(260);
    this.#dark(2300);
    this.#play((sound) => sound.riser(0.42, 1));
    await this.#ground.wait(420);
    this.#show('立直', 1900, { text: '立直', sub: name, n: this.#hot, color: SEATS[seat]!, ...this.#ground.front(seat) });
    this.#jolt(34);
    this.#play((sound) => { sound.impact(1); sound.kyuin('立直', 1.15, sound.now + 0.03, 0, 3); sound.stab([-12, 0, 3, 7, 12], 1.3, 0.14); });
    await this.#ground.wait(1500);
  }

  /** 立直した人が引くたびに、少しだけ待たせる */
  async tense(seat: number) {
    const { x, y } = this.#ground.front(seat);
    this.#ring(x, y, SEATS[seat]!, 480);
    this.#play((sound) => sound.heart(0.9));
    await this.#ground.wait(150);
  }

  /** あがり。ためて、叫んで、牌を並べて、役を叩き込んで、満貫から 1 段ずつ上げる。点が高いほど、長くて派手 */
  async win(result: Result, names: readonly string[]) {
    const tsumo = result.from === null;
    const { wait, front, sprite } = this.#ground;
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
      // 本物の役満は、役を出すところの専用の演出で盛り上げるので、ためるところと、共通の出し物は省く
      const plan = legends.length ? { ...planOf(tier), hearts: 0, charge: 0, yaku: 0, acts: [] } : counted ? { ...planOf(tier), acts: [] } : planOf(tier);
      const { power } = plan;
      const kinds = [...hand, ...melds.flatMap((meld) => meld.tiles), tile].map(kindOf).sort((a, b) => a - b);
      const legend = (name: string) => this.#legend(name, kinds, kindOf(tile), gone);
      const grand = tier > 2;
      // 点数を出すまでのあいだ、どの牌であがったかが、ずっと見えるようにする
      this.#hero = { sprite: sprite(tile), from: this.#ground.spot(tile) ?? { ...front(player), wide: 30 }, leapt: 0, hit: 0, tier };
      const center = [this.#w / 2, this.#h * 0.44] as const;

      // 0. 満貫からは、あがった瞬間に、光と音。そのあと、音も動きも止める。次を大きく見せるため
      if (tier > 1) await this.#jackpot(tier, gone);
      if (gone()) break;
      if (tier) await wait(260 + tier * 70);
      if (gone()) break;
      this.#leap();
      const { x, y } = this.#stand();
      // 1. 暗くなって、心臓が鳴るあいだに、少しずつ寄る
      this.#dark(plan.hearts * 440 + plan.charge + 500, 0.5);
      for (let beat = 0; beat < plan.hearts && !gone(); beat++) {
        this.#focus = { seat: player, zoom: 1.06 + beat * 0.07 };
        this.#play((sound) => sound.heart(0.8 + beat * 0.08));
        this.#hit();
        this.#ring(x, y, SEATS[player]!, 560);
        await wait(440);
      }
      if (gone()) break;
      // 2. 光を集めて、ためる
      this.#focus = { seat: player, zoom: 1.15 + tier * 0.09 };
      if (plan.charge) this.#play((sound) => sound.riser(plan.charge / 1000, power));
      for (let left = plan.charge; left > 0 && !gone(); left -= 500) { this.#gather(x, y); await wait(Math.min(500, left)); }
      if (gone()) break;

      // 3. あがり牌を叩きつけると、牌の種類ごとに、違うことが起きる。中なら、ビームを撃つ。そのあと、1 文字ずつ叩きつけてから、全部
      const { scene, n } = prizeOf(tile);
      // 2 人目からは、同じ牌なので、くり返さない
      const proof = order ? 0 : 1380 + tier * 70;
      this.#focus = null;
      this.#effects = [];
      this.#hero = null;
      if (proof) this.#show(scene, proof, { n, tile: sprite(tile) });
      if (proof) {
        this.#jolt(14 + tier * 5);
        this.#play((sound) => { sound.clack(1.8); sound.impact(power * 0.6); sound.prize(scene, n, this.#ground.speed()); });
        await wait(scene === '中' ? 620 : 300);
        if (gone()) break;
        // 光ったり、撃ったりする瞬間に、卓ごと揺らす
        this.#jolt(scene === '中' ? 60 : 26);
        await wait(proof - (scene === '中' ? 620 : 300));
        if (gone()) break;
      }
      const word = tsumo ? 'ツモ' : 'ロン';
      if (plan.slams) for (const letter of word) {
        this.#effects = [];
        this.#show(tsumo ? 'ツモ' : 'ロン', 420, { text: letter, n: letter === word[0] ? 0 : 1 });
        this.#jolt(24 + tier * 7);
        this.#play((sound) => { sound.impact(power); sound.clap(1.2); sound.stab([-12, 0, 7], 0.3, 0.16); });
        await wait(380);
        if (gone()) break;
      }
      if (gone()) break;
      this.#effects = [];
      if (tier) this.#flash();
      if (tier > 1) this.#beams(120_000, grand ? PAINTS.rainbow : ['#ffd93b', '#ff5a1f']);
      this.#cutin(word, (['ice', 'fire', 'gold'] as Paint[])[tier] ?? 'rainbow', { sub: tsumo ? names[player]! : `${names[player]} ◀ ${names[result.from!]}`, seat: player, life: plan.shout + 150, size: 1.2 + tier * 0.12 });
      this.#burst(x, y, 50 + tier * 40, [...PAINTS.gold, SEATS[player]!], 600 + tier * 90);
      this.#ring(...center, '#ffffff', 1000);
      this.#jolt(18 + tier * 10);
      this.#play((sound) => { sound.impact(power + 0.2); sound.stab([-12, 0, 4, 7, 12, 16], 0.7 + tier * 0.2, 0.14); if (tier) sound.kyuin('掛け声', 1.1, sound.now + 0.05, 0, tier); });
      await wait(plan.shout);
      if (gone()) break;

      // 4. 手を並べて、あがり牌を最後に置く
      this.#focus = null;
      // 鳴いた牌も、いっしょに並べる
      const rest = [...hand, ...melds.flatMap((meld) => meld.tiles)];
      const tiles = [...rest, tile].map((one) => sprite(one));
      const board: Board = { tiles, laid: 0, yaku: [], han: 0, stamp: '', total: 0, born: performance.now(), hit: performance.now(), grand };
      this.#add(300_000, () => this.#board(board));
      await wait(280);
      for (let i = 0; i < rest.length && !gone(); i++) { board.laid++; this.#play((sound) => sound.clack(0.9, (i / rest.length - 0.5) * 1.4)); await wait(plan.lay); }
      if (gone()) break;
      await wait(140 + tier * 70);
      board.laid++;
      this.#jolt(12 + tier * 6);
      this.#play((sound) => { sound.clack(1.6); sound.impact(power * 0.8); sound.bell(24, 1, 0.16); });
      await wait(260 + tier * 80);

      // 5. 役を 1 つずつ。高い手なら、画面いっぱいに出してから、一覧に入れる
      // 満貫、跳満、倍満と上がるたびに、電球、虹、音を 1 段ずつ足していく。はじめは消しておく
      let level = 0;
      if (!score.yakuman) this.#light(0);
      const gold = { n: 0 };
      if (tier > 1 && !score.yakuman) this.#show('金粉', 120_000, gold);
      for (const [step, one] of score.yaku.entries()) {
        if (gone()) break;
        const heavy = score.yakuman > 0 || one.han > 1;
        const up = LADDER[Math.min(LADDER.length - 1, step)]!;
        // 役満は、役の名前を出す代わりに、役ごとの演出を見せる
        if (legends.includes(one.name)) { await legend(one.name); if (gone()) break; }
        if (plan.yaku) {
          const time = plan.yaku * (heavy ? 1.3 : 1);
          const style = styleOf(one.name, one.han);
          // 刷毛の色は、その一色の色
          const suit = Math.floor((kinds.find((kind) => kind < 27) ?? 27) / 9);
          this.#dark(time + 80);
          this.#show(style, time + 80, { text: one.name.replace(' ', ''), sub: `${one.han} 翻`, n: style === '宝石' ? one.han : style === '刷毛' ? suit : step });
          this.#jolt(12 + tier * 4 + step * 3);
          this.#play((sound) => { sound.impact(heavy ? power : power * 0.7); sound.clap(1.1); sound.stab([up - 12, up, up + 4, up + 7], heavy ? 0.8 : 0.5, 0.15); if (heavy && tier > 1) sound.kyuin('役', 0.9, sound.now + 0.05, Math.min(4, step), 2); });
          await wait(time);
        } else this.#play((sound) => { sound.clap(0.9); sound.bell(up + 12, 0.35, 0.18); if (score.yakuman) sound.impact(power * 0.8); });
        board.yaku.push(score.yakuman ? one.name : `${one.name}　${one.han} 翻`);
        board.han += score.yakuman ? 0 : one.han;
        board.hit = performance.now();
        await wait(plan.yaku ? 160 : 200);
        // 翻が増えて、満貫や跳満に届いたら、その場で書く。上がるたびに、大きくなる
        const limit = score.yakuman ? '' : limitOf(board.han, score.fu);
        if (gone() || limit === board.stamp) continue;
        const before = level;
        level = stepOf(limit);
        board.stamp = limit;
        board.hit = performance.now();
        // 前の段より、長く、大きく、明るく
        const time = 700 + (level - 2) * 420;
        gold.n = level;
        this.#light(level);
        if (before) { this.#dark(260); this.#play((sound) => sound.riser(0.26, 0.7 + level * 0.1)); await wait(260); }
        if (gone()) break;
        this.#show('昇格', time, { sub: before ? '昇格' : '', n: level });
        this.#jolt(22 + (level - 2) * 16);
        this.#play((sound) => sound.promote(level - 2, time / 1000));
        await wait(time);
      }
      if (gone()) break;
      // 満貫からは、止めてから叩きつける
      if (tier > 1) this.#light(tier);
      await wait(160 + tier * 110);

      // 6. 満貫からは、もう一度、暗くしてから叩きつける。数え役満は、ここで専用の演出
      if (counted) { await legend(score.title); if (gone()) break; board.stamp = score.title; board.hit = performance.now(); this.#light(tier); } else if (score.title) {
        this.#dark(480 + tier * 90);
        await wait(360 + tier * 90);
        if (gone()) break;
        board.stamp = score.title;
        board.hit = performance.now();
        // 満貫、跳満、倍満、三倍満、役満で、絵が違う
        const scene = FULL.find((name) => name === score.title) ?? '役満';
        this.#show(scene as SceneName, plan.title, { text: score.title });
        this.#jolt(30 + tier * 9);
        this.#play((sound) => { sound.impact(0.95 + tier * 0.07); sound.kyuin('発表', 1.15, sound.now + 0.03, 0, tier); sound.stab([-12, 0, 4, 7, 12].map((note) => note + tier), 1.4, 0.15); });
        await wait(plan.title);
      }
      // 7. 出し物。跳満から群れ、倍満から稲妻、三倍満から竜
      for (const act of plan.acts) {
        if (gone()) break;
        if (act === '群れ') { this.#play((sound) => { sound.riser(0.9, 0.9); sound.kyuin('余韻', 1, sound.now + 0.9, tier); }); this.#stampede(); await wait(1500); }
        if (act === '稲妻') for (let n = 0; n < 4 + (tier - 4) * 2 && !gone(); n++) { this.#bolt(n % 4); this.#jolt(36); this.#play((sound) => { sound.impact(1); sound.clap(1.3); }); await wait(330); }
        if (act === '竜') { const life = tier > 5 ? 6000 : 3800; this.#dark(life); this.#dragon(life, tiles.at(-1)!); this.#play((sound) => { sound.riser(1.6, 1.1); sound.impact(1.3, sound.now + 1.6); for (let i = 0; i < 5; i++) sound.kyuin('余韻', 0.9, sound.now + 1.6 + i * 0.42, i * 2); }); for (let left = life; left > 0 && !gone(); left -= 500) { this.#jolt(16); await wait(500); } }
      }
      if (gone()) break;

      // 8. 点が、回りながら上がる
      this.#play((sound) => sound.riser((plan.roll * 46) / 1000, power));
      for (let n = 1; n <= plan.roll && !gone(); n++) {
        board.total = Math.round((points * ease(n / plan.roll)) / 100) * 100;
        if (n % 2) this.#play((sound) => sound.coin(sound.now, Math.random() * 1.6 - 0.8, 0.22));
        if (n % 8 === 1 && tier) this.#rain(tiles, 6 + tier * 6);
        await wait(46);
      }
      if (gone()) break;
      await wait(tier * 55);
      board.total = points;
      board.hit = performance.now();
      if (tier) this.#flash();
      this.#jolt(16 + tier * 10);

      // 9. 勝ちの曲が始まって、花火。曲は、結果を見ているあいだも続く
      let long = 900;
      this.#play((sound) => { sound.impact(power + 0.2); sound.song(tier); });
      if (plan.laps) long = plan.laps * 3080 + 1800;
      for (let spent = 0, n = 0; spent < long && !gone(); spent += plan.gap, n++) {
        if (tier && spent < long - 900) {
          const [sx, sy] = [this.#w * (0.1 + Math.random() * 0.8), this.#h * (0.1 + Math.random() * 0.6)];
          this.#burst(sx, sy, 40 + tier * 14, n % 2 ? PAINTS.rainbow : PAINTS.gold, 420 + tier * 60);
          this.#ring(sx, sy, any(PAINTS.rainbow), 520);
          this.#play((sound) => sound.boom(sound.now, (sx / this.#w - 0.5) * 1.6));
          if (n % 3 === 0) this.#rain(tiles, tier * 8);
        }
        await wait(plan.gap);
      }
    }
    this.#stage(false);
    this.#clear();
  }

  /** 画面が、古いテレビのように、線になって落ちる。しばらく、何も起きない */
  async #blackout(time: number, gone: () => boolean) {
    this.#play((sound) => sound.cut(time / 1000 / this.#ground.speed() - 0.1));
    this.#add(time + 60, (age) => this.#off(age));
    for (let left = time; left > 0 && !gone(); left -= 250) await this.#ground.wait(Math.min(250, left));
  }

  /** 役満の、役ごとの演出。画面を全部使う。飛ばしたら、その場で終わる */
  async #legend(name: string, hand: readonly number[], won: number, gone: () => boolean) {
    const { still, speed, wait } = this.#ground;
    const { life, hit, still: pose, colors, draw, cues } = LEGENDS[name]!;
    const tile: View['tile'] = (kind) => { let one = this.#thick.get(kind); if (!one) this.#thick.set(kind, one = this.#ground.thick(kind)); return one; };
    // 「速く」を途中で押しても、絵と音がずれないように、1 つの時計で進める
    let [t, last] = [0, performance.now()];
    const clock = () => { const now = performance.now(); t += ((now - last) / 1000) * speed(); last = now; return t; };
    // 後ろの板や光は、よけておいて、終わったら戻す
    const under = this.#effects;
    this.#clear();
    this.#bits = [];
    const scene: Effect = { born: last, life: 600_000, draw: () => {
      const pen = this.#pen;
      const [w, h, at, shake] = [this.#w, this.#h, clock(), still ? 0 : this.#shake];
      pen.save();
      pen.beginPath(); pen.rect(0, 0, w, h); pen.clip();
      pen.fillStyle = '#000'; pen.fillRect(0, 0, w, h);
      // 揺れても、ふちに隙間が出ないように、揺れの分だけ大きく描く
      const grow = 1 + (shake * 2.4) / Math.min(w, h);
      pen.translate(w / 2 + Math.sin(at * 59) * shake, h / 2 + Math.cos(at * 77) * shake * 0.8);
      pen.scale(grow, grow);
      pen.translate(-w / 2, -h / 2);
      draw({ pen, w, h, t: still ? pose : at, tile, hand, won });
      pen.restore();
      // 始まりと終わりは、黒から、黒へ
      pen.fillStyle = `rgb(0 0 0 / ${1 - Math.min(clamp(at / 0.4), clamp((life - at) / 0.4))})`;
      pen.fillRect(0, 0, w, h);
    } };
    this.#effects.push(scene);
    const todo = [...cues].sort((a, b) => a.at - b.at);
    let thrown = false;
    while (clock() < life && !gone()) {
      while (todo[0] && todo[0].at <= t) { const { play, jolt } = todo.shift()!; this.#play(play); if (jolt) this.#jolt(jolt); }
      if (!thrown && t >= hit) { thrown = true; this.#burst(this.#w / 2, this.#h * 0.55, this.#w < 620 ? 130 : 240, colors, 900); }
      // 「速く」では、待つ時間も縮む
      await wait(30);
    }
    if (!gone()) this.#effects = under;
    this.#bits = [];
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
    this.#play((sound) => sound.together(count, speed()));
    const colors = players.map((player) => SEATS[player]!);
    // ぶつかる瞬間と、牌が分かれる（三家和なら、吸い込まれる）瞬間
    let spent = 0;
    for (const at of count > 2 ? [1350, 2450] : [420, 1200]) {
      await wait(at - spent);
      spent = at;
      if (gone()) return;
      this.#hit();
      this.#jolt(count > 2 ? 60 : 44);
      this.#burst(x, y, 60 * count, colors, 800);
      for (const [i, color] of colors.entries()) this.#ring(x, y, color, 700 + i * 160);
    }
    await wait(long - spent);
  }

  /** あがった瞬間。ふちの電球がつき、玉がこぼれる。点数を出す前なので、字は 1 つも出さない */
  async #jackpot(tier: number, gone: () => boolean) {
    const { wait, still } = this.#ground;
    const plan = jackpotOf(tier);
    const step = async (ms: number, each?: () => void) => { for (let left = ms; left > 0 && !gone(); left -= 250) { each?.(); await wait(Math.min(250, left)); } };
    if (plan.freeze) await this.#blackout(plan.freeze, gone);
    if (gone()) return;
    const hero = this.#hero;
    if (!hero) return;
    const long = plan.shout;
    const { from } = hero;
    // 1. キュインが鳴くあいだ、卓の上のあがり牌へ、寄りながら、光が集まる
    this.#light(tier);
    this.#dark(long + 200, 0.5);
    this.#focus = { x: from.x, y: from.y, zoom: 1.2 + tier * 0.06 };
    let land = 500;
    this.#play((sound) => { land = Math.min(long * 0.45, sound.jackpot(tier - 2, long / 1000) * 1000); });
    this.#aim(from.x, from.y, land);
    this.#gather(from.x, from.y);
    await step(land);
    if (gone()) return;
    // 2. 牌が浮き上がって、そこへ向けて、虹が押し寄せる
    this.#leap();
    const { x, y, wide } = this.#stand();
    this.#show(this.#next(GLOWS[tier]!), long - land + 250, { x, y, n: wide });
    if (plan.beacon) this.#add((long - land) / this.#ground.speed(), (age, part) => this.#beacons(x, y, age, part));
    if (!still && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(Array.from({ length: tier * 2 }, () => [90, 50]).flat());
    // 高い手では、止まらずに、何度も叩きつける
    for (let n = 0; n < plan.slams && !gone(); n++) {
      this.#hit();
      this.#jolt(34 + tier * 7 + n * 8);
      this.#burst(x, y, 90 + tier * 24 + n * 30, PAINTS.rainbow, 760 + tier * 60);
      this.#ring(x, y, n % 2 ? '#ffffff' : '#ffd93b', 900);
      if (n) this.#play((sound) => { sound.impact(0.8 + n * 0.1); sound.clap(1.1); });
      await step(n + 1 < plan.slams ? 900 : long - land - n * 900, () => { this.#pour(plan.balls, x, y); this.#gather(x, y); });
    }
    this.#focus = null;
  }

  /** 流局。three は、三家和の 3 人と、その 1 枚 */
  async nothing(title: string, three?: { players: readonly number[]; tile: number; from: number }) {
    this.#focus = null;
    this.#play((sound) => sound.groove(0));
    if (three) {
      this.#skipped = false;
      this.#stage(true);
      await this.#together(three.players, three.tile, three.from, () => !this.#on || !this.#ground.live() || this.#skipped);
      this.#clear();
      this.#stage(false);
    }
    this.#word(title, this.#w / 2, this.#h * 0.42, 1300, 1.4);
    await this.#ground.wait(1300);
    this.#clear();
  }

  #clear() { this.#effects = []; this.#focus = null; this.#hero = null; this.#light(0); }
  /** ふちの電球と、上の帯の色。0 なら消す */
  #light(tier: number) { this.#lamps = tier; document.documentElement.classList.toggle('jackpot', tier > 0); }
  /** あがりの演出のあいだだけ、押すと飛ばせるようにする */
  #stage(on: boolean) {
    // 見本では、まだ 1 コマも描いていない。場所を決める前に、大きさを測っておく
    [this.#w, this.#h] = [this.#ground.host.clientWidth, this.#ground.host.clientHeight];
    this.#scene = on; this.#canvas.style.pointerEvents = on ? 'auto' : ''; this.#canvas.style.cursor = on ? 'pointer' : '';
  }

  // ---- 部品 ----

  #add(life: number, draw: Effect['draw']) { this.#effects.push({ born: performance.now(), life, draw }); if (this.#effects.length > 60) this.#effects.shift(); }
  #jolt(power: number) { if (!this.#ground.still) this.#shake = Math.max(this.#shake, power); }

  #next(from: readonly SceneName[]) { const name = pick(from, this.#shown.get(from)); this.#shown.set(from, name); return name; }
  /** その場面だけの絵を出す。n は、あとから変えてもいい */
  #show(name: SceneName, ms: number, now: Partial<Pick<Stage, 'text' | 'sub' | 'n' | 'color' | 'x' | 'y' | 'tile' | 'seats'>> = {}) {
    // 「速く」では、絵も速く終わらせて、次の絵と重ならないようにする
    const life = ms / 1000;
    const speed = this.#ground.speed();
    const full = FULL.includes(name);
    // 動きを減らす設定では、画面全体の光を弱くする
    const soft = this.#ground.still && Object.values(GLOWS).some((one) => one.includes(name));
    this.#add(ms / speed, (age, part) => {
      const pen = this.#pen;
      const { still, draw } = SCENES[name];
      pen.save();
      if (full) pen.globalAlpha = Math.min(1, part * 14, (1 - part) * 8);
      draw({ pen, w: this.#w, h: this.#h, t: this.#ground.still ? life * still : (age / 1000) * speed, life, text: '', sub: '', n: 0, color: '#ffffff', x: 0, y: 0, ...now });
      pen.restore();
      if (soft) { pen.fillStyle = 'rgb(4 2 20 / .55)'; pen.fillRect(0, 0, this.#w, this.#h); }
    });
  }

  /** 白く光らせる。1 秒に 1 回まで */
  #flash() {
    const now = performance.now();
    if (this.#ground.still || now - this.#flashed < 1000) return;
    this.#flashed = now;
    this.#add(520, (_age, part) => { this.#pen.fillStyle = `rgb(255 250 225 / ${0.6 * (1 - part) ** 2})`; this.#pen.fillRect(0, 0, this.#w, this.#h); });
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
  /** 牌を、どくんと大きくする */
  #hit() { if (this.#hero) this.#hero.hit = performance.now(); }
  #won({ sprite, from, leapt, hit }: Hero, now: number) {
    const pen = this.#pen;
    const { still } = this.#ground;
    const to = this.#stand();
    const p = leapt ? still ? 1 : ease((now - leapt) / 320) : 0;
    const [x, y] = [from.x + (to.x - from.x) * p, from.y + (to.y - from.y) * p];
    const beat = still || !leapt ? 0 : Math.max(0, 1 - (now - hit) / 380) ** 2;
    const wide = (Math.max(from.wide, 34) + (to.wide - Math.max(from.wide, 34)) * p) * (1 + beat * 0.28);
    pen.save();
    // もとの場所と、光の糸でつなぐ。卓のどの牌だったかが、分かるように
    if (p) {
      const line = pen.createLinearGradient(from.x, from.y, x, y);
      line.addColorStop(0, 'rgb(255 226 120 / .9)'); line.addColorStop(1, 'rgb(255 226 120 / .15)');
      pen.strokeStyle = line; pen.lineWidth = 5; pen.beginPath(); pen.moveTo(from.x, from.y); pen.lineTo(x, y); pen.stroke();
      pen.lineWidth = 3; pen.strokeStyle = '#ffe278'; pen.beginPath(); pen.ellipse(from.x, from.y, from.wide * 0.95, from.wide * 0.6, 0, 0, Math.PI * 2); pen.stroke();
    }
    pen.translate(x, y);
    if (p && !still) pen.rotate(Math.sin((now - leapt) / 260) * 0.035);
    pen.shadowColor = 'rgb(255 214 70 / .95)'; pen.shadowBlur = 20 + beat * 50;
    const edge = wide * 0.055;
    pen.fillStyle = beat > 0.3 ? '#fff3b0' : '#ffc21a';
    pen.beginPath(); pen.roundRect(-wide / 2 - edge, -wide * 0.6875 - edge, wide + edge * 2, wide * 1.375 + edge * 2, edge * 2); pen.fill();
    pen.shadowBlur = 0;
    pen.drawImage(sprite, -wide / 2, -wide * 0.6875, wide, wide * 1.375);
    pen.restore();
  }
  /** 画面のまわりから、牌をねらう光の線。だんだん短くなって、牌に届く */
  #aim(x: number, y: number, life: number) {
    const { still, speed } = this.#ground;
    this.#add(life / speed(), (_age, part) => {
      const pen = this.#pen;
      const far = Math.hypot(this.#w, this.#h);
      const p = still ? 0.6 : part;
      pen.save();
      pen.globalCompositeOperation = 'lighter';
      pen.translate(x, y);
      for (let i = 0; i < 28; i++) {
        const way = (i / 28) * Math.PI * 2 + (i % 3) * 0.07;
        const near = 40 + far * (1 - p) ** 2 * (0.5 + (i % 5) * 0.12);
        const long = far * (0.12 + 0.3 * (1 - p));
        const ray = pen.createLinearGradient(Math.cos(way) * near, Math.sin(way) * near, Math.cos(way) * (near + long), Math.sin(way) * (near + long));
        ray.addColorStop(0, '#fffbe0'); ray.addColorStop(1, `hsl(${i * 40} 100% 60% / 0)`);
        pen.strokeStyle = ray; pen.lineWidth = 7 - (i % 3) * 2;
        pen.beginPath(); pen.moveTo(Math.cos(way) * near, Math.sin(way) * near); pen.lineTo(Math.cos(way) * (near + long), Math.sin(way) * (near + long)); pen.stroke();
      }
      // 牌を囲む輪が、縮んで、ぴたりと合う
      for (const [k, color] of ['#ff3b6b', '#ffd93b'].entries()) { pen.globalAlpha = Math.min(1, p * 4); pen.strokeStyle = color; pen.lineWidth = 6; pen.beginPath(); pen.arc(0, 0, 38 + Math.min(this.#w, this.#h) * 0.5 * (1 - p) ** (1.4 + k), 0, Math.PI * 2); pen.stroke(); }
      pen.restore();
    });
  }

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

  /** 帯が走って、太い文字が叩きつけられる。「ツモ」と「ロン」だけ */
  #cutin(text: string, paint: Paint, { sub, seat, life, size }: { sub: string; seat: number; life: number; size: number }) {
    this.#add(life, (age, part) => {
      const pen = this.#pen;
      const [w, h] = [this.#w, this.#h];
      const still = this.#ground.still;
      const leave = clamp((1 - part) * 7);
      const fit = Math.min(w / (text.length * 1.12), h * 0.3, 210) * Math.min(size, 1.9) * (size > 1 && text.length > 3 ? 0.72 : 1);
      const letter = Math.min(fit, (w * 0.94) / (text.length * 1.04));
      const y = h * (0.44 + (seat === 0 ? 0.1 : seat === 2 ? -0.1 : 0));
      pen.save();
      pen.translate(w / 2, y);
      if (!still) pen.rotate(-0.04);
      const band = letter * 1.28 * leave;
      const run = still ? 1 : ease(age / 200);
      // 虹の字のときは、後ろの虹が見えるくらいに薄くする
      pen.fillStyle = `rgb(10 4 30 / ${paint === 'rainbow' ? 0.42 : 0.86})`;
      pen.fillRect(-w, -band / 2, w * 2 * run, band);
      pen.fillStyle = SEATS[seat]!;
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
        this.#plain(sub, w / 2, y + band / 2 + small * 1.5 + (still ? 0 : w * 0.005), small);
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
    const slide = paint === 'rainbow' && !this.#ground.still ? age / 1300 : 0;
    for (let i = 0; i <= 12; i++) {
      const at = ((i / 12 + slide) % 1) * (paint === 'rainbow' ? colors.length : colors.length - 1);
      shine.addColorStop(i / 12, paint === 'rainbow' ? colors[Math.floor(at) % colors.length]! : colors[Math.min(colors.length - 1, Math.round((i / 12) * (colors.length - 1)))]!);
    }
    // 虹のときは、まわりにも色がにじむ
    if (paint === 'rainbow') { pen.save(); pen.globalCompositeOperation = 'lighter'; pen.strokeStyle = shine; for (const [line, alpha] of [[0.62, 0.16], [0.46, 0.22], [0.34, 0.3]] as const) { pen.globalAlpha *= alpha; pen.lineWidth = size * line; pen.strokeText(text, x, y); pen.globalAlpha /= alpha; } pen.restore(); }
    for (const [line, color] of [[0.24, '#16021f'], [0.14, '#ffffff'], [0.07, '#3a0010']] as const) { pen.lineWidth = size * line; pen.strokeStyle = color; pen.strokeText(text, x, y); }
    pen.fillStyle = shine;
    pen.fillText(text, x, y);
    if (paint !== 'rainbow' || this.#ground.still) return;
    // 白い光が、文字の上を左から右へ走る
    const run = ((age / 900) % 1.4) * (wide + size * 2) - wide / 2 - size;
    const gleam = pen.createLinearGradient(x + run - size * 0.5, y - size * 0.2, x + run + size * 0.5, y + size * 0.2);
    for (const [stop, alpha] of [[0, 0], [0.5, 0.95], [1, 0]] as const) gleam.addColorStop(stop, `rgb(255 255 255 / ${alpha})`);
    pen.fillStyle = gleam;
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
      this.#plain(text, 0, 0, size);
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
  /** 光の粒を、その場所へ集める */
  #gather(x: number, y: number) {
    if (this.#ground.still) return;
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
  /** 銀色の玉が、あがり牌からあふれ出す */
  #pour(count: number, x: number, y: number) {
    if (this.#ground.still) return;
    for (let i = 0; i < count; i++) {
      this.#put({ x: x + (Math.random() - 0.5) * 60, y, vx: (Math.random() - 0.5) * this.#w * 0.9, vy: -260 - Math.random() * 520, turn: 0, spin: 0, size: 13 + Math.random() * 7, color: '', ball: true, born: performance.now(), life: 2200, fall: 1300 });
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
  /** 上の両角の赤い灯が、あがり牌を照らす */
  #beacons(x: number, y: number, age: number, part: number) {
    const pen = this.#pen;
    const size = Math.min(54, this.#w * 0.09);
    const far = Math.hypot(this.#w, this.#h) * 0.8;
    for (const side of [0, 1]) {
      pen.save();
      pen.translate(side ? this.#w - size * 1.5 : size * 1.5, size * 1.7);
      pen.globalAlpha = Math.min(1, part * 12, (1 - part) * 8);
      const turn = Math.atan2(y - size * 1.7, x - (side ? this.#w - size * 1.5 : size * 1.5)) + (this.#ground.still ? 0 : Math.sin(age / 260 + side * 2) * 0.16);
      for (const wide of [0.2, 0.09]) {
        pen.save();
        pen.rotate(turn);
        const light = pen.createRadialGradient(0, 0, 0, 0, 0, far);
        light.addColorStop(0, 'rgb(255 60 40 / .42)');
        light.addColorStop(1, 'rgb(255 30 30 / 0)');
        pen.fillStyle = light;
        pen.beginPath(); pen.moveTo(0, 0); pen.arc(0, 0, far, -wide, wide); pen.fill();
        pen.restore();
      }
      pen.fillStyle = '#d4121a';
      pen.beginPath(); pen.arc(0, 0, size * 0.62, Math.PI, 0); pen.lineTo(size * 0.62, size * 0.4); pen.lineTo(-size * 0.62, size * 0.4); pen.fill();
      pen.fillStyle = 'rgb(255 235 200 / .85)';
      pen.beginPath(); pen.ellipse(Math.sin(turn) * size * 0.34, -size * 0.05, size * (0.1 + 0.12 * Math.abs(Math.cos(turn))), size * 0.3, 0, 0, Math.PI * 2); pen.fill();
      pen.fillStyle = '#2a2a33';
      pen.fillRect(-size * 0.78, size * 0.38, size * 1.56, size * 0.28);
      pen.restore();
    }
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
  #stampede() {
    if (this.#ground.still) return;
    const bird = this.#ground.sprite(18 * 4);
    for (let i = 0; i < (this.#w < 620 ? 22 : 46); i++) this.#put({ x: -80 - Math.random() * this.#w * 0.9, y: this.#h * (0.12 + Math.random() * 0.72), vx: this.#w * (0.95 + Math.random() * 0.5), vy: (Math.random() - 0.5) * 60, turn: (Math.random() - 0.5) * 0.5, spin: (Math.random() - 0.5) * 3, size: 44 + Math.random() * 40, color: '#fff', sprite: bird, born: performance.now(), life: 2300, fall: 0 });
  }
  /** 牌でできた竜が、画面をうねって回る。頭はあがり牌で、胴は萬子、筒子、索子を並べる */
  #dragon(life: number, head: HTMLCanvasElement) {
    if (this.#ground.still) return;
    const body = Array.from({ length: 54 }, (_, i) => this.#ground.sprite(((i * 4) % 108) + 1));
    const beard = this.#ground.sprite(33 * 4 + 1);
    this.#add(life, (age, part) => {
      const pen = this.#pen;
      const [w, h] = [this.#w, this.#h];
      const size = Math.min(w, h) * 0.13;
      // 左の外から入って、大きく 2 回うねって、上へ抜ける
      const path = (at: number) => { const t = Math.max(0, at); return { x: w * (0.5 + 0.56 * Math.sin(t * 2.1 - 1.9)) + Math.cos(t * 5) * w * 0.05, y: h * (0.95 - t * 0.19 + 0.2 * Math.sin(t * 3.3)) }; };
      const now = part * 6.2;
      pen.save();
      pen.globalAlpha = Math.min(1, part * 10, (1 - part) * 8);
      for (let i = body.length; i >= 0; i--) {
        const at = now - i * 0.052;
        if (at < 0) continue;
        const [here, next] = [path(at), path(at + 0.03)];
        const wide = i ? size * (0.9 - (i / body.length) * 0.55) : size * 1.9;
        pen.save();
        pen.translate(here.x, here.y + Math.sin(age / 130 - i * 0.4) * size * 0.12);
        pen.rotate(Math.atan2(next.y - here.y, next.x - here.x) + Math.PI / 2);
        pen.shadowColor = PAINTS.rainbow[(i + Math.floor(age / 400)) % 6]!;
        pen.shadowBlur = i ? 14 : 44;
        if (!i) for (const side of [-1, 1]) { pen.save(); pen.translate(side * wide * 0.52, wide * 0.1); pen.rotate(side * (0.55 + Math.sin(age / 180) * 0.12)); pen.drawImage(beard, -wide * 0.16, -wide * 0.75, wide * 0.32, wide * 0.95); pen.restore(); }
        pen.drawImage(i ? body[i - 1]! : head, -wide / 2, -wide * 0.69, wide, wide * 1.375);
        pen.restore();
      }
      pen.restore();
    });
  }
  #put(bit: Bit) { this.#bits.push(bit); if (this.#bits.length > 700) this.#bits.splice(0, this.#bits.length - 700); }

  /** あがり牌のまわりの、金のふち */
  #gilt(x: number, y: number, wide: number, tall: number) {
    const pen = this.#pen;
    const edge = Math.max(4, wide * 0.055);
    pen.save();
    pen.shadowColor = '#ffb300';
    pen.shadowBlur = wide * 0.3;
    pen.fillStyle = '#ffc21a';
    pen.beginPath(); pen.roundRect(x - edge, y - edge, wide + edge * 2, tall + edge * 2, edge * 2); pen.fill();
    pen.restore();
  }

  /** あがった手、役、翻、点を並べた板 */
  #board({ tiles: sprites, laid, yaku, han, stamp, total, born, hit: struck, grand: big }: Board) {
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
    pen.fillStyle = 'rgb(12 3 32 / .66)';
    pen.fillRect(0, h / 2 - (tall / 2) * open, w, tall * open);
    pen.fillStyle = '#ffd93b';
    for (const y of [h / 2 - (tall / 2) * open, h / 2 + (tall / 2) * open - 6]) pen.fillRect(0, y, w, 6);
    if (open < 0.9) { pen.restore(); return; }

    const one = Math.min(58, (wide - 40) / (sprites.length + 1.2));
    const left = w / 2 - (one * (sprites.length + 1)) / 2;
    for (const [i, sprite] of sprites.entries()) {
      if (i >= laid) break;
      const last = i === sprites.length - 1;
      // あがり牌は、離して、大きく、金のふちを付ける
      const [x, y, size] = last ? [left + i * one + one * 0.45, top + 16 - (still ? 0 : Math.abs(Math.sin(age / 260)) * 6), one * 1.28] : [left + i * one, top + 22 + one * 0.3, one - 3];
      if (last) this.#gilt(x, y, size, size * 1.375);
      pen.drawImage(sprite, x, y, size, size * 1.375);
    }
    const list = top + 22 + one * 1.78 + 14;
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
    // 上に「8 翻　倍満」、下に点。点が出るまでは、真ん中に大きく
    const first = [han ? `${han} 翻` : '', stamp].filter(Boolean).join('　');
    if (first) {
      const pop = still || total ? 1 : 1 + (stamp ? 1 : 0.5) * (1 - ease(hit / 200));
      pen.save();
      pen.translate(w / 2, floor + main * (total ? 0.55 : 1));
      pen.scale(pop, pop);
      this.#big(first, 0, 0, Math.min(main * (total ? 0.86 : 1.2), (wide * 0.9) / (first.length * 0.88)), big || han > 5 ? 'rainbow' : stamp ? 'fire' : 'gold', age);
      pen.restore();
    }
    if (total) this.#big(`${total.toLocaleString()} 点`, w / 2, floor + main * 1.6, main * 0.92, big ? 'rainbow' : 'gold', age);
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
      const at = this.#focus?.seat === undefined ? { x: this.#focus?.x ?? w / 2, y: this.#focus?.y ?? h / 2 } : this.#ground.front(this.#focus.seat);
      table.style.transformOrigin = `${at.x}px ${at.y}px`;
      table.style.transform = `translate(${shaking ? Math.sin(time / 17) * this.#shake : 0}px, ${shaking ? Math.cos(time / 13) * this.#shake * 0.7 : 0}px) scale(${this.#zoom})`;
    } else if (table.style.transform) table.style.transform = '';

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
    const beat = (0.14 + this.#heat * 0.13) * (this.#ground.still ? 1 : 1 + 0.35 * Math.sin(time / 380));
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

  /** 音を鳴らす。見えていないときは鳴らさない */
  #play(work: (sound: Sound) => void) { const sound = this.#ground.sound(); if (sound && !document.hidden) work(sound); }
}
