// 公開の中継（MQTT）につなぐ、いちばん小さいクライアント。送るのと、受け取るのと、切れたらつなぎ直すだけ。
const encoder = new TextEncoder();
const decoder = new TextDecoder();
/** これより長いものは、受け取らない */
const MOST = 200_000;

const word = (text: string): number[] => { const body = encoder.encode(text); return [body.length >> 8, body.length & 255, ...body]; };
function packet(head: number, body: Uint8Array): Uint8Array<ArrayBuffer> {
  const size: number[] = [];
  let left = body.length;
  do { const low = left % 128; left = Math.floor(left / 128); size.push(left ? low | 128 : low); } while (left);
  const out = new Uint8Array(1 + size.length + body.length);
  out.set([head, ...size]);
  out.set(body, 1 + size.length);
  return out;
}
export const hello = (id: string) => packet(0x10, Uint8Array.from([...word('MQTT'), 4, 2, 0, 30, ...word(id)]));
export const listen = (topics: readonly string[]) => packet(0x82, Uint8Array.from([0, 1, ...topics.flatMap((topic) => [...word(topic), 0])]));
export function post(topic: string, data: Uint8Array) {
  const name = word(topic);
  const body = new Uint8Array(name.length + data.length);
  body.set(name);
  body.set(data, name.length);
  return packet(0x30, body);
}

export interface Packet { kind: number; body: Uint8Array }
/** 届いたものを、1 つずつに切り分ける。切れ目は、WebSocket の 1 回分とそろっていないことがある */
export class Cutter {
  #rest = new Uint8Array(0);
  add(data: Uint8Array): Packet[] {
    const all = new Uint8Array(this.#rest.length + data.length);
    all.set(this.#rest);
    all.set(data, this.#rest.length);
    const found: Packet[] = [];
    let at = 0;
    for (;;) {
      let [size, step, i] = [0, 1, at + 1];
      while (i < all.length && i < at + 5 && all[i]! & 128) { size += (all[i]! & 127) * step; step *= 128; i++; }
      if (i >= all.length) break;
      size += all[i]! * step;
      if (size > MOST) throw new Error('長すぎる');
      if (i + 1 + size > all.length) break;
      found.push({ kind: all[at]! >> 4, body: all.slice(i + 1, i + 1 + size) });
      at = i + 1 + size;
    }
    this.#rest = all.slice(at);
    return found;
  }
}
export function read(body: Uint8Array): { topic: string; data: Uint8Array } {
  const end = 2 + (body[0]! << 8 | body[1]!);
  return { topic: decoder.decode(body.slice(2, end)), data: body.slice(end) };
}

/** 中継とのあいだの口。テストでは、作り物に差し替える */
export interface Net { send(topic: string, data: Uint8Array): void; close(): void; readonly up: boolean }
export type Connect = (topics: readonly string[], hear: (topic: string, data: Uint8Array) => void) => Net;

/** 登録のいらない、試用向けの中継。どちらも保証はないので、両方に同じものを流して、片方が止まっても続ける */
export const RELAYS = ['wss://broker.emqx.io:8084/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];

class Wire {
  up = false;
  #url: string;
  #socket: WebSocket | null = null;
  #over = false;
  #tries = 0;
  #heard = 0;
  #beat: ReturnType<typeof setInterval>;
  #topics: readonly string[];
  #hear: (topic: string, data: Uint8Array) => void;
  constructor(url: string, topics: readonly string[], hear: (topic: string, data: Uint8Array) => void) {
    this.#url = url;
    this.#topics = topics;
    this.#hear = hear;
    this.#open();
    this.#beat = setInterval(() => {
      if (this.up && Date.now() - this.#heard > 50_000) this.#socket?.close();
      else if (this.up) this.#write(Uint8Array.of(0xc0, 0));
    }, 20_000);
  }
  #write(data: Uint8Array<ArrayBuffer>) { if (this.#socket?.readyState === 1) this.#socket.send(data); }
  #open() {
    if (this.#over) return;
    const cutter = new Cutter();
    const socket = this.#socket = new WebSocket(this.#url, 'mqtt');
    socket.binaryType = 'arraybuffer';
    // つながったまま返事のない中継は、あきらめて、つなぎ直す
    const late = setTimeout(() => socket.close(), 12_000);
    socket.onopen = () => this.#write(hello(`slop${Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => n.toString(16).padStart(2, '0')).join('')}`));
    socket.onmessage = ({ data }) => {
      this.#heard = Date.now();
      try {
        for (const { kind, body } of cutter.add(new Uint8Array(data as ArrayBuffer))) {
          if (kind === 2) { if (body[1]) throw new Error('断られた'); this.#write(listen(this.#topics)); } else if (kind === 9) { clearTimeout(late); this.up = true; this.#tries = 0; } else if (kind === 3) { const { topic, data: inside } = read(body); this.#hear(topic, inside); }
        }
      } catch { socket.close(); }
    };
    socket.onclose = () => {
      clearTimeout(late);
      this.up = false;
      if (!this.#over) setTimeout(() => this.#open(), Math.min(15_000, 800 * 2 ** this.#tries++) * (0.7 + Math.random() * 0.6));
    };
  }
  send(topic: string, data: Uint8Array) { if (this.up) this.#write(post(topic, data)); }
  close() { this.#over = true; clearInterval(this.#beat); this.up = false; this.#socket?.close(); }
}

export const relay: Connect = (topics, hear) => {
  const wires = RELAYS.map((url) => new Wire(url, topics, hear));
  return {
    send: (topic, data) => { for (const wire of wires) wire.send(topic, data); },
    close: () => { for (const wire of wires) wire.close(); },
    get up() { return wires.some(({ up }) => up); },
  };
};
