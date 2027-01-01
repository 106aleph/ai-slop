// 手で書いた線から、TrueType のフォントを組み立てる。AssemblyScript（WebAssembly になる TypeScript）
// 入力は f32 の列: 名前の長さ、名前、字の数、{ 文字コード、線の数、{ 点の数、{ 横、縦、太さ } … } … } …。どれも、マスの幅を 1 とする

const EM: i32 = 1000;
const ASCENT: i32 = 880;
const DESCENT: i32 = -120;

// ---- 書き出し先。数は、大きいけたから書く ----

let out: StaticArray<u8> = new StaticArray<u8>(1 << 16);
let size: i32 = 0;

function byte(x: i32): void {
  if (size == out.length) {
    const wider = new StaticArray<u8>(out.length * 2);
    memory.copy(changetype<usize>(wider), changetype<usize>(out), size);
    out = wider;
  }
  unchecked(out[size++] = <u8>x);
}
function two(x: i32): void { byte(x >> 8); byte(x); }
function four(x: i32): void { two(x >> 16); two(x); }
function patch(at: i32, x: i32): void { for (let k = 0; k < 4; k++) out[at + k] = <u8>(x >> (24 - k * 8)); }
function even(): void { while (size & 3) byte(0); }

// ---- 字の形 ----

class Glyph {
  code: i32 = 0;
  // 輪郭の点。ends は、輪郭ごとの最後の点の番号
  xs: i32[] = [];
  ys: i32[] = [];
  on: bool[] = [];
  ends: i32[] = [];
  // ほかの字を組み合わせて作る字。{ 番号、倍率、横、縦 } を並べる
  parts: f64[] = [];
  left: i32 = 0; top: i32 = 0; right: i32 = 0; bottom: i32 = 0;
  at: i32 = 0;

  point(x: f64, y: f64, on: bool): void {
    this.xs.push(<i32>Math.round(x));
    this.ys.push(<i32>Math.round(y));
    this.on.push(on);
  }

  // 円の一部。角度 from から to まで。曲線の曲がり具合は、線の外に置いた点で決める
  arc(x: f64, y: f64, r: f64, from: f64, to: f64): void {
    const count = <i32>Math.ceil(Math.abs(to - from) / (Math.PI / 4) - 0.001);
    const step = (to - from) / count;
    for (let k = 0; k < count; k++) {
      const a = from + step * k;
      this.point(x + Math.cos(a) * r, y + Math.sin(a) * r, true);
      const far = r / Math.cos(step / 2);
      this.point(x + Math.cos(a + step / 2) * far, y + Math.sin(a + step / 2) * far, false);
    }
    this.point(x + Math.cos(to) * r, y + Math.sin(to) * r, true);
  }

  // 太さのちがう 2 つの丸を、ひもで巻いた形。線は、これをつなげて作る。重なったところも、塗りつぶされる
  capsule(x0: f64, y0: f64, r0: f64, x1: f64, y1: f64, r1: f64): void {
    const far = Math.hypot(x1 - x0, y1 - y0);
    if (far <= Math.abs(r0 - r1) + 0.5) {
      const big = r0 > r1;
      // 右回りが、塗るほうの向き
      this.arc(big ? x0 : x1, big ? y0 : y1, big ? r0 : r1, 2 * Math.PI, 0);
      this.xs.pop(); this.ys.pop(); this.on.pop();
    } else {
      const way = Math.atan2(y1 - y0, x1 - x0);
      const open = Math.acos((r0 - r1) / far);
      this.arc(x1, y1, r1, way + open, way - open);
      this.arc(x0, y0, r0, way - open, way + open - 2 * Math.PI);
    }
    this.ends.push(this.xs.length - 1);
  }

  measure(): void {
    if (!this.xs.length) return;
    this.left = this.right = this.xs[0];
    this.top = this.bottom = this.ys[0];
    for (let k = 1; k < this.xs.length; k++) {
      this.left = min(this.left, this.xs[k]); this.right = max(this.right, this.xs[k]);
      this.bottom = min(this.bottom, this.ys[k]); this.top = max(this.top, this.ys[k]);
    }
  }

  write(): void {
    if (!this.ends.length && !this.parts.length) return;
    two(this.parts.length ? -1 : this.ends.length);
    two(this.left); two(this.bottom); two(this.right); two(this.top);
    if (this.parts.length) {
      for (let k = 0; k < this.parts.length; k += 4) {
        // 横と縦は 2 バイト、倍率つき、続きがあるか
        two(0x0001 | 0x0002 | 0x0008 | (k + 4 < this.parts.length ? 0x0020 : 0));
        two(<i32>this.parts[k]);
        two(<i32>this.parts[k + 2]); two(<i32>this.parts[k + 3]);
        two(<i32>Math.round(this.parts[k + 1] * 16384));
      }
    } else {
      for (let k = 0; k < this.ends.length; k++) two(this.ends[k]);
      two(0);
      const first = size;
      // 前の点からの差で書く。0 から 255 の差は 1 バイトで済む
      for (let k = 0; k < this.xs.length; k++) {
        const dx = this.xs[k] - (k ? this.xs[k - 1] : 0), dy = this.ys[k] - (k ? this.ys[k - 1] : 0);
        byte((this.on[k] ? 1 : 0) | flag(dx, 0x02, 0x10) | flag(dy, 0x04, 0x20) | (k ? 0 : 0x40));
      }
      // 重なりがあることを、最初の点で知らせる
      assert(size - first == this.xs.length);
      for (let k = 0; k < this.xs.length; k++) delta(this.xs[k] - (k ? this.xs[k - 1] : 0));
      for (let k = 0; k < this.ys.length; k++) delta(this.ys[k] - (k ? this.ys[k - 1] : 0));
    }
    even();
  }
}

function flag(d: i32, short: i32, same: i32): i32 { return d == 0 ? same : abs(d) < 256 ? short | (d > 0 ? same : 0) : 0; }
function delta(d: i32): void { if (d == 0) return; if (abs(d) < 256) byte(abs(d)); else two(d); }

let glyphs: Glyph[] = [];

function find(code: i32): i32 {
  for (let k = 1; k < glyphs.length; k++) if (glyphs[k].code == code) return k;
  return 0;
}

// もとの字を、縮めたりずらしたりして、別の字にする。倍率は、縦横とも同じ
function derive(code: i32, base: i32, scale: f64, dx: i32, dy: i32, mark: i32 = 0): void {
  if (!base || find(code)) return;
  const g = new Glyph();
  const b = glyphs[base];
  g.code = code;
  g.parts = [<f64>base, scale, <f64>dx, <f64>dy];
  g.left = <i32>Math.floor(b.left * scale) + dx; g.right = <i32>Math.ceil(b.right * scale) + dx;
  g.bottom = <i32>Math.floor(b.bottom * scale) + dy; g.top = <i32>Math.ceil(b.top * scale) + dy;
  if (mark) {
    const m = glyphs[mark];
    g.parts = g.parts.concat([<f64>mark, 1, 0, 0]);
    g.left = min(g.left, m.left); g.right = max(g.right, m.right); g.bottom = min(g.bottom, m.bottom); g.top = max(g.top, m.top);
  }
  glyphs.push(g);
}

// ---- 表 ----

const tags: i32[] = [];
const starts: i32[] = [];
const sizes: i32[] = [];
function open(tag: string): void {
  even();
  tags.push((tag.charCodeAt(0) << 24) | (tag.charCodeAt(1) << 16) | (tag.charCodeAt(2) << 8) | tag.charCodeAt(3));
  starts.push(size);
}
function close(): void { sizes.push(size - starts[starts.length - 1]); even(); }

function checksum(from: i32, length: i32): i32 {
  let sum = 0;
  for (let k = from; k < from + length; k += 4) sum += (<i32>out[k] << 24) | (<i32>out[k + 1] << 16) | (<i32>out[k + 2] << 8) | <i32>out[k + 3];
  return sum;
}

function text(words: string): void { for (let k = 0; k < words.length; k++) two(words.charCodeAt(k)); }

// 入力の 1 つを、フォントの目盛りにする
function unit(at: usize): f64 { return <f64>load<f32>(at) * EM; }

export let length: i32 = 0;

export function room(floats: i32): usize { return heap.alloc(<usize>floats * 4); }

/** フォントを組み立てて、置いた場所を返す。長さは length。seconds は、1904 年からの秒 */
export function build(from: usize, seconds: f64): usize {
  size = 0; tags.length = 0; starts.length = 0; sizes.length = 0;
  let at = from;
  const letters = <i32>load<f32>(at); at += 4;
  let name = '';
  for (let k = 0; k < letters; k++) { name += String.fromCharCode(<i32>load<f32>(at)); at += 4; }
  // 0 番は、ない字の代わりの四角
  const missing = new Glyph();
  const corners: f64[] = [120, 0, 120, 760, 880, 760, 880, 0, 190, 70, 810, 70, 810, 690, 190, 690];
  for (let k = 0; k < corners.length; k += 2) missing.point(corners[k], corners[k + 1], true);
  missing.ends = [3, 7];
  missing.measure();
  const space = new Glyph();
  space.code = 32;
  glyphs = [missing, space];

  const count = <i32>load<f32>(at); at += 4;
  for (let n = 0; n < count; n++) {
    const g = new Glyph();
    g.code = <i32>load<f32>(at);
    const strokes = <i32>load<f32>(at + 4); at += 8;
    for (let s = 0; s < strokes; s++) {
      const points = <i32>load<f32>(at); at += 4;
      for (let p = 0; p < points; p++) {
        const a = at + p * 12, b = points > 1 ? a + 12 : a;
        if (p + 1 == points && points > 1) break;
        if (g.xs.length > 30000) break;
        g.capsule(unit(a), ASCENT - unit(a + 4), max(4, unit(a + 8) / 2), unit(b), ASCENT - unit(b + 4), max(4, unit(b + 8) / 2));
      }
      at += points * 12;
    }
    g.measure();
    glyphs.push(g);
  }

  // 点々と丸は、かいてなければ作る
  let dots = find(0x309b), ring = find(0x309c);
  if (!dots) {
    const g = new Glyph();
    g.code = 0x309b;
    g.capsule(770, 850, 24, 820, 740, 24); g.capsule(880, 870, 24, 930, 760, 24);
    g.measure();
    dots = glyphs.push(g) - 1;
  }
  if (!ring) {
    const g = new Glyph();
    g.code = 0x309c;
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, b = (k + 1) * Math.PI / 4;
      g.capsule(870 + 55 * Math.cos(a), 800 + 55 * Math.sin(a), 18, 870 + 55 * Math.cos(b), 800 + 55 * Math.sin(b), 18);
    }
    g.measure();
    ring = glyphs.push(g) - 1;
  }
  for (let kana = 0; kana < 2; kana++) {
    const shift = kana * 0x60; // カタカナは、ひらがなから 0x60 先にある
    // かきくけこ さしすせそ たち: 1 つおき。つてと は、小さい「っ」のぶんずれる
    for (let c = 0x304b; c <= 0x3061; c += 2) derive(c + shift + 1, find(c + shift), 0.92, 0, -10, dots);
    for (let c = 0x3064; c <= 0x3068; c += 2) derive(c + shift + 1, find(c + shift), 0.92, 0, -10, dots);
    for (let c = 0x306f; c <= 0x307b; c += 3) { derive(c + shift + 1, find(c + shift), 0.92, 0, -10, dots); derive(c + shift + 2, find(c + shift), 0.92, 0, -10, ring); }
    derive(0x3094 + shift, find(0x3046 + shift), 0.92, 0, -10, dots);
    const small: i32[] = [0x3042, 0x3044, 0x3046, 0x3048, 0x304a, 0x3064, 0x3084, 0x3086, 0x3088];
    for (let k = 0; k < small.length; k++) derive(small[k] + shift - 1, find(small[k] + shift), 0.7, 110, -20);
  }
  // 全角の空白
  const wide = new Glyph();
  wide.code = 0x3000;
  glyphs.push(wide);
  // 文字コードの順に並べた番号。0 番は除く
  const order: i32[] = [];
  for (let k = 1; k < glyphs.length; k++) order.push(k);
  order.sort((a, b) => glyphs[a].code - glyphs[b].code);

  const tables = 10;
  four(0x00010000); two(tables);
  two(128); two(3); two(tables * 16 - 128);
  const directory = size;
  for (let k = 0; k < tables * 4; k++) four(0);

  let left = 0, bottom = 0, right = 0, top = 0, points = 0, contours = 0;
  for (let k = 0; k < glyphs.length; k++) {
    const g = glyphs[k];
    left = min(left, g.left); right = max(right, g.right); bottom = min(bottom, g.bottom); top = max(top, g.top);
    points = max(points, g.xs.length); contours = max(contours, g.ends.length);
  }

  open('OS/2');
  two(4); two(EM); two(400); two(5); two(0);
  two(650); two(600); two(0); two(75); two(650); two(600); two(0); two(350); two(50); two(300); two(0);
  for (let k = 0; k < 10; k++) byte(0);
  four(0); four((1 << 17) | (1 << 18)); four(0); four(0); // ひらがなとカタカナ
  four(0x736c6f70); // slop
  two(0x40); two(min(0xffff, glyphs[order[0]].code)); two(min(0xffff, glyphs[order[order.length - 1]].code));
  two(ASCENT); two(DESCENT); two(0); two(max(ASCENT, top)); two(max(-DESCENT, -bottom));
  four(1 | (1 << 17)); four(0); // 西洋と日本
  two(500); two(700); two(0); two(32); two(1);
  close();

  open('cmap');
  two(0); two(1); two(3); two(10); four(12);
  two(12); two(0); four(16 + order.length * 12); four(0); four(order.length);
  for (let k = 0; k < order.length; k++) { const code = glyphs[order[k]].code; four(code); four(code); four(order[k]); }
  close();

  open('glyf');
  const base = size;
  for (let k = 0; k < glyphs.length; k++) { glyphs[k].at = size - base; glyphs[k].write(); }
  const end = size - base;
  close();

  open('head');
  const head = size;
  four(0x00010000); four(0x00010000); four(0); four(0x5f0f3cf5); two(0x0003); two(EM);
  for (let k = 0; k < 2; k++) { four(<i32><u32>(seconds / 4294967296)); four(<i32><u32>(seconds % 4294967296)); }
  two(left); two(bottom); two(right); two(top); two(0); two(8); two(2); two(1); two(0);
  close();

  open('hhea');
  four(0x00010000); two(ASCENT); two(DESCENT); two(0); two(EM);
  let low = 0, trail = 0;
  for (let k = 0; k < glyphs.length; k++) { low = min(low, glyphs[k].left); trail = min(trail, advance(glyphs[k]) - glyphs[k].right); }
  two(low); two(trail); two(right); two(1); two(0); two(0);
  for (let k = 0; k < 5; k++) two(0);
  two(glyphs.length);
  close();

  open('hmtx');
  for (let k = 0; k < glyphs.length; k++) { two(advance(glyphs[k])); two(glyphs[k].left); }
  close();

  open('loca');
  for (let k = 0; k < glyphs.length; k++) four(glyphs[k].at);
  four(end);
  close();

  open('maxp');
  four(0x00010000); two(glyphs.length); two(points); two(contours);
  two(points * 2 + 200); two(contours * 2 + 20); two(2);
  for (let k = 0; k < 6; k++) two(0);
  two(2); two(1);
  close();

  open('name');
  // 1 名字、2 種類、3 ほかと区別する名前、4 全部の名前、5 版、6 英数字だけの名前
  const ids: i32[] = [1, 2, 3, 4, 5, 6];
  const names: string[] = [name, 'Regular', name + ' ' + (<i32>(seconds % 1e9)).toString(), name, 'Version 1.0', 'slopji-' + (<i32>(seconds % 1e9)).toString()];
  two(0); two(ids.length); two(6 + ids.length * 12);
  let offset = 0;
  for (let k = 0; k < ids.length; k++) { two(3); two(1); two(0x0409); two(ids[k]); two(names[k].length * 2); two(offset); offset += names[k].length * 2; }
  for (let k = 0; k < ids.length; k++) text(names[k]);
  close();

  open('post');
  four(0x00030000); four(0); two(-100); two(50); four(0); four(0); four(0); four(0); four(0);
  close();

  for (let k = 0; k < tables; k++) {
    const to = directory + k * 16;
    patch(to, tags[k]); patch(to + 4, checksum(starts[k], sizes[k])); patch(to + 8, starts[k]); patch(to + 12, sizes[k]);
  }
  patch(head + 8, <i32>0xb1b0afba - checksum(0, size));
  length = size;
  heap.free(from);
  return changetype<usize>(out);
}

// 英数字は、かいた幅に合わせる。ほかは全角
function advance(g: Glyph): i32 {
  if (g.code == 32) return 350;
  return g.code > 32 && g.code < 127 ? max(200, g.right + 60) : EM;
}
