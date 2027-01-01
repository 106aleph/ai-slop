// 部品を 1 つずつ動かして、CPU を動かす。足し算の命令も、ここには書いていない
/** 置いてある部品の言葉: 反対、両方、どちらか、違えば…… */
const WORK = [(a) => a ^ 1, (a, b) => a & b, (a, b) => a | b, (a, b) => a ^ b, (a, b) => a & b ^ 1, (a, b) => (a | b) ^ 1, (a, b) => a ^ b ^ 1, (a, b, s) => s ? b : a, (a, b) => a & (b ^ 1), (a, b) => a | b ^ 1];

export function machine(net) {
  const level = new Uint8Array(net.wires);
  level[1] = 1;
  const count = net.gates.length;
  const [kind, a, b, s, y] = [0, 1, 2, 3, 4].map((i) => Int32Array.from(net.gates, (gate) => gate[i]));
  // どの部品も、線 3 本の 8 通りの答えを表にしておく
  const answers = Uint8Array.from({ length: count }, (_, i) => { let all = 0; for (let n = 0; n < 8; n++) all |= WORK[kind[i]](n & 1, n >> 1 & 1, n >> 2) << n; return all; });
  const d = Int32Array.from(net.memory, ([one]) => one), q = Int32Array.from(net.memory, ([, one]) => one), held = new Uint8Array(d.length);
  const settle = () => { for (let i = 0; i < count; i++) level[y[i]] = answers[i] >> (level[a[i]] | level[b[i]] << 1 | level[s[i]] << 2) & 1; };
  const put = (name, value) => { const pins = net.pins[name]; for (let i = 0; i < pins.length; i++) level[pins[i]] = value >> i & 1; };
  const see = (name, from = 0, size = net.pins[name].length) => { const pins = net.pins[name]; let sum = 0; for (let i = 0; i < size; i++) sum |= level[pins[from + i]] << i; return sum; };
  const one = {
    level, rom: new Uint16Array(256), ram: new Uint8Array(256), buttons: 0, beats: 0,
    /** 線の様子を、落ち着くまで伝える */
    look() {
      put('buttons', one.buttons);
      put('code', one.rom[see('pc')]);
      settle();
      // 読む番地が決まってから、読んだものを入れて、もう一度伝える
      put('data_in', one.ram[see('address')]);
      settle();
    },
    /** 1 拍進める */
    beat() {
      if (see('store')) one.ram[see('address')] = see('data_out');
      for (let i = 0; i < held.length; i++) held[i] = level[d[i]];
      for (let i = 0; i < held.length; i++) level[q[i]] = held[i];
      one.beats++;
      one.look();
    },
    load({ rom, ram }) {
      one.rom.fill(0xf000); one.rom.set(rom); one.ram.fill(0); one.ram.set(ram);
      put('reset', 1); one.look(); one.beat(); put('reset', 0); one.look();
      one.beats = 0;
    },
    see, shelves: () => Array.from({ length: 8 }, (_, i) => see('shelves', i * 8, 8)),
  };
  return one;
}
