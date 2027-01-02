// 卓の進行。3 人か 4 人に順番に聞いて、ルールのとおりに進める。画面のことは何も知らない。
import { evaluate, payments, rankOf, type Score, type Win } from './score.ts';
import { faceOf, STANDARD, type Rules } from './rules.ts';
import { waits } from './shanten.ts';
import { countKinds, ENDS, isEnd, isHonor, inUse, isKan, isRed, kindOf, NORTH, suitOf, type Meld, type Seats } from './tiles.ts';

export interface Thrown { tile: number; riichi: boolean; called: boolean; /** ツモったまま切った */ straight: boolean }
export interface Player {
  hand: number[];
  drawn: number | null;
  melds: Meld[];
  river: Thrown[];
  /** 抜いた北（3 人のときだけ） */
  norths: number[];
  riichi: 0 | 1 | 2;
  ippatsu: boolean;
  /** あがり牌を見送った。立直のあとなら、最後まで続く */
  missed: boolean;
}
export interface TurnOptions { tsumo: boolean; /** 切ると立直できる牌 */ riichi: number[]; ankan: number[]; kakan: number[]; /** 抜ける北。同じ牌なので、あっても 1 枚だけ入れる */ north: number[]; nine: boolean; discards: number[] }
export interface CallOptions { tile: number; from: number; ron: boolean; pon: [number, number][]; chi: [number, number][]; kan: boolean }
export type Turn = { type: 'tsumo' } | { type: 'discard'; tile: number; riichi?: boolean } | { type: 'ankan'; kind: number } | { type: 'kakan'; tile: number } | { type: 'north'; tile: number } | { type: 'nine' };
export type Call = { type: 'pass' } | { type: 'ron' } | { type: 'kan' } | { type: 'pon' | 'chi'; use: [number, number] };
export interface Brain {
  turn(game: Game, me: number, options: TurnOptions): Turn | Promise<Turn>;
  call(game: Game, me: number, options: CallOptions): Call | Promise<Call>;
}
export interface Winner { player: number; tile: number; hand: number[]; melds: Meld[]; score: Score; points: number; /** 大三元か大四喜を、最後に鳴かせた人（包） */ liable?: number }
/** 点の支払い 1 つ。リーチ棒は、前に出してあるので入らない */
export interface Flow { from: number; to: number; points: number }
export interface Result {
  title: string;
  winners: Winner[];
  from: number | null;
  /** 流局したときに、手を開ける人 */
  tenpai: boolean[];
  deltas: number[];
  /** 誰が誰に払ったか */
  flows: Flow[];
  /** 親が続く */
  again: boolean;
  aborted: boolean;
}
export type Happening = { type: 'deal' | 'dora' | 'end' } | { type: 'draw' | 'riichi' | 'discard' | 'north'; player: number; tile: number } | { type: 'meld'; player: number; meld: Meld } | { type: 'say'; player: number; word: string } | { type: 'result'; result: Result };

/** 局の始まり。ここからなら、ほかの画面でも続きを打てる */
export interface Mark { round: number; honba: number; sticks: number; scores: number[]; over: boolean }

/** 1 局の記録。山と、聞いた順の答えがあれば、同じ局をもう 1 度進められる。まだ答えていない人のところは null */
export interface Tape { mark: Mark; wall: number[]; dice: [number, number]; acts: (Turn | Call | null)[] }

const DEAD = 14;

export class Game {
  /** 席の数。渡された考え方の数で決まる */
  readonly seats: Seats;
  scores: number[];
  /** 何局目か。席の数だけ進むと、東場から南場、西場へ移る */
  round = 0;
  honba = 0;
  sticks = 0;
  wall: number[] = [];
  players: Player[] = [];
  /** 次に引く場所と、槓の数と、めくれたドラの数。抜いた北の数は norths */
  next = 0;
  kans = 0;
  shown = 0;
  over = false;
  /** 山をどこから取るかを決める、2 つのサイコロ */
  dice: [number, number] = [1, 1];
  current = 0;
  #hidden = 0;
  #quiet = true;
  #brains: Brain[];
  #tell: (event: Happening) => void | Promise<void>;
  #random: () => number;
  /** 1 なら東風戦、2 なら半荘戦 */
  readonly winds: 1 | 2;
  readonly rules: Rules;
  /** 起家の席。対局ごとに抽選する。遠隔対戦では、画面ごとに自分を 0 番の席に回すのに使う */
  spin: number;
  /** 続けるなら、どこからか。今の局の始まりで、結果が出たあとは、次の局の始まり */
  mark: Mark | null = null;
  /** 今の局の記録。配るか、だれかが答えるたびに、onTape を呼ぶ */
  tape: Tape | null = null;
  onTape: () => void = () => {};
  /** 記録のとおりに進めているときに、だれが、何を聞かれて、どう答えたか */
  onFollow: (player: number, options: TurnOptions | CallOptions, answer: Turn | Call) => void = () => {};
  /** 次に配る山と、先に決まっている答え。記録のとおりに進めるときに使う */
  #script: Tape | null = null;
  #told: (Turn | Call)[] = [];

  constructor(brains: Brain[], tell: (event: Happening) => void | Promise<void> = () => {}, random: () => number = Math.random, winds: 1 | 2 = 1, spin = 0, rules: Rules = STANDARD) {
    this.rules = rules;
    this.winds = winds;
    this.spin = spin;
    this.seats = brains.length === 3 ? 3 : 4;
    this.scores = this.#each(() => this.seats === 3 ? 35000 : 25000);
    this.#brains = brains;
    this.#tell = tell;
    this.#random = random;
  }

  #each<T>(make: (seat: number) => T): T[] { return Array.from({ length: this.seats }, (_, seat) => make(seat)); }
  /** その人から見た、残りの人。下家から順に */
  #others(from: number) { return this.#each((i) => (from + i) % this.seats).slice(1); }
  get dealer() { return (this.round + this.spin) % this.seats; }
  /** 順位の順に並べた席。同じ点なら、起家に近いほうが上 */
  ranking(): number[] { return rankOf(this.scores, this.spin); }
  windOf(player: number) { return (player - this.dealer + this.seats) % this.seats; }
  get roundWind() { return Math.floor(this.round / this.seats); }
  /** 東 1 局の「1」 */
  get kyoku() { return this.round % this.seats + 1; }
  /** 使う牌の数 */
  get size() { return this.seats === 3 ? 108 : 136; }
  get norths() { return this.players.reduce((sum, { norths }) => sum + norths.length, 0); }
  /** あと何回ツモれるか */
  get left() { return this.size - DEAD - this.kans - this.norths - this.next; }
  /** 槓や北抜きの代わりに、もう引いた牌が、山のどこにあったか。山の終わりから、上の牌、下の牌の順に取る */
  get spent() { return Array.from({ length: this.kans + this.norths }, (_, i) => this.size - 2 - (i >> 1) * 2 + i % 2); }
  // ドラの表示は、代わりに引く牌の隣から。3 人のときは、北の分だけ、代わりの牌が 4 枚多い
  #shown(below: 0 | 1) { const first = this.size - (this.seats === 3 ? 10 : 6) + below; return Array.from({ length: this.shown }, (_, i) => this.wall[first - i * 2]!); }
  get indicators() { return this.#shown(0); }
  get under() { return this.#shown(1); }
  closed(player: number) { return this.players[player]!.melds.every(({ type }) => type === 'ankan'); }
  /** ツモった牌も入れた、今の手 */
  held(player: number) { const { hand, drawn } = this.players[player]!; return drawn === null ? hand : [...hand, drawn]; }
  /** 自分で 4 枚とも使っている牌は、待ちに数えない */
  #waits(hand: number[], melds: Meld[], norths: number[]) { const mine = countKinds([...hand, ...norths, ...melds.flatMap(({ tiles }) => tiles)]); return waits(countKinds(hand), melds.length).filter((kind) => mine[kind]! < 4); }
  waitsOf(player: number) { const { hand, melds, norths } = this.players[player]!; return this.#waits(hand, melds, norths); }
  /** 聴牌した手が、どの待ちでロンしても、少なくともいくらか。役のない待ちがあれば null。裏ドラと一発は、まだ分からないので数えない */
  promised(player: number): Score | null {
    const all = this.waitsOf(player).map((kind) => this.#win(player, kind * 4 + 1, false, { ippatsu: false, last: false, under: [] }));
    return all.length && all.every((one) => one !== null) ? all.reduce((low, one) => one.basic < low.basic ? one : low) : null;
  }
  furiten(player: number) {
    const { river, missed } = this.players[player]!;
    const mine = this.waitsOf(player);
    return mine.length > 0 && (missed || river.some(({ tile }) => mine.includes(kindOf(tile))));
  }

  async play() {
    while (!this.over) {
      this.mark = this.#now();
      const result = await this.hand();
      this.mark = this.#after(result);
      await this.#tell({ type: 'result', result });
      this.settle(result);
    }
    await this.#tell({ type: 'end' });
  }

  #now(): Mark { const { round, honba, sticks, scores, over } = this; return { round, honba, sticks, scores: [...scores], over }; }
  /** ほかの画面で始まった対局の、続きから始める */
  resume(mark: Mark) { Object.assign(this, mark, { scores: [...mark.scores] }); }
  /** 次の局を、記録のとおりに進める。答えを使いきったら、そこからは、いつものように聞く */
  follow(tape: Tape) { this.#script = tape; this.resume(tape.mark); }
  /** 記録の答えが、まだ残っている */
  get following() { return this.#script !== null || this.#told.length > 0; }
  /** 答えを聞いて、聞いた順に書き留める */
  async #hear<T extends Turn | Call>(player: number, options: TurnOptions | CallOptions, ask: () => T | Promise<T>): Promise<T> {
    const { acts } = this.tape!;
    const at = acts.push(this.#told[0] ?? null) - 1;
    if (this.#told.length) { const told = this.#told.shift() as T; this.onFollow(player, options, told); return told; }
    const answer = await ask();
    acts[at] = answer;
    this.onTape();
    return answer;
  }

  /** この結果のあとの、局の始まり。卓は、まだ動かさない */
  #after(result: Result): Mark {
    const now = this.#now();
    this.settle(result);
    const next = this.#now();
    this.resume(now);
    return next;
  }
  /** 点を動かして、次の局へ進める */
  settle(result: Result) {
    for (const [seat, change] of result.deltas.entries()) this.scores[seat]! += change;
    if (result.winners.length) this.sticks = 0;
    const top = Math.max(...this.scores);
    let [行き先, 手] = [1, this.round];
    for (; 行き先; ) switch (行き先) {
      // 手は、今の局。終わるなら -1
      case 1: 行き先 = this.rules.bust && this.scores.some((score) => score < 0) ? 5 : result.aborted || 手 < this.winds * this.seats - 1 || top < (this.seats === 3 ? 40000 : 30000) ? 3 : 2; break;
      // 最後の局（4 人なら東 4 局か南 4 局）からは、30,000 点（3 人なら 40,000 点）に届いた人がいれば終わり。親が続くときは、親がトップのときだけ
      case 2: 行き先 = !result.again || (this.scores[this.dealer] === top && this.ranking()[0] === this.dealer) ? 5 : 3; break;
      case 3: 行き先 = 手 + Number(!result.again) >= (this.winds + 1) * this.seats ? 5 : 4; break;
      case 5: 手 = -1; 行き先 = 4; break;
      case 4: this.honba = result.again || !result.winners.length ? this.honba + 1 : 0; this.round += Number(!result.again); 行き先 = 0; break;
    }
    if (手 < 0) {
      this.over = true;
      // 残った供託は、トップの人がもらう
      this.scores[this.ranking()[0]!]! += this.sticks * 1000;
      this.sticks = 0;
    }
  }

  #deal() {
    this.wall = Array.from({ length: 136 }, (_, tile) => tile).filter((tile) => inUse(kindOf(tile), this.seats));
    for (let i = this.size - 1; i > 0; i--) { const j = Math.floor(this.#random() * (i + 1)); [this.wall[i], this.wall[j]] = [this.wall[j]!, this.wall[i]!]; }
    this.dice = [1 + Math.floor(this.#random() * 6), 1 + Math.floor(this.#random() * 6)];
    if (this.#script) {
      [this.wall, this.dice] = [[...this.#script.wall], this.#script.dice];
      const { acts } = this.#script;
      // 何人かに同時に聞いて、答えのないところがあれば、その手前まで
      this.#told = acts.slice(0, [...acts, null].indexOf(null)) as (Turn | Call)[];
      this.#script = null;
    }
    this.tape = { mark: this.#now(), wall: [...this.wall], dice: this.dice, acts: [] };
    this.players = this.#each(() => ({ hand: [], drawn: null, melds: [], river: [], norths: [], riichi: 0, ippatsu: false, missed: false }));
    this.current = this.dealer;
    this.next = 0;
    this.kans = 0;
    this.shown = 1;
    this.#hidden = 0;
    this.#quiet = true;
    for (let lap = 0; lap < 4; lap++) for (let i = 0; i < this.seats; i++) {
      const player = this.players[(this.dealer + i) % this.seats]!;
      player.hand.push(...this.wall.slice(this.next, this.next += lap < 3 ? 4 : 1));
    }
    for (const { hand } of this.players) hand.sort((a, b) => a - b);
  }

  #win(player: number, tile: number, tsumo: boolean, more: Partial<Win> = {}): Score | null {
    const { hand, melds, riichi, ippatsu, river, norths } = this.players[player]!;
    if (!waits(countKinds(hand), melds.length).includes(kindOf(tile))) return null;
    return evaluate({
      hand: [...hand, tile], melds, tile, tsumo, round: this.roundWind, seat: this.windOf(player), riichi, ippatsu,
      last: this.left === 0, first: tsumo && this.#quiet && !river.length, indicators: this.indicators, under: this.under, seats: this.seats, norths: norths.length, rules: this.rules, ...more,
    });
  }

  #turnOptions(player: number, rinshan: boolean, banned: number[]): TurnOptions {
    const me = this.players[player]!;
    const held = this.held(player);
    const counts = countKinds(held);
    const first = this.#quiet && !me.river.length;
    const canKan = me.drawn !== null && this.left > 0 && this.kans < 4;
    const ankan = canKan ? counts.flatMap((n, kind) => n === 4 ? [kind] : []).filter((kind) => {
      if (!me.riichi) return true;
      // 立直のあとは、引いた牌でする、待ちの変わらない槓だけ
      if (kindOf(me.drawn!) !== kind) return false;
      const after = countKinds(me.hand.filter((tile) => kindOf(tile) !== kind));
      return String(waits(after, me.melds.length + 1)) === String(this.waitsOf(player));
    }) : [];
    const riichi = !me.riichi && me.drawn !== null && this.closed(player) && this.scores[player]! >= 1000 && this.left >= this.seats
      ? held.filter((tile) => this.#waits(held.filter((t) => t !== tile), me.melds, me.norths).length > 0) : [];
    return {
      tsumo: me.drawn !== null && Boolean(this.#win(player, me.drawn, true, { rinshan })),
      riichi, ankan,
      kakan: canKan && !me.riichi ? held.filter((tile) => me.melds.some((meld) => meld.type === 'pon' && kindOf(meld.tiles[0]!) === kindOf(tile))) : [],
      // 立直のあとは、引いた北だけ
      north: this.seats === 3 && me.drawn !== null && this.left > 0 ? (me.riichi ? [me.drawn] : [me.drawn, ...me.hand]).filter((tile) => kindOf(tile) === NORTH).slice(0, 1) : [],
      nine: first && me.drawn !== null && ENDS.filter((kind) => counts[kind]).length >= 9,
      discards: me.riichi ? [me.drawn!] : held.filter((tile) => !banned.includes(kindOf(tile))),
    };
  }

  #callOptions(player: number, tile: number, from: number): CallOptions {
    const me = this.players[player]!;
    const kind = kindOf(tile);
    const same = me.hand.filter((t) => kindOf(t) === kind);
    const open = !me.riichi && this.left > 0;
    const chi: [number, number][] = [];
    if (open && this.seats === 4 && player === (from + 1) % 4 && !isHonor(kind)) {
      for (const [a, b] of [[-2, -1], [-1, 1], [1, 2]] as const) {
        if (suitOf(kind + a) !== suitOf(kind) || suitOf(kind + b) !== suitOf(kind) || kind + a < 0) continue;
        chi.push(...this.#pairs(me.hand.filter((t) => kindOf(t) === kind + a), me.hand.filter((t) => kindOf(t) === kind + b)));
      }
    }
    const pon = open && same.length >= 2 ? this.#pairs(same, same) : [];
    const usable = ([a, b]: [number, number]) => { const banned = this.#banned(tile, [a, b]); return me.hand.some((t) => t !== a && t !== b && !banned.includes(kindOf(t))); };
    return {
      tile, from, ron: !this.furiten(player) && Boolean(this.#win(player, tile, false)),
      pon: pon.filter(usable), chi: chi.filter(usable), kan: open && same.length === 3 && this.kans < 4,
    };
  }
  /** 赤いかどうかが違うものだけを、別の取り方として数える */
  #pairs(left: number[], right: number[]): [number, number][] {
    const found = new Map<string, [number, number]>();
    const red = (t: number) => isRed(faceOf(t, this.rules));
    for (const a of left) for (const b of right) if (a < b || (left !== right && a !== b)) found.set(`${Number(red(a)) + Number(red(b))}`, [a, b]);
    return [...found.values()];
  }
  /** 喰い替えになるので、鳴いてすぐには切れない種類 */
  #banned(tile: number, use: [number, number]): number[] {
    const kind = kindOf(tile);
    const [a, b] = use.map(kindOf).sort((x, y) => x - y) as [number, number];
    if (a === kind) return [kind];
    if (b === a + 1 && kind === a - 1 && suitOf(b + 1) === suitOf(a)) return [kind, b + 1];
    if (b === a + 1 && kind === b + 1 && a > 0 && suitOf(a - 1) === suitOf(a)) return [kind, a - 1];
    return [kind];
  }

  async #showDora() { this.shown++; await this.#tell({ type: 'dora' }); }

  /** 1 局 */
  async hand(): Promise<Result> {
    this.#deal();
    this.onTape();
    await this.#tell({ type: 'deal' });
    let player = this.dealer;
    let mode: 'draw' | 'rinshan' | 'called' = 'draw';
    let banned: number[] = [];
    for (;;) {
      this.current = player;
      const me = this.players[player]!;
      if (mode === 'draw') {
        if (this.left === 0) return this.#exhausted();
        me.drawn = this.wall[this.next++]!;
      } else if (mode === 'rinshan') {
        me.drawn = this.wall[this.spent.at(-1)!]!;
      }
      if (mode !== 'called') await this.#tell({ type: 'draw', player, tile: me.drawn! });
      if (!me.riichi) me.missed = false;

      const options = this.#turnOptions(player, mode === 'rinshan', banned);
      const turn = await this.#hear(player, options, () => this.#brains[player]!.turn(this, player, options));
      if (turn.type === 'tsumo' && options.tsumo) { await this.#tell({ type: 'say', player, word: 'ツモ' }); return this.#won([player], null, me.drawn!, { rinshan: mode === 'rinshan' }); }
      if (turn.type === 'nine' && options.nine) { await this.#tell({ type: 'say', player, word: '九種九牌' }); return this.#abort('九種九牌'); }

      if ((turn.type === 'ankan' && options.ankan.includes(turn.kind)) || (turn.type === 'kakan' && options.kakan.includes(turn.tile))) {
        const held = this.held(player);
        let meld: Meld;
        let robbed: number;
        if (turn.type === 'ankan') {
          meld = { type: 'ankan', tiles: held.filter((tile) => kindOf(tile) === turn.kind) };
          robbed = meld.tiles[0]!;
          me.hand = held.filter((tile) => kindOf(tile) !== turn.kind);
          me.melds.push(meld);
        } else {
          robbed = turn.tile;
          const pon = me.melds.find(({ type, tiles }) => type === 'pon' && kindOf(tiles[0]!) === kindOf(robbed))!;
          meld = Object.assign(pon, { type: 'kakan', tiles: [...pon.tiles, robbed] });
          me.hand = held.filter((tile) => tile !== robbed);
        }
        me.hand.sort((a, b) => a - b);
        me.drawn = null;
        await this.#tell({ type: 'say', player, word: 'カン' });
        await this.#tell({ type: 'meld', player, meld });
        const robbers = await this.#rons(player, robbed, { chankan: true }, turn.type === 'ankan');
        if (robbers.length) return robbers.length === 3 ? this.#abort('三家和') : this.#won(robbers, player, robbed, { chankan: true });
        for (const one of this.players) one.ippatsu = false;
        this.#quiet = false;
        this.kans++;
        // 暗槓のドラはすぐ、ほかの槓のドラは次に切ってからめくる
        while (this.#hidden) { this.#hidden--; await this.#showDora(); }
        if (turn.type === 'ankan') await this.#showDora(); else this.#hidden++;
        mode = 'rinshan';
        banned = [];
        continue;
      }

      if (turn.type === 'north' && options.north.length) {
        const [tile] = options.north as [number];
        me.hand = this.held(player).filter((t) => t !== tile).sort((a, b) => a - b);
        me.drawn = null;
        await this.#tell({ type: 'say', player, word: '北' });
        me.norths.push(tile);
        await this.#tell({ type: 'north', player, tile });
        // 抜いた北でもロンできる。槍槓にはならない
        const winners = await this.#rons(player, tile, {}, false, false);
        if (winners.length) return this.#won(winners, player, tile);
        for (const one of this.players) one.ippatsu = false;
        this.#quiet = false;
        mode = 'rinshan';
        banned = [];
        continue;
      }

      // 切る。知らない答えなら、切れるもののうち最後のものを切る
      const wanted = turn.type === 'discard' ? turn : { tile: -1, riichi: false };
      const tile = options.discards.includes(wanted.tile) ? wanted.tile : options.discards.at(-1)!;
      const riichi = Boolean(wanted.riichi) && options.riichi.includes(tile);
      const straight = tile === me.drawn;
      me.hand = this.held(player).filter((t) => t !== tile).sort((a, b) => a - b);
      me.drawn = null;
      me.ippatsu = false;
      if (riichi) { await this.#tell({ type: 'say', player, word: '立直' }); me.riichi = this.#quiet && !me.river.length ? 2 : 1; }
      me.river.push({ tile, riichi, called: false, straight });
      await this.#tell({ type: 'discard', player, tile });
      banned = [];

      const winners = await this.#rons(player, tile);
      if (winners.length === 3) return this.#abort('三家和');
      if (winners.length) return this.#won(winners, player, tile);
      // 立直の棒は、通ってから出す
      if (riichi) { this.scores[player]! -= 1000; this.sticks++; me.ippatsu = true; await this.#tell({ type: 'riichi', player, tile }); }
      while (this.#hidden) { this.#hidden--; await this.#showDora(); }
      const stop = this.#stopped();
      if (stop) return this.#abort(stop);

      const call = await this.#calls(player, tile);
      if (!call) { player = (player + 1) % this.seats; mode = 'draw'; continue; }
      me.river.at(-1)!.called = true;
      const taker = this.players[call.player]!;
      const use = call.type === 'kan' ? taker.hand.filter((t) => kindOf(t) === kindOf(tile)) : call.use;
      const meld: Meld = { type: call.type === 'kan' ? 'minkan' : call.type, tiles: [...use, tile].sort((a, b) => a - b), called: tile, from: player };
      taker.hand = taker.hand.filter((t) => !use.includes(t));
      taker.melds.push(meld);
      for (const one of this.players) one.ippatsu = false;
      this.#quiet = false;
      await this.#tell({ type: 'say', player: call.player, word: { kan: 'カン', pon: 'ポン', chi: 'チー' }[call.type] });
      await this.#tell({ type: 'meld', player: call.player, meld });
      player = call.player;
      if (call.type === 'kan') { this.kans++; this.#hidden++; mode = 'rinshan'; } else { mode = 'called'; banned = this.#banned(tile, call.use); }
    }
  }

  /** ロンする人を、捨てた人に近い順に返す。見送った人は、フリテンになる */
  async #rons(from: number, tile: number, more: Partial<Win> = {}, orphansOnly = false, callable = !more.chankan): Promise<number[]> {
    const can = this.#others(from).filter((player) => {
      if (this.furiten(player)) return false;
      const score = this.#win(player, tile, false, more);
      return score && (!orphansOnly || score.yaku.some(({ name }) => name === '国士無双'));
    });
    const answers = await Promise.all(can.map(async (player) => {
      const options: CallOptions = { tile, from, ron: true, pon: [], chi: [], kan: false, ...(callable ? this.#callable(player, tile, from) : {}) };
      return (await this.#hear(player, options, () => this.#brains[player]!.call(this, player, options))).type === 'ron';
    }));
    const winners = can.filter((_, i) => answers[i]);
    if (!winners.length) for (const [i, one] of this.players.entries()) if (i !== from && (orphansOnly ? can.includes(i) : this.waitsOf(i).includes(kindOf(tile)))) one.missed = true;
    for (const player of winners) await this.#tell({ type: 'say', player, word: 'ロン' });
    return winners;
  }
  // ロンできる人にも、ほかに何ができるかを見せておく。見送ったら、もう一度聞く
  #callable(player: number, tile: number, from: number) { const { pon, chi, kan } = this.#callOptions(player, tile, from); return { pon, chi, kan }; }

  async #calls(from: number, tile: number): Promise<{ player: number } & ({ type: 'kan' } | { type: 'pon' | 'chi'; use: [number, number] }) | null> {
    const others = this.#others(from).map((player) => ({ player, options: { ...this.#callOptions(player, tile, from), ron: false } })).filter(({ options: { pon, chi, kan } }) => pon.length || chi.length || kan);
    const answers = await Promise.all(others.map(async ({ player, options }) => ({ player, options, answer: await this.#hear(player, options, () => this.#brains[player]!.call(this, player, options)) })));
    for (const want of ['kan', 'pon', 'chi'] as const) for (const { player, options, answer } of answers) {
      if (answer.type !== want) continue;
      if (answer.type === 'kan') { if (options.kan) return { player, type: 'kan' }; } else if ((answer.type === 'pon' || answer.type === 'chi') && options[answer.type].some((pair) => String(pair) === String(answer.use))) return { player, type: answer.type, use: answer.use };
    }
    return null;
  }

  #stopped(): string | null {
    // 4 人がそろってすることなので、3 人のときはない
    if (this.seats === 4 && this.players.every(({ riichi }) => riichi)) return '四家立直';
    const firsts = this.players.map(({ river, melds }) => river.length === 1 && !melds.length ? kindOf(river[0]!.tile) : -1);
    if (this.seats === 4 && this.#quiet && firsts[0]! >= 27 && firsts[0]! <= 30 && firsts.every((kind) => kind === firsts[0])) return '四風連打';
    if (this.kans === 4 && !this.players.some(({ melds }) => melds.filter(isKan).length === 4)) return '四槓散了';
    return null;
  }
  #abort(title: string): Result { return { title, winners: [], from: null, tenpai: this.players.map(({ riichi }) => riichi > 0), deltas: this.#each(() => 0), flows: [], again: true, aborted: true }; }

  #exhausted(): Result {
    const deltas = this.#each(() => 0);
    const flows: Flow[] = [];
    const seats = this.#each((seat) => seat);
    const tenpai = seats.map((seat) => this.waitsOf(seat).length > 0);
    // 流し満貫: 捨てた牌が全部、端の牌か字牌で、1 枚も鳴かれていない
    const streams = seats.filter((seat) => this.players[seat]!.river.every(({ tile, called }) => !called && isEnd(kindOf(tile))));
    if (streams.length) {
      for (const seat of streams) for (const other of this.#others(seat)) {
        const pay = seat === this.dealer || other === this.dealer ? 4000 : 2000;
        deltas[seat]! += pay;
        deltas[other]! -= pay;
        flows.push({ from: other, to: seat, points: pay });
      }
    } else {
      const count = tenpai.filter(Boolean).length;
      // 4 人なら 3,000 点、3 人なら 2,000 点を、分け合う
      const pool = (this.seats - 1) * 1000;
      if (count > 0 && count < this.seats) for (const seat of seats) deltas[seat] = tenpai[seat] ? pool / count : -pool / (this.seats - count);
      // 2 人ずつなら、1 人が 1 人に 1,500 点。ほかは、1,000 点ずつ
      const [ready, late] = [seats.filter((seat) => tenpai[seat]), seats.filter((seat) => !tenpai[seat])];
      if (count === 2 && late.length === 2) late.forEach((from, i) => flows.push({ from, to: ready[i]!, points: 1500 }));
      else for (const from of late) for (const to of ready) flows.push({ from, to, points: 1000 });
    }
    return { title: streams.length ? '流し満貫' : '流局', winners: [], from: null, tenpai, deltas, flows, again: tenpai[this.dealer]!, aborted: false };
  }

  /** 三元牌の 3 つ目か、風牌の 4 つ目を鳴かせた人。自分でそろえたなら、いない */
  #liable(player: number, { yaku }: Score): number | undefined {
    const name = ['大三元', '大四喜'].find((one) => yaku.some((found) => found.name === one));
    if (!name) return undefined;
    const kinds = name === '大三元' ? [31, 32, 33] : [27, 28, 29, 30];
    const sets = this.players[player]!.melds.filter(({ tiles }) => kinds.includes(kindOf(tiles[0]!)));
    return sets.length === kinds.length ? sets.at(-1)!.from : undefined;
  }

  #won(winners: number[], from: number | null, tile: number, more: Partial<Win> = {}): Result {
    const deltas = this.#each(() => 0);
    const flows: Flow[] = [];
    const give = (from: number, to: number, points: number) => {
      deltas[from]! -= points;
      const same = flows.find((flow) => flow.from === from && flow.to === to);
      if (same) same.points += points; else flows.push({ from, to, points });
    };
    const list = winners.map((player, i): Winner => {
      const me = this.players[player]!;
      const score = this.#win(player, tile, from === null, more)!;
      const dealer = player === this.dealer;
      // 包の人がいたら、その役満の分だけ、別に払う。ツモなら 1 人で全部、ロンなら振り込んだ人と半分ずつ
      const liable = this.#liable(player, score);
      // 3 人のツモは、いない人の分だけ少ない
      const owed = liable === undefined ? 0 : (dealer ? 48000 : 32000) - (from === null ? (4 - this.seats) * (dealer ? 16000 : 8000) : 0);
      const pay = payments(score.basic - (owed ? 8000 : 0), dealer, from === null);
      // 積み棒は、近い人だけがもらう
      const honba = i ? 0 : this.honba;
      const whole = honba * 100 * (this.seats - 1);
      let points = 0;
      for (const other of this.#others(player)) {
        if (from !== null && other !== from) continue;
        // 包のツモは、積み棒も包の人が払う
        const one = from !== null ? pay.ron + whole : (other === this.dealer ? pay.dealer : pay.others) + (owed ? 0 : honba * 100);
        if (one) give(other, player, one);
        points += one;
      }
      if (owed) {
        if (from === null) give(liable!, player, owed + whole);
        else for (const other of [liable!, from]) give(other, player, owed / 2);
        points += owed + (from === null ? whole : 0);
      }
      deltas[player]! += points + (i ? 0 : this.sticks * 1000);
      return { player, tile, hand: [...me.hand], melds: me.melds, score, points, ...(owed ? { liable: liable! } : {}) };
    });
    return { title: from === null ? 'ツモ' : 'ロン', winners: list, from, tenpai: this.#each(() => false), deltas, flows, again: winners.includes(this.dealer), aborted: false };
  }
}
