// かいた線を、font.wasm にわたして、フォントにする。画面、端末、テストで同じものを使う
// 線は [横, 縦, 太さ] の列。マスの左上が 0、右下が 1

export async function load(bytes) {
  const { exports: ji } = (await WebAssembly.instantiate(bytes, { env: { abort() { throw new Error('フォントを組み立てられませんでした'); } } })).instance;
  return (name, drawings, date = new Date()) => {
    const title = [...name].filter((c) => c >= ' ').join('').slice(0, 30) || 'slopji';
    const entries = Object.entries(drawings).filter(([, strokes]) => strokes.length);
    const flat = [title.length, ...Array.from(title, (_, i) => title.charCodeAt(i)), entries.length];
    for (const [char, strokes] of entries) {
      flat.push(char.codePointAt(0), strokes.length);
      for (const points of strokes) { flat.push(points.length); for (const point of points) flat.push(...point); }
    }
    const from = ji.room(flat.length);
    new Float32Array(ji.memory.buffer, from, flat.length).set(flat);
    const at = ji.build(from, Math.floor(date / 1000) + 2082844800);
    return new Uint8Array(ji.memory.buffer, at, ji.length.value).slice();
  };
}

const mid = (a, b) => a.map((x, i) => (x + b[i]) / 2);
/** 手ぶれをならして、点を減らす。減らしても 0.004 マスより離れないところまで */
export function tidy(points) {
  let list = points;
  for (let k = 0; k < 2; k++) list = list.map((point, i) => (i && i < list.length - 1 ? mid(point, mid(list[i - 1], list[i + 1])) : point));
  const keep = new Set([0, list.length - 1]); const stack = [[0, list.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let far = 0.004; let at = -1;
    const [ax, ay, aw] = list[a]; const [bx, by, bw] = list[b]; const long = Math.hypot(bx - ax, by - ay);
    for (let i = a + 1; i < b; i++) {
      const [x, y, w] = list[i];
      const t = long ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long ** 2)) : 0;
      const off = Math.max(Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t), Math.abs(w - aw - (bw - aw) * t) / 2);
      if (off > far) { far = off; at = i; }
    }
    if (at > 0) { keep.add(at); stack.push([a, at], [at, b]); }
  }
  return list.filter((_, i) => keep.has(i)).map((point) => point.map((x) => Math.round(x * 1000) / 1000));
}

/** 少ない点を通る、なめらかな線。見本の字に使う */
export function curve(points, wide = 0.075) {
  const out = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b, c, d] = [points[i - 1] ?? points[i], points[i], points[i + 1], points[i + 2] ?? points[i + 1]];
    for (let k = 0; k < 12; k++) {
      const t = k / 12;
      const at = [0, 1].map((n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t ** 2 + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t ** 3));
      // 入りは太く、はらいは細く
      const part = (i + t) / (points.length - 1);
      out.push([...at, wide * (1.1 - 0.55 * part ** 3)]);
    }
  }
  out.push([...points.at(-1), wide * 0.55]);
  return tidy(out);
}
