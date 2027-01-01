#!/usr/bin/env node
// CI の図（docs/ci.svg）を docs/ci.dot から、コードの依存関係の図（docs/deps.svg）を docs/deps.dot から作り直す。
// 使い方: npm install --no-save elkjs && node scripts/ci-figure.mjs [deps] && rm -r node_modules（Graphviz の dot コマンドもいる）
//
// Graphviz の配線は、近くを通る線を束ねて重ねてしまう。そこで Graphviz には .dot を読ませるだけにして、
// 配置と配線は ELK に任せる。線 1 本ごとに出入り口と通り道が別なので、線どうしは交差しても重ならない。

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
const path = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const NAME = process.argv[2] === 'deps' ? 'deps' : 'ci';
const TITLE = { ci: 'CI の処理フロー（全部）', deps: 'コードの依存関係（全部）' }[NAME];
const graph = JSON.parse(execFileSync('dot', ['-Tdot_json', path(`docs/${NAME}.dot`)], { encoding: 'utf8', maxBuffer: 1024 ** 3 }));

// 色は .dot に 1 つだけ書く。枠の地の色は、その色を紙に薄く混ぜて作る。奥の枠ほど濃い
const PAPER = '#fffdf6';
const INK = '#1b2230';
const GRAY = '#5b6675';
const mix = (color, part) => `#${[1, 3, 5].map((i) => Math.round(parseInt(color.slice(i, i + 2), 16) * part + parseInt(PAPER.slice(i, i + 2), 16) * (1 - part)).toString(16).padStart(2, '0')).join('')}`;
const ground = (cluster) => mix(cluster.color, 0.1 + 0.08 * depth(cluster));
// いちばん外の枠の見出しは、全体を見ているときの目印になるので、色で塗って大きく書く
const SIGN = { ci: 64, deps: 40 }[NAME];
const LINE = { ci: 2.2, deps: 2.4 }[NAME];
const heading = (cluster) => (depth(cluster) ? Math.max(17, 30 - 6 * (depth(cluster) - 1)) : SIGN);
const headingHeight = (cluster) => heading(cluster) + (depth(cluster) ? 16 : 34);

const SEED = Number(process.env.SEED ?? 1);
const PER_ROW = 5; // Relay の走者を 1 段に並べる人数
const lines = (text) => (text ? text.split('\\n') : []);
// 全角は 1 文字分、半角はその 6 割ほどの幅とみなす（どのフォントでもはみ出さないよう、少し広め）
const measure = (text, size) => [...text].reduce((sum, char) => sum + (char.charCodeAt(0) < 0x2000 ? 0.62 : 1.02), 0) * size;
const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const objects = graph.objects.map((object) => ({ ...object, edgesOut: [] }));
const clusters = objects.filter((object) => object.name.startsWith('cluster_'));
const parentOf = new Map(); // 部品 → いちばん内側の枠
const depth = (cluster) => (parentOf.has(cluster._gvid) ? 1 + depth(objects[parentOf.get(cluster._gvid)]) : 0);
for (const cluster of clusters) for (const child of cluster.subgraphs ?? []) if (objects[child].name.startsWith('cluster_')) parentOf.set(child, cluster._gvid);
for (const cluster of [...clusters].sort((a, b) => depth(a) - depth(b))) for (const node of cluster.nodes ?? []) parentOf.set(node, cluster._gvid);

// 人間が確認したかどうかは、check を付けた線で書く。確認した数は、線を数えて箱に書く
const checks = (graph.edges ?? []).filter((edge) => edge.check);
for (const { check, tail, head } of checks) {
  if (!['まだ', '済み'].includes(check)) throw new Error(`check は「まだ」か「済み」: ${check}`);
  if (checks.filter((other) => other.tail === tail && other.head === head).length > 1) throw new Error(`${objects[tail].name} の確認が 2 回書いてあります`);
}
for (const id of new Set(checks.map(({ head }) => head))) {
  const mine = checks.filter(({ head }) => head === id);
  const done = mine.filter(({ check }) => check === '済み').length;
  objects[id].desc = `${mine.length} か所のうち ${done} か所`;
  objects[id].style = done ? 'rounded' : 'dashed';
}

const boxes = new Map();
for (const object of objects.filter((item) => !item.name.startsWith('cluster_') && item.label !== undefined && item.nodes === undefined)) {
  const size = Number(object.fontsize ?? 13);
  const name = lines(object.label === '\\N' ? object.name : object.label);
  const desc = lines(object.desc);
  const wide = Math.max(...name.map((row) => measure(row, size)), ...desc.map((row) => measure(row, 11)));
  const diamond = object.shape === 'diamond';
  boxes.set(object._gvid, {
    object, name, desc, size, diamond,
    width: Math.ceil(wide + (diamond ? 90 : 24)),
    height: Math.ceil(name.length * (size + 3) + desc.length * 14 + (diamond ? 34 : 14)),
  });
}

const cluster = (name) => clusters.find((item) => item.name === `cluster_${name}`);
const legend = cluster('legend');
const runners = cluster('runners');
const inside = (id, group) => group !== undefined && parentOf.get(id) === group._gvid;

// 走者は折り返しながら並べる。隣としか線がつながらないので、中の配線は自分で引く
const track = [...boxes.keys()].filter((id) => inside(id, runners));
const cell = {
  width: Math.max(0, ...track.map((id) => boxes.get(id).width)) + 34,
  height: Math.max(0, ...track.map((id) => boxes.get(id).height)) + 30,
};
const seat = (index) => {
  const row = Math.floor(index / PER_ROW);
  const column = row % 2 ? PER_ROW - 1 - (index % PER_ROW) : index % PER_ROW;
  return { row, column };
};
const runnersSize = { width: cell.width * PER_ROW + 20, height: cell.height * Math.ceil(track.length / PER_ROW) + 54 };

const edges = graph.edges.filter((edge) => {
  if (edge.style === 'invis') return false;
  return ![edge.tail, edge.head].some((id) => inside(id, legend)) && !(inside(edge.tail, runners) && inside(edge.head, runners));
});
const holder = (id) => (inside(id, runners) ? runners._gvid : id);

const ports = new Map();
const port = (id, side, key) => {
  if (!ports.has(id)) ports.set(id, []);
  ports.get(id).push({ id: key, width: 0, height: 0, layoutOptions: { 'elk.port.side': side } });
  return key;
};
const elkEdges = edges.map((edge) => {
  const back = edge.constraint === 'false';
  const loop = edge.tail === edge.head;
  return {
    id: `e${edge._gvid}`,
    sources: [port(holder(edge.tail), loop ? 'EAST' : 'SOUTH', `e${edge._gvid}s`)],
    targets: [port(holder(edge.head), loop ? 'EAST' : 'NORTH', `e${edge._gvid}t`)],
    labels: edge.label ? [{ text: edge.label, width: measure(edge.label, 12) + 8, height: 18 }] : [],
    layoutOptions: { 'elk.layered.priority.direction': back ? '0' : '20', 'elk.layered.priority.straightness': back ? '0' : '5' },
  };
});

const nodeOptions = {
  'elk.portConstraints': 'FIXED_SIDE',
  'elk.nodeSize.constraints': 'PORTS MINIMUM_SIZE',
  'elk.spacing.portPort': '12',
};
const build = (parent) => [
  ...clusters
    .filter((item) => item !== legend && parentOf.get(item._gvid) === parent)
    .map((item) => {
      if (item === runners) {
        return {
          id: `n${item._gvid}`, ...runnersSize, ports: ports.get(item._gvid),
          layoutOptions: { ...nodeOptions, 'elk.nodeSize.minimum': `(${runnersSize.width},${runnersSize.height})` },
        };
      }
      return { id: `n${item._gvid}`, children: build(item._gvid), layoutOptions: {
        'elk.padding': `[top=${headingHeight(item) + (item.when ? 32 : 10)},left=18,bottom=18,right=18]`,
        // 見出しより細い枠にしない。上から下へ並べるとき、ELK は枠の最小の幅と高さを入れ替えて読むので、高さの側に書く
        'elk.nodeSize.constraints': 'MINIMUM_SIZE',
        'elk.nodeSize.minimum': `(0,${Math.ceil(Math.max(measure(item.label, heading(item)), item.when ? measure(`きっかけ: ${item.when}`, 15) : 0)) + 48})`,
      } };
    }),
  ...[...boxes]
    .filter(([id]) => parentOf.get(id) === parent)
    .map(([id, box]) => ({
      id: `n${id}`, width: box.width, height: box.height, ports: ports.get(id) ?? [],
      layoutOptions: { ...nodeOptions, 'elk.nodeSize.minimum': `(${box.width},${box.height})` },
    })),
];

const layoutOf = (children, lines) => new ELK().layout({
  id: 'root',
  layoutOptions: {
    'elk.algorithm': 'layered',
    'elk.direction': 'DOWN',
    'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
    'elk.edgeRouting': 'ORTHOGONAL',
    'elk.json.shapeCoords': 'ROOT',
    'elk.json.edgeCoords': 'ROOT',
    'elk.layered.spacing.edgeEdgeBetweenLayers': '12',
    'elk.layered.spacing.edgeNodeBetweenLayers': '16',
    'elk.layered.spacing.nodeNodeBetweenLayers': '30',
    'elk.spacing.edgeEdge': '12',
    'elk.spacing.edgeNode': '16',
    'elk.spacing.nodeNode': '22',
    'elk.spacing.edgeLabel': '4',
    'elk.layered.thoroughness': '40',
    'elk.randomSeed': String(SEED),
    'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
    'elk.padding': '[top=30,left=30,bottom=30,right=30]',
  },
  children,
  edges: lines,
});

/** つながっていないところは、別々に配置して、大きいものから段に詰める。全部を 1 段に並べると、横に長くなりすぎる */
async function arrange() {
  const tops = build(undefined);
  const home = new Map(); // 出入り口 → いちばん外の箱
  const mark = (node, top) => { for (const { id } of node.ports ?? []) home.set(id, top); (node.children ?? []).forEach((child) => mark(child, top)); };
  for (const top of tops) mark(top, top.id);
  const group = new Map(tops.map(({ id }) => [id, id]));
  const head = (id) => (group.get(id) === id ? id : head(group.get(id)));
  for (const { sources, targets } of elkEdges) group.set(head(home.get(sources[0])), head(home.get(targets[0])));
  const parts = await Promise.all([...Map.groupBy(tops, ({ id }) => head(id))].map(([name, children]) =>
    layoutOf(children, elkEdges.filter(({ sources }) => head(home.get(sources[0])) === name))));
  if (parts.length === 1) return parts[0];
  parts.sort((a, b) => b.width * b.height - a.width * a.height);
  const widest = parts[0].width;
  const rest = parts.slice(1).sort((a, b) => b.height - a.height);
  let [x, y, tall] = [0, parts[0].height, 0];
  const shift = (part, dx, dy) => {
    const move = (point) => { point.x += dx; point.y += dy; };
    const walk = (node) => { move(node); (node.children ?? []).forEach(walk); };
    part.children.forEach(walk);
    for (const { sections, labels } of part.edges) {
      (labels ?? []).forEach(move);
      for (const { startPoint, bendPoints, endPoint } of sections) [startPoint, ...(bendPoints ?? []), endPoint].forEach(move);
    }
  };
  for (const part of rest) {
    if (x + part.width > widest) { [x, y, tall] = [0, y + tall, 0]; }
    shift(part, x, y);
    x += part.width;
    tall = Math.max(tall, part.height);
  }
  return { width: widest, height: y + tall, children: parts.flatMap(({ children }) => children), edges: parts.flatMap(({ edges: lines }) => lines) };
}
const layout = await arrange();

const place = new Map();
const walk = (node) => {
  place.set(node.id, node);
  (node.children ?? []).forEach(walk);
};
walk(layout);

const frames = [];
const wires = [];
const shapes = [];
const texts = [];
const text = (x, y, body, { size, color = INK, bold = false, anchor = 'middle' }) =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="${anchor}"${bold ? ' font-weight="700"' : ''}>${escape(body)}</text>`;

function drawBox(id, x, y, width, height) {
  const { object, name, desc, size, diamond } = boxes.get(id);
  // solid は、流れの目印になる箱。全体を見ているときも見つかるように、色で塗る
  const color = object.color ?? GRAY;
  const solid = object.solid === 'true';
  const paint = `fill="${solid ? color : '#ffffff'}" stroke="${color}" stroke-width="${object.penwidth ?? 1.8}"${object.style === 'dashed' ? ' stroke-dasharray="6 4"' : ''}`;
  const mark = `data-n="${id}"`;
  shapes.push(diamond
    ? `<path ${mark} d="M${x} ${y + height / 2}L${x + width / 2} ${y}L${x + width} ${y + height / 2}L${x + width / 2} ${y + height}Z" ${paint}/>`
    : `<rect ${mark} x="${x}" y="${y}" width="${width}" height="${height}" rx="9" ${paint}/>`);
  let line = y + (height - name.length * (size + 3) - desc.length * 14) / 2;
  for (const row of name) texts.push(text(x + width / 2, (line += size + 3) - 3, row, { size, bold: true, color: solid ? '#ffffff' : INK }));
  for (const row of desc) texts.push(text(x + width / 2, (line += 14) - 2, row, { size: 11, color: solid ? '#ffffff' : '#3d4657' }));
}

// 線の角を少しだけ丸める
function route(points) {
  let d = `M${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const r = Math.min(5, Math.hypot(b.x - a.x, b.y - a.y) / 2, Math.hypot(c.x - b.x, c.y - b.y) / 2);
    const toward = (p) => {
      const far = Math.hypot(p.x - b.x, p.y - b.y) || 1;
      return `${+(b.x + ((p.x - b.x) / far) * r).toFixed(1)} ${+(b.y + ((p.y - b.y) / far) * r).toFixed(1)}`;
    };
    d += `L${toward(a)}Q${b.x} ${b.y} ${toward(c)}`;
  }
  return `${d}L${points.at(-1).x} ${points.at(-1).y}`;
}
const heads = new Set();
const CHAIN = '18 4 2 4'; // 一点鎖線
function drawWire(points, edge) {
  const ends = `data-a="${edge.tail}" data-b="${edge.head}"`;
  // 使い回しの線は、どこから出ても同じ色にする。灰色だと、検査の結果に見える
  const color = edge.borrow ? INK : edge.color ?? GRAY;
  // 破線は短く、一点鎖線は長くして、線の途中だけを見ても区別できるようにする
  const dash = edge.style === 'dashed' ? ' stroke-dasharray="7 4"' : '';
  const ring = `url(#o${color.slice(1)})`;
  // check を付けた線は、先を矢印ではなく ✕ か ✓ にする
  const head = edge.dir === 'none' ? '' : ` marker-end="url(#${{ まだ: 'yet', 済み: 'done' }[edge.check] ?? `h${color.slice(1)}`})"`;
  heads.add(color);
  if (edge.borrow) {
    wires.push(`<path class="wire" ${ends} d="${route(points)}" stroke="${color}" stroke-width="${LINE}" stroke-dasharray="${CHAIN}" marker-start="${ring}" marker-end="${ring}"/>`);
    return;
  }
  // 太さの組。全体を見ているときに消えないよう、ci.html が組ごとに太らせる
  const weight = edge.penwidth ? (edge.penwidth < 1 ? ' fine' : ' thick') : '';
  wires.push(`<path class="wire${weight}" ${ends} d="${route(points)}" stroke="${color}" stroke-width="${edge.penwidth ? edge.penwidth * 2 : LINE}"${dash}${head}/>`);
}

for (const item of clusters.filter((one) => one !== legend).sort((a, b) => depth(a) - depth(b))) {
  const { x, y, width, height } = place.get(`n${item._gvid}`);
  const size = heading(item);
  const top = depth(item) === 0;
  frames.push(`<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="12" fill="${ground(item)}" stroke="${item.color}" stroke-width="${top ? 4 : 1.5}"/>`);
  // 見出しの上を線が通ることがあるので、地を塗って読めるようにする
  const plate = Math.ceil(measure(item.label, size));
  if (top && plate + 40 > width) throw new Error(`見出しが枠からはみ出します: ${item.label}`);
  texts.push(top
    ? `<rect x="${x}" y="${y}" width="${plate + 40}" height="${size + 22}" rx="12" fill="${item.color}"/>`
    : `<rect x="${x + 9}" y="${y + 7}" width="${plate + 10}" height="${size + 8}" rx="4" fill="${ground(item)}"/>`);
  texts.push(text(x + (top ? 20 : 14), y + size + (top ? 5 : 8), item.label, { size, color: top ? '#ffffff' : item.color, bold: true, anchor: 'start' }));
  // when は、そのワークフローを動かすきっかけ。線が長くても、行き先だけ見て分かるように書く
  if (item.when) {
    const line = y + headingHeight(item);
    texts.push(`<rect x="${x + 9}" y="${line}" width="${Math.ceil(measure(`きっかけ: ${item.when}`, 15)) + 10}" height="22" rx="4" fill="${ground(item)}"/>`);
    texts.push(text(x + 14, line + 16, `きっかけ: ${item.when}`, { size: 15, anchor: 'start' }));
  }
}
for (const [id, box] of boxes) {
  const spot = place.get(`n${id}`);
  if (spot) drawBox(id, spot.x, spot.y, spot.width, spot.height);
  else if (inside(id, runners)) {
    const { row, column } = seat(track.indexOf(id));
    const base = place.get(`n${runners._gvid}`);
    const left = base.x + (base.width - cell.width * PER_ROW) / 2;
    box.x = left + column * cell.width + (cell.width - box.width) / 2;
    box.y = base.y + 50 + row * cell.height;
    drawBox(id, box.x, box.y, box.width, box.height);
  }
}
const relay = graph.edges.find((edge) => inside(edge.tail, runners) && edge.style !== 'invis');
for (let i = 1; i < track.length; i++) {
  const [a, b] = [boxes.get(track[i - 1]), boxes.get(track[i])];
  const middle = (box) => box.y + box.height / 2;
  if (seat(i).row !== seat(i - 1).row) {
    const x = a.x + a.width / 2;
    drawWire([{ x, y: a.y + a.height }, { x, y: b.y }], relay);
  } else if (b.x > a.x) drawWire([{ x: a.x + a.width, y: middle(a) }, { x: b.x, y: middle(b) }], relay);
  else drawWire([{ x: a.x, y: middle(a) }, { x: b.x + b.width, y: middle(b) }], relay);
}

const routes = [];
for (const edge of edges) {
  const found = layout.edges.find((item) => item.id === `e${edge._gvid}`);
  const [section] = found.sections;
  const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
  routes.push({ name: `${objects[edge.tail].name} -> ${objects[edge.head].name}`, ends: [holder(edge.tail), holder(edge.head)], points });
  drawWire(points, edge);
  for (const label of found.labels ?? []) {
    texts.push(`<rect x="${label.x}" y="${label.y}" width="${label.width}" height="${label.height}" rx="4" fill="${PAPER}"/>`);
    texts.push(text(label.x + label.width / 2, label.y + 13, label.text, { size: 12, bold: true, color: edge.color ?? GRAY }));
  }
}

// 重なりの検査。見た目で判断せず、全部の線の組み合わせを計算で確かめる
const segments = routes.flatMap(({ name, ends, points }) => points.slice(1).map((to, i) => ({ name, ends, from: points[i], to })));
const problems = [];
let crossings = 0;
const span = (a, b) => [Math.min(a, b), Math.max(a, b)];
for (const [i, a] of segments.entries()) {
  const flat = Math.abs(a.from.y - a.to.y) < 0.5;
  for (const b of segments.slice(i + 1)) {
    if (a.name === b.name) continue;
    if (flat !== Math.abs(b.from.y - b.to.y) < 0.5) {
      const [h, v] = flat ? [a, b] : [b, a];
      const [x1, x2] = span(h.from.x, h.to.x);
      const [y1, y2] = span(v.from.y, v.to.y);
      if (v.from.x > x1 && v.from.x < x2 && h.from.y > y1 && h.from.y < y2) crossings++;
      continue;
    }
    const [along, across] = flat ? ['x', 'y'] : ['y', 'x'];
    if (Math.abs(a.from[across] - b.from[across]) >= 4) continue;
    const [a1, a2] = span(a.from[along], a.to[along]);
    const [b1, b2] = span(b.from[along], b.to[along]);
    if (Math.min(a2, b2) - Math.max(a1, b1) > 0.5) problems.push(`線が重なっています: ${a.name} と ${b.name}`);
  }
  const [x1, x2] = span(a.from.x, a.to.x);
  const [y1, y2] = span(a.from.y, a.to.y);
  for (const [id, spot] of [...boxes.keys(), ...(runners ? [runners._gvid] : [])].map((key) => [key, place.get(`n${key}`)])) {
    if (!spot || a.ends.includes(id)) continue;
    if (x2 > spot.x + 1 && x1 < spot.x + spot.width - 1 && y2 > spot.y + 1 && y1 < spot.y + spot.height - 1) {
      problems.push(`線が箱を突き抜けています: ${a.name} が ${objects[id].name} を`);
    }
  }
}
if (problems.length > 0) {
  console.error([...new Set(problems)].join('\n'));
  // 配置は乱数のたねで変わる。重なったら、たねを変えてやり直す。重なった図は書き出さない
  if (SEED >= 20) process.exit(1);
  execFileSync(process.execPath, [fileURLToPath(import.meta.url), NAME], { stdio: 'inherit', env: { ...process.env, SEED: SEED + 1 } });
  process.exit();
}

// 凡例は左上
const rows = Map.groupBy([...boxes.values()].map(({ object }) => object).filter((object) => inside(object._gvid, legend)), (object) => object.row);
const CHECK = `<circle cx="7" cy="7" r="7" fill="${INK}"/><path d="M3.6 7.2L6.1 9.7L10.4 4.6" fill="none" stroke="#ffffff" stroke-width="2"/>`;
const samples = {
  frame: (x, y, color) => `<rect x="${x}" y="${y - 11}" width="48" height="22" rx="5" fill="${mix(color, 0.18)}" stroke="${color}" stroke-width="2"/><path d="M${x} ${y - 6}a5 5 0 0 1 5 -5h22v9h-27Z" fill="${color}"/>`,
  color: (x, y, color) => `<path d="M${x} ${y}h48" stroke="${color}" stroke-width="7"/>`,
  thick: (x, y) => `<path d="M${x} ${y}h48" stroke="${INK}" stroke-width="3"/>`,
  thin: (x, y) => `<path d="M${x} ${y}h48" stroke="${INK}" stroke-width="1.6"/>`,
  dashed: (x, y) => `<path d="M${x} ${y}h48" stroke="${INK}" stroke-width="1.6" stroke-dasharray="7 4"/>`,
  borrow: (x, y) => `<path d="M${x + 4} ${y}h42" stroke="${INK}" stroke-width="1.6" stroke-dasharray="${CHAIN}"/>${[4, 46].map((dx) => `<circle cx="${x + dx}" cy="${y}" r="4" fill="#ffffff" stroke="${INK}" stroke-width="1.6"/>`).join('')}`,
  yet: (x, y) => `<path d="M${x} ${y}h48" stroke="${INK}" stroke-width="1.6" marker-end="url(#yet)"/>`,
  done: (x, y) => `<path d="M${x} ${y}h48" stroke="${INK}" stroke-width="1.6"/><g transform="translate(${x + 38} ${y - 7})">${CHECK}</g>`,
  box: (x, y) => `<rect x="${x + 1}" y="${y - 9}" width="32" height="18" rx="5" fill="#ffffff" stroke="${INK}" stroke-width="1.6"/>`,
  dashedbox: (x, y) => `<rect x="${x + 1}" y="${y - 9}" width="32" height="18" rx="5" fill="#ffffff" stroke="${INK}" stroke-width="1.6" stroke-dasharray="6 4"/>`,
  diamond: (x, y) => `<path d="M${x} ${y}l17 -10l17 10l-17 10Z" fill="#ffffff" stroke="${INK}" stroke-width="1.6"/>`,
};
const legendItems = [];
let legendWidth = 0;
let y = 28;
for (const [row, items] of rows) {
  legendItems.push(text(18, y + 5, row, { size: 15, bold: true, anchor: 'start' }));
  let x = 112;
  for (const object of items) {
    legendItems.push(samples[object.sample](x, y, object.color));
    legendItems.push(text(x + 58, y + 5, object.label, { size: 15, anchor: 'start' }));
    x += 86 + measure(object.label, 15);
  }
  legendWidth = Math.max(legendWidth, x);
  y += 34;
}
const legendHeight = y - 6;
legendItems.unshift(`<rect width="${legendWidth}" height="${legendHeight}" rx="10" fill="#ffffff" stroke="${INK}"/>`);

// 図が大きいので、凡例は図の幅に合わせて大きく描く
const LEGEND_SCALE = Math.min(4, (layout.width - 60) / legendWidth);
const TOP = Math.ceil(legendHeight * LEGEND_SCALE + 30);
const width = Math.ceil(Math.max(layout.width, legendWidth * LEGEND_SCALE + 60));
const height = Math.ceil(layout.height + TOP);
writeFileSync(path(`docs/${NAME}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-overlaps="${new Set(problems).size}" data-source="${createHash('sha256').update(readFileSync(path(`docs/${NAME}.dot`))).digest('hex')}" role="img" aria-labelledby="title">
<title id="title">${TITLE}</title>
<defs>
${[...heads].map((color) => `<marker id="h${color.slice(1)}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="13" markerHeight="13" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L10 5L0 10Z" fill="${color}"/></marker><marker id="o${color.slice(1)}" viewBox="0 0 12 12" refX="11.3" refY="6" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><circle cx="6" cy="6" r="4.4" fill="#ffffff" stroke="${color}" stroke-width="1.8"/></marker>`).join('\n')}
<marker id="yet" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto"><path d="M1 1L9 9M9 1L1 9" stroke="${INK}" stroke-width="2"/></marker>
<marker id="done" viewBox="0 0 14 14" refX="7" refY="14" markerWidth="14" markerHeight="14" markerUnits="userSpaceOnUse">${CHECK}</marker>
</defs>
<style>
text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", sans-serif; }
.wire { fill: none; }
.pick .wire:not(.on) { opacity: .06; }
.pick .wire.on { stroke-width: 5; }
.pick [data-n]:not(.on) { opacity: .35; }
.pick [data-n].at { stroke: ${INK}; stroke-width: 6; }
</style>
<rect width="${width}" height="${height}" fill="${PAPER}"/>
<g transform="translate(30 24) scale(${LEGEND_SCALE})">
${legendItems.join('\n')}
</g>
<g transform="translate(0 ${TOP})">
${[...frames, ...wires, ...shapes, ...texts].join('\n')}
</g>
</svg>
`);
console.log(`${width}×${height}、線 ${wires.length} 本、交差 ${crossings} か所、重なり ${new Set(problems).size} 件`);
