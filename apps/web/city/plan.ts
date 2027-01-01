// ファイルの一覧から、街の区画と建物を決める。
import { hierarchy, treemap, treemapSquarify, type HierarchyRectangularNode } from 'd3-hierarchy';
import type { RepoFile } from '../shared/github.ts';

export const SIZE = 100;

export const KINDS = [
  { name: '文章', color: '#f4f1ea', match: /\.(md|txt)$|^LICENSE$/ },
  { name: 'JavaScript と TypeScript', color: '#f2c230', match: /\.(m?js|tsx?|svelte)$|package(-lock)?\.json$/ },
  { name: 'Rust', color: '#d9572b', match: /\.rs$|Cargo\.(toml|lock)$/ },
  { name: '設定', color: '#4f86c6', match: /\.(ya?ml|json|toml|tf|hcl|lock)$|Dockerfile$|compose|^\.|\/\.[^/]+$/ },
  { name: '画面と図', color: '#c9428a', match: /\.(html|svg|dot|css)$/ },
  { name: 'ほかの言語', color: '#3b9c74', match: /./ },
] as const;

export interface Building extends RepoFile { x: number; z: number; width: number; depth: number; height: number; kind: number }
export interface Block { name: string; x: number; z: number; width: number; depth: number; level: number }
export interface City { buildings: Building[]; blocks: Block[] }

export const kindOf = (path: string) => {
  // 走者の答え集など、フォルダの中でも最後の名前だけで決める
  const name = path.split('/').at(-1)!;
  return KINDS.findIndex(({ match }) => match.test(name));
};

/** 大きさの差が 1 万倍以上あるので、高さは対数にする。空のファイルも、床くらいは建つ。 */
export const heightOf = (size: number) => 0.4 + Math.max(0, Math.log10(Math.max(1, size)) - 1) ** 2 * 1.05;

interface Node { name: string; file?: RepoFile; children?: Node[] }

export function plan(files: RepoFile[]): City {
  const root: Node = { name: '', children: [] };
  for (const file of files) {
    let node = root;
    const parts = file.path.split('/');
    for (const part of parts.slice(0, -1)) {
      let next = node.children!.find(({ name, children }) => name === part && children);
      if (!next) { next = { name: part, children: [] }; node.children!.push(next); }
      node = next;
    }
    node.children!.push({ name: parts.at(-1)!, file });
  }
  const tree = hierarchy(root)
    // 土地の広さも差を縮める。そのままだと、bulk/ だけの街になる
    .sum(({ file }) => file ? Math.max(1, file.size) ** 0.3 : 0)
    .sort((a, b) => b.value! - a.value! || (a.data.name < b.data.name ? -1 : 1));
  const map = treemap<Node>().size([SIZE, SIZE]).tile(treemapSquarify)(tree) as HierarchyRectangularNode<Node>;

  // すき間は、分けたあとで空ける。幅の 2 割より多くは削らない。決まった幅を引くと、細い土地の建物が幅 0 になって、真っ黒に映る
  const lots = new Map<HierarchyRectangularNode<Node>, { x0: number; x1: number; y0: number; y1: number }>();
  map.eachBefore((node) => {
    const { parent } = node;
    if (!parent) { lots.set(node, node); return; }
    const lot = lots.get(parent)!;
    const wide = parent.depth === 0 ? 1.1 : 0.3;
    const fit = (from: number, to: number, start: number, end: number, low: number, high: number): [number, number] => {
      const zoom = (high - low) / (end - start);
      const cut = Math.min(wide, (to - from) * zoom * 0.2);
      return [low + (from - start) * zoom + cut, low + (to - start) * zoom - cut];
    };
    const [x0, x1] = fit(node.x0, node.x1, parent.x0, parent.x1, lot.x0, lot.x1);
    const [y0, y1] = fit(node.y0, node.y1, parent.y0, parent.y1, lot.y0, lot.y1);
    lots.set(node, { x0, x1, y0, y1 });
  });

  const buildings: Building[] = [];
  const blocks: Block[] = [];
  map.each((node) => {
    const { x0, x1, y0, y1 } = lots.get(node)!;
    const area = { x: (x0 + x1) / 2 - SIZE / 2, z: (y0 + y1) / 2 - SIZE / 2, width: x1 - x0, depth: y1 - y0 };
    if (node.data.file) buildings.push({ ...node.data.file, ...area, height: heightOf(node.data.file.size), kind: kindOf(node.data.file.path) });
    else if (node.depth > 0) blocks.push({ ...area, name: node.ancestors().reverse().slice(1).map(({ data }) => data.name).join('/'), level: node.depth });
  });
  return { buildings, blocks };
}

export function inWords(size: number): string {
  if (size < 1000) return `${size} バイト`;
  if (size < 1_000_000) return `${(size / 1000).toFixed(1)} KB`;
  return `${(size / 1_000_000).toFixed(1)} MB`;
}
