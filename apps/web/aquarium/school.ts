// 魚の泳ぎ方。近くの仲間と向きをそろえ、ぶつからず、離れすぎない。
export const KINDS = [
  { name: '金魚', word: '機能', match: /^feat/, color: 0xff5a36, band: 0.42, flock: 0.35, speed: 46, size: 30 },
  { name: 'フグ', word: '修正', match: /^(fix|hotfix|revert)/, color: 0xffcf3f, band: 0.62, flock: 0.1, speed: 30, size: 30 },
  { name: 'イワシ', word: '文書', match: /^docs/, color: 0xbfe2f2, band: 0.25, flock: 1, speed: 84, size: 24 },
  { name: 'クマノミ', word: 'テスト', match: /^test/, color: 0xff8f1f, band: 0.72, flock: 0.5, speed: 52, size: 22 },
  { name: 'ナマズ', word: '雑用', match: /^(chore|ci|build|deps|refactor|style|perf)/, color: 0x8f7bd6, band: 0.9, flock: 0.05, speed: 24, size: 34 },
  { name: '名前のない魚', word: 'そのほか', match: /./, color: 0x7fd1b9, band: 0.5, flock: 0.25, speed: 40, size: 24 },
] as const;
export const kindOf = (title: string) => { const found = KINDS.findIndex(({ match }) => match.test(title.toLowerCase())); return found < 0 ? KINDS.length - 1 : found; };

export interface Fish { kind: number; x: number; y: number; vx: number; vy: number; size: number; scared: number; turn: number }
export interface Food { x: number; y: number }
export interface Tank { width: number; height: number; floor: number }

const NEAR = 80;
const SIGHT = 280;

/** 古いコミットほど、育って大きい */
export function stock(titles: string[], { width, height, floor }: Tank, random: () => number = Math.random): Fish[] {
  const scale = Math.min(1.15, Math.max(0.42, Math.sqrt((width * height) / (Math.max(120, titles.length) * 2600))));
  return titles.map((title, i) => {
    const kind = kindOf(title);
    const { size, band, speed } = KINDS[kind]!;
    const age = titles.length > 1 ? 1 - i / (titles.length - 1) : 1;
    const way = random() < 0.5 ? -1 : 1;
    return { kind, size: size * scale * (0.6 + age * 0.75), x: random() * width, y: Math.min(height - floor, Math.max(20, height * (band + (random() - 0.5) * 0.4))), vx: way * speed, vy: 0, scared: 0, turn: random() * 100 };
  });
}

/** ガラスをたたくと、近くの魚が逃げる */
export function knock(fish: Fish[], x: number, y: number, reach = 190): number {
  let ran = 0;
  for (const one of fish) {
    const [dx, dy] = [one.x - x, one.y - y];
    const far = Math.hypot(dx, dy) || 1;
    if (far > reach) continue;
    one.scared = 1;
    one.vx += (dx / far) * 260;
    one.vy += (dy / far) * 200;
    ran++;
  }
  return ran;
}

/** dt 秒だけ進める。食べられたエサは food から消え、食べた数を返す */
export function swim(fish: Fish[], food: Food[], tank: Tank, dt: number, random: () => number = Math.random): number {
  const { width, height } = tank;
  const bottom = height - tank.floor;
  const grid = new Map<number, Fish[]>();
  const key = (x: number, y: number) => Math.floor(x / NEAR) * 4096 + Math.floor(y / NEAR);
  for (const one of fish) { const k = key(one.x, one.y); const cell = grid.get(k); if (cell) cell.push(one); else grid.set(k, [one]); }

  let eaten = 0;
  for (const one of fish) {
    const kind = KINDS[one.kind]!;
    let [ax, ay, sx, sy, mx, my, friends] = [0, 0, 0, 0, 0, 0, 0];
    let seen = 0;
    look: for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) for (const other of grid.get(key(one.x + gx * NEAR, one.y + gy * NEAR)) ?? []) {
      if (other === one) continue;
      if (++seen > 24) break look;
      const [dx, dy] = [one.x - other.x, one.y - other.y];
      const far = Math.hypot(dx, dy) || 0.1;
      const room = (one.size + other.size) * 0.8;
      if (far < room) { ax += (dx / far) * (1 - far / room) * 330; ay += (dy / far) * (1 - far / room) * 330; }
      if (other.kind === one.kind && far < NEAR) { friends++; sx += other.vx; sy += other.vy; mx += other.x; my += other.y; }
    }
    if (friends) {
      ax += ((sx / friends - one.vx) * 3 + (mx / friends - one.x) * 0.4) * kind.flock;
      ay += ((sy / friends - one.vy) * 3 + (my / friends - one.y) * 0.4) * kind.flock;
    }

    let best = -1;
    let close = SIGHT;
    for (const [i, { x, y }] of food.entries()) { const far = Math.hypot(x - one.x, y - one.y); if (far < close) { close = far; best = i; } }
    if (best >= 0) {
      const { x, y } = food[best]!;
      if (close < one.size * 0.6) { food.splice(best, 1); eaten++; } else { ax += ((x - one.x) / close) * 190; ay += ((y - one.y) / close) * 190; }
    } else ay += (height * kind.band - one.y) * 0.2;

    // 気まぐれに向きを変える。壁が近ければ、引き返す
    one.turn += dt * (0.5 + random() * 0.5);
    ax += Math.cos(one.turn * 1.3) * 14;
    ay += Math.sin(one.turn * 1.9) * 16;
    const edge = Math.min(90, width * 0.15);
    if (one.x < edge) ax += (edge - one.x) * 4;
    if (one.x > width - edge) ax -= (one.x - width + edge) * 4;
    if (one.y < 40) ay += (40 - one.y) * 5;
    if (one.y > bottom - 10) ay -= (one.y - bottom + 10) * 5;

    one.vx += ax * dt;
    one.vy += ay * dt;
    one.scared = Math.max(0, one.scared - dt * 0.6);
    // 魚は止まらない。びっくりしている間と、食べに行くときは速い
    const speed = Math.hypot(one.vx, one.vy) || 0.1;
    const top = kind.speed * (1.25 + one.scared * 4 + (best >= 0 ? 1.3 : 0));
    const want = speed > top ? Math.max(top, speed * (1 - 3 * dt)) : Math.max(speed, kind.speed * 0.55);
    one.vx *= want / speed;
    one.vy *= (want / speed) * (one.scared ? 1 : 0.985);
    one.x = Math.min(width, Math.max(0, one.x + one.vx * dt));
    one.y = Math.min(bottom, Math.max(0, one.y + one.vy * dt));
  }
  return eaten;
}

/** x, y にいる魚。重なっていたら、近いほう */
export function at(fish: Fish[], x: number, y: number): number {
  let best = -1;
  let close = Infinity;
  for (const [i, one] of fish.entries()) { const far = Math.hypot(one.x - x, one.y - y) / Math.max(14, one.size * 0.7); if (far < 1 && far < close) { best = i; close = far; } }
  return best;
}
