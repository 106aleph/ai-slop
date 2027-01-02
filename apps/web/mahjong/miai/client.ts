// 強い麻雀 AI「Miai」を呼ぶところ。Miai Mahjong by nanomena（https://riichi.miai.moe/）
import type { Bot } from './engine.ts';
import type { Mjai } from './mjai.ts';
import type { Guess } from './study.ts';
import type { Ask, Reply } from './worker.ts';
import type { Seats } from '../tiles.ts';

/** 重みは大きいので、main ではなく models ブランチに置いてある。中身は配布元（Mikiri v2613）のまま、変えていない */
const WEIGHTS: Record<Seats, { url: string; hash: string }> = {
  3: { url: 'https://raw.githubusercontent.com/106aleph/ai-slop/models/riichi-3p-2613.safetensors', hash: '9498ad58195c9462e030deff8ad5e37585a6f86a04d7cbb14a5610918aeef4fa' },
  4: { url: 'https://raw.githubusercontent.com/106aleph/ai-slop/models/riichi-4p-2613.safetensors', hash: '18fcb4e40aab77cb4d652614c27719f87ad446c97b5a6a218fa3cb1c30ef6a69' },
};
type Job = Ask extends infer T ? T extends { id: number } ? Omit<T, 'id'> : never : never;

class Helper {
  #worker = new Worker('miai/worker.js');
  #jobs = new Map<number, { ok(done: Mjai | Guess[] | null): void; no(error: Error): void; part?: ((part: number) => void) | undefined }>();
  #id = 0;
  constructor() {
    const fail = (why: string) => { for (const { no } of this.#jobs.values()) no(new Error(why)); this.#jobs.clear(); };
    this.#worker.onerror = ({ message }) => fail(message || '裏方が動きませんでした');
    this.#worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      const job = this.#jobs.get(data.id);
      if (!job) return;
      if ('part' in data) { job.part?.(data.part); return; }
      this.#jobs.delete(data.id);
      if ('error' in data) job.no(new Error(data.error)); else job.ok(data.done);
    };
  }
  ask(job: Job, part?: (part: number) => void): Promise<Mjai | Guess[] | null> {
    const id = ++this.#id;
    return new Promise((ok, no) => { this.#jobs.set(id, { ok, no, part }); this.#worker.postMessage({ ...job, id }); });
  }
  stop() { this.#worker.terminate(); }
}

/** 何人で手分けするか。1 人あたり 150 MB ほど使うので、小さい機械では 1 人 */
function helpers(): number {
  const { hardwareConcurrency = 2, deviceMemory = 8 } = navigator as Navigator & { deviceMemory?: number };
  if (matchMedia('(pointer: coarse)').matches || deviceMemory < 8) return 1;
  return Math.max(1, Math.min(4, Math.floor(hardwareConcurrency / 2)));
}

export class Miai {
  #team: Helper[];
  private constructor(team: Helper[]) { this.#team = team; }
  static async load(seats: Seats, part: (part: number) => void): Promise<Miai> {
    const team = [new Helper()];
    try {
      // 1 人目が読み込んで棚に置き、残りは棚から取る
      await team[0]!.ask({ kind: 'load', ...WEIGHTS[seats] }, part);
      while (team.length < helpers()) team.push(new Helper());
      // 2 人目からは、だめでも困らない
      const ready = await Promise.allSettled(team.slice(1).map((one) => one.ask({ kind: 'load', ...WEIGHTS[seats] })));
      return new Miai(team.filter((one, i) => { const fine = !i || ready[i - 1]!.status === 'fulfilled'; if (!fine) one.stop(); return fine; }));
    } catch (error) { for (const one of team) one.stop(); throw error; }
  }
  async start(eastOnly: boolean, bots: Bot[]) { await Promise.all(this.#team.map((one) => one.ask({ kind: 'start', eastOnly, bots }))); }
  feed = (seat: number, events: Mjai[]) => this.#team[seat % this.#team.length]!.ask({ kind: 'feed', seat, events }) as Promise<Mjai | null>;
  /** 牌譜の検討を始める。打ち方は、みんなバランス。手は、あるだけ書いてもらう */
  async study(eastOnly: boolean, seats: Seats) { await Promise.all(this.#team.map((one) => one.ask({ kind: 'start', eastOnly, bots: Array.from({ length: seats }, (): Bot => 'B'), top: 40 }))); }
  weigh = (seat: number, event: Mjai) => this.#team[seat % this.#team.length]!.ask({ kind: 'weigh', seat, event }) as Promise<Guess[] | null>;
}
