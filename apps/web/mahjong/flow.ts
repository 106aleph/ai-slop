// 誰が誰に何点払ったかを、席のあいだの矢印で見せる。
import type { Flow } from './game.ts';

const SVG = 'http://www.w3.org/2000/svg';
const make = (tag: string, set: Record<string, string | number>, ...children: (Node | string)[]) => {
  const one = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(set)) one.setAttribute(name, String(value));
  one.append(...children);
  return one;
};
type Point = [x: number, y: number];
/** 席のまん中。500 × 460 の中で、下、右、上、左の順。3 人のときは、上が空く */
const SPOTS: readonly Point[] = [[250, 418], [430, 230], [250, 42], [70, 230]];
const HALF: Point = [70, 42]; // 席の札の、半分の大きさ
/** 札のふちで、相手を向いたところ */
function edge([x, y]: Point, [tx, ty]: Point, gap: number): Point {
  const [dx, dy] = [tx - x, ty - y];
  const scale = Math.min((HALF[0] + gap) / Math.abs(dx || 1e-6), (HALF[1] + gap) / Math.abs(dy || 1e-6));
  return [x + dx * scale, y + dy * scale];
}

/** 矢印の図。点が多いほど太い。点棒が、払う人からもらう人へ流れる */
export function drawFlows(svg: SVGSVGElement, flows: readonly Flow[], names: readonly string[], still: boolean) {
  const sides = names.length === 3 ? [0, 1, 3] : [0, 1, 2, 3];
  const most = Math.max(1, ...flows.map(({ points }) => points));
  svg.setAttribute('viewBox', names.length === 3 ? '0 155 500 305' : '0 0 500 460');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', flows.map(({ from, to, points }) => `${names[from]}から${names[to]}へ ${points.toLocaleString()} 点`).join('、') || '点の動きなし');
  const [lines, labels]: [SVGElement[], SVGElement[]] = [[], []];
  for (const [i, { from, to, points }] of flows.entries()) {
    const [a, b] = [SPOTS[sides[from]!]!, SPOTS[sides[to]!]!];
    const back = flows.some((other) => other.from === to && other.to === from);
    const thick = 9 + 13 * Math.sqrt(points / most);
    const [[x0, y0], [x1, y1]] = [edge(a, b, 2), edge(b, a, 8)];
    const long = Math.hypot(x1 - x0, y1 - y0);
    const [ux, uy] = [(x1 - x0) / long, (y1 - y0) / long];
    // 払い合うときは、2 本が重ならないように、横へずらす
    const side = back ? thick * 0.5 + 9 : 0;
    const shift = ([x, y]: Point): Point => [x - uy * side, y + ux * side];
    const head = thick * 1.25;
    const at = (t: number, off = 0): Point => shift([x0 + ux * t - uy * off, y0 + uy * t + ux * off]);
    const list = (points: Point[]) => points.map((one) => one.map((n) => n.toFixed(1)).join(',')).join(' ');
    const shape = list([at(0, -thick / 2), at(long - head, -thick / 2), at(long - head, -head), at(long), at(long - head, head), at(long - head, thick / 2), at(0, thick / 2)]);
    // 虹が、もらう人のほうへ流れる。色の輪 1 つ分ずつ動かすので、つなぎ目は見えない
    const loop = 220;
    const paint = make('linearGradient', { id: `pay${i}`, gradientUnits: 'userSpaceOnUse', spreadMethod: 'repeat', x1: x0, y1: y0, x2: x0 + ux * loop, y2: y0 + uy * loop },
      ...Array.from({ length: 13 }, (_, n) => make('stop', { offset: n / 12, 'stop-color': `hsl(${(360 - n * 30) % 360} 95% 58%)` })));
    if (!still) paint.append(make('animateTransform', { attributeName: 'gradientTransform', type: 'translate', from: '0 0', to: `${ux * loop} ${uy * loop}`, dur: '2.4s', repeatCount: 'indefinite' }));
    const group = make('g', {}, paint, make('polygon', { points: shape, fill: `url(#pay${i})`, stroke: '#1b2230', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
    if (!still) {
      const [[sx, sy], [ex, ey]] = [at(4), at(long - 6)];
      for (let n = 0; n < 2; n++) {
        const stick = make('g', { opacity: 0 }, make('rect', { x: -13, y: -3.2, width: 26, height: 6.4, rx: 2, fill: '#fffdf6', stroke: '#1b2230', 'stroke-width': 1 }), make('circle', { r: 2, fill: '#d9363e' }),
          make('animateMotion', { path: `M${sx} ${sy}L${ex} ${ey}`, dur: '1.5s', begin: `${n * 0.75}s`, repeatCount: 'indefinite', rotate: 'auto' }),
          make('animate', { attributeName: 'opacity', values: '0;1;1;0', keyTimes: '0;.15;.8;1', dur: '1.5s', begin: `${n * 0.75}s`, repeatCount: 'indefinite' }));
        group.append(stick);
      }
    }
    lines.push(group);
    // 点の数は、矢印の上に重ねる。まん中で交わる 2 本があっても重ならないように、払う人に寄せる
    const [lx, ly] = at(long * (sides[from]! % 2 === sides[to]! % 2 ? 0.34 : 0.48));
    labels.push(make('text', { x: lx.toFixed(1), y: (ly + 8).toFixed(1), 'text-anchor': 'middle', class: 'sum' }, points.toLocaleString()));
  }
  svg.replaceChildren(...lines, ...labels);
}
