// 選んだ範囲を、グラフの絵（SVG の文字）にする。画面には触らないので、Node.js でも試せる。
import type { Box, Chart, Sheet } from './sheet.ts';

export type Series = { name: string; values: (number | null)[] };
export type Data = { labels: string[]; series: Series[]; left: number };

/** 色の数だけ。これより多い列は、色を使い回さずに省く */
export const MOST = 8;
const LONGEST = { bar: 60, side: 30, line: 2000 };

/** 文字の列は名前に、いちばん上の文字の行は見出しにする */
export function readChart(sheet: Sheet, box: Box, kind: Chart['kind'] = 'line'): Data {
  const { columns, rows } = sheet.size();
  const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  let [across, down] = [range(box.left, Math.min(box.right, columns - 1)), range(box.top, Math.min(box.bottom, rows - 1))];
  const isNumber = (c: number, r: number): boolean => typeof sheet.value(c, r) === 'number';
  const number = (c: number, r: number): number | null => (isNumber(c, r) ? (sheet.value(c, r) as number) : null);
  const named = across.length > 1 && down.some((r) => typeof sheet.value(across[0]!, r) === 'string' && sheet.text(across[0]!, r) !== '' && across.slice(1).some((c) => isNumber(c, r)));
  const side = named ? across[0]! : null;
  if (named) across = across.slice(1);
  const titled = down.length > 1 && across.some((c) => sheet.text(c, down[0]!) !== '') && !across.some((c) => isNumber(c, down[0]!));
  const head = titled ? down[0]! : null;
  if (titled) down = down.slice(1);
  // 数が 1 つもない行と列は、絵にしない
  down = down.filter((r) => across.some((c) => isNumber(c, r)));
  across = across.filter((c) => down.some((r) => isNumber(c, r)));
  const nameOf = (c: number): string => (head === null ? '' : sheet.text(c, head));
  const labelOf = (r: number): string => (side === null ? String(r + 1) : sheet.text(side, r));
  let data: Data = { labels: down.map(labelOf), series: across.map((c) => ({ name: nameOf(c), values: down.map((r) => number(c, r)) })), left: 0 };
  // 横に 1 行だけ並んだ数は、左から右へ読む
  if (down.length === 1 && across.length > 1) data = { labels: across.map((c, i) => nameOf(c) || String(i + 1)), series: [{ name: side === null ? '' : labelOf(down[0]!), values: across.map((c) => number(c, down[0]!)) }], left: 0 };
  const long = LONGEST[kind];
  const left = Math.max(0, data.series.length - MOST) + Math.max(0, data.labels.length - long);
  return { labels: data.labels.slice(0, long), series: data.series.slice(0, MOST).map((one) => ({ ...one, values: one.values.slice(0, long) })), left };
}

/** きりのいい目盛り */
export function ticks(low: number, high: number, most = 5): number[] {
  const rough = (high - low) / most;
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * unit).find((n) => n >= rough * 0.999)!;
  const start = Math.ceil(low / step - 1e-9);
  return Array.from({ length: Math.floor(high / step + 1e-9) - start + 1 }, (_, i) => Number(((start + i) * step).toPrecision(12)));
}

/** 目盛りの端。盛るときは 0 から始めず、いちばん小さい数のすぐ下から始めるので、少しの差が大差に見える */
export function span(data: Data, brag: boolean): [number, number] {
  const all = data.series.flatMap((one) => one.values).filter((v) => v !== null);
  const [least, most] = all.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]);
  if (!all.length) return [0, 1];
  if (brag && most > least) return [least - (most - least) * 0.06, most + (most - least) * 0.02];
  const [low, high] = [Math.min(0, least), Math.max(0, most)];
  if (low === high) return [0, 1];
  const line = ticks(low, high);
  const step = line[1]! - line[0]!;
  return [Math.floor(low / step + 1e-9) * step, Math.ceil(high / step - 1e-9) * step];
}

const safe = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const wide = (c: string): number => (c.charCodeAt(0) < 0x2000 ? 0.56 : 1);
/** 入りきらない名前は、… で切る */
function fit(text: string, width: number, size = 11): string {
  let used = 0;
  const all = [...text];
  for (const [i, c] of all.entries()) {
    used += wide(c) * size;
    if (used > width && i < all.length) return `${all.slice(0, Math.max(0, i - 1)).join('')}…`;
  }
  return text;
}
const length = (text: string): number => [...text].reduce((sum, c) => sum + wide(c) * 11, 0);
export const pretty = (n: number): string => Number(n.toPrecision(10)).toLocaleString('ja-JP', { maximumFractionDigits: 10 });
const short = (n: number): string => (Math.abs(n) >= 1e8 ? `${pretty(Number((n / 1e8).toPrecision(4)))}億` : Math.abs(n) >= 1e5 ? `${pretty(Number((n / 1e4).toPrecision(4)))}万` : pretty(Number(n.toPrecision(6))));

/** data-i の付いた透明な帯が、指やマウスを受ける。何番目の名前かを、そこから読む */
export function drawChart(data: Data, kind: Chart['kind'], brag: boolean, width: number, height: number): string {
  const { labels, series } = data;
  if (!labels.length) return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><text x="${width / 2}" y="${height / 2}" text-anchor="middle">数がありません</text></svg>`;
  const [low, high] = span(data, brag);
  const marks = ticks(low, high, kind === 'side' ? 4 : 5);
  const side = kind === 'side';
  const gutter = side ? Math.min(width * 0.36, Math.max(...labels.map(length)) + 10) : Math.max(...marks.map((n) => length(short(n)))) + 10;
  const [x0, y0, x1, y1] = [gutter, 8, width - 14, height - 22];
  const scale = (v: number): number => (side ? x0 + ((v - low) / (high - low)) * (x1 - x0) : y1 - ((v - low) / (high - low)) * (y1 - y0));
  const band = (side ? y1 - y0 : x1 - x0) / labels.length;
  const start = side ? y0 : x0;
  const n = (v: number): string => v.toFixed(1);
  const out: string[] = [];
  for (const mark of marks) {
    const p = scale(mark);
    out.push(side ? `<path class="g" d="M${n(p)} ${y0}V${y1}"/><text x="${n(p)}" y="${y1 + 15}" text-anchor="middle">${short(mark)}</text>` : `<path class="g" d="M${n(x0)} ${n(p)}H${x1}"/><text x="${n(x0 - 6)}" y="${n(p + 4)}" text-anchor="end">${short(mark)}</text>`);
  }
  const base = Math.min(high, Math.max(low, 0));
  if (kind === 'line') {
    const at = (i: number): number => start + band * (i + 0.5);
    series.forEach((one, s) => {
      // 数のないところは、つながずに切る
      let pen = 'M';
      const path = one.values.map((v, i) => {
        if (v === null) return (pen = 'M'), '';
        const step = `${pen}${n(at(i))} ${n(scale(v))}`;
        pen = 'L';
        return step;
      }).join('');
      out.push(`<path class="l s${s + 1}" d="${path}"/>`);
      one.values.forEach((v, i) => {
        const alone = one.values[i - 1] == null && one.values[i + 1] == null;
        if (v !== null && (alone || labels.length <= 16)) out.push(`<circle class="s${s + 1}" cx="${n(at(i))}" cy="${n(scale(v))}" r="4"/>`);
      });
    });
  } else {
    const thick = Math.min(28, Math.max(1, (band * 0.76) / series.length));
    const gap = thick > 6 ? 2 : thick > 3 ? 1 : 0;
    series.forEach((one, s) => one.values.forEach((v, i) => {
      if (v === null) return;
      const a = start + band * (i + 0.5) + (s - series.length / 2) * thick + gap / 2;
      const [p, q] = [scale(base), scale(v)];
      const r = Math.min(4, Math.abs(q - p), (thick - gap) / 2);
      const d = Math.sign(q - p);
      const t = thick - gap;
      // 根もとは四角く、先だけ丸い
      out.push(side
        ? `<path class="s${s + 1}" d="M${n(p)} ${n(a)}H${n(q - d * r)}Q${n(q)} ${n(a)} ${n(q)} ${n(a + r)}V${n(a + t - r)}Q${n(q)} ${n(a + t)} ${n(q - d * r)} ${n(a + t)}H${n(p)}Z"/>`
        : `<path class="s${s + 1}" d="M${n(a)} ${n(p)}V${n(q - d * r)}Q${n(a)} ${n(q)} ${n(a + r)} ${n(q)}H${n(a + t - r)}Q${n(a + t)} ${n(q)} ${n(a + t)} ${n(q - d * r)}V${n(p)}Z"/>`);
    }));
  }
  out.push(side ? `<path class="z" d="M${n(scale(base))} ${y0}V${y1}"/>` : `<path class="z" d="M${n(x0)} ${n(scale(base))}H${x1}"/>`);
  // 名前が重なるなら、とばして書く
  const room = side ? 15 : Math.min(72, Math.max(...labels.map(length)) + 8);
  const every = Math.max(1, Math.ceil(room / band));
  labels.forEach((label, i) => {
    const p = start + band * (i + 0.5);
    if (i % every === 0) out.push(side ? `<text x="${n(x0 - 6)}" y="${n(p + 4)}" text-anchor="end">${safe(fit(label, gutter - 10))}</text>` : `<text x="${n(p)}" y="${y1 + 15}" text-anchor="middle">${safe(fit(label, band * every - 4))}</text>`);
    out.push(side ? `<rect class="hit" data-i="${i}" x="0" y="${n(start + band * i)}" width="${width}" height="${n(band)}"/>` : `<rect class="hit" data-i="${i}" x="${n(start + band * i)}" y="0" width="${n(band)}" height="${height}"/>`);
  });
  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${out.join('')}</svg>`;
}
