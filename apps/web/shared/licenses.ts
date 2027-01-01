// 公開ページに入った部品を組み立てのときに書きとめて、許諾文の一覧（docs/licenses/index.html）にする。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Metafile } from 'esbuild';
import type { Plugin } from 'vite';

type Part = { name: string; version: string; license: string; text: string; url: string; rooms: Set<string> };
/** 持って帰った部屋では、いちばん上にある */
const MODULES = ['../../node_modules/', '../../../node_modules/'].map((path) => fileURLToPath(new URL(path, import.meta.url))).find(existsSync)!;
const own = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** npm で入れていない部品。WebAssembly の中に入ったものと、楽器の音 */
const BUILT: Record<string, Omit<Part, 'name' | 'version' | 'rooms' | 'text'> & { file: string }> = {
  Mikiri: { license: 'MIT', url: 'https://github.com/nanomena/mikiri', file: '../../../docs/miai/LICENSE-mikiri.txt' },
  'FluidR3 GM': { license: 'MIT', url: 'https://packages.debian.org/source/stable/fluid-soundfont', file: '../../../docs/band/LICENSE-FluidR3.txt' },
  Emscripten: { license: 'MIT / NCSA', url: 'https://github.com/emscripten-core/emscripten', file: '../licenses/emscripten.txt' },
  musl: { license: 'MIT', url: 'https://musl.libc.org/', file: '../licenses/musl.txt' },
  'libc++ / libc++abi': { license: 'Apache-2.0 WITH LLVM-exception', url: 'https://libcxx.llvm.org/', file: '../licenses/libcxx.txt' },
  Zig: { license: 'MIT', url: 'https://ziglang.org/', file: '../licenses/zig.txt' },
  Fable: { license: 'MIT', url: 'https://fable.io/', file: '../licenses/fable.txt' },
  Dart: { license: 'BSD-3-Clause', url: 'https://dart.dev/', file: '../licenses/dart.txt' },
  Nim: { license: 'MIT', url: 'https://nim-lang.org/', file: '../licenses/nim.txt' },
  'ReScript runtime': { license: 'MIT', url: 'https://rescript-lang.org/', file: '../licenses/rescript.txt' },
  Haxe: { license: 'MIT', url: 'https://haxe.org/', file: '../licenses/haxe.txt' },
  Agda: { license: 'MIT', url: 'https://github.com/agda/agda', file: '../licenses/agda.txt' },
  fengari: { license: 'MIT', url: 'https://fengari.io/', file: '../licenses/fengari.txt' },
  'sprintf-js': { license: 'BSD-3-Clause', url: 'https://github.com/alexei/sprintf.js', file: '../licenses/sprintf-js.txt' },
  'squint-cljs': { license: 'EPL-1.0', url: 'https://github.com/squint-cljs/squint', file: '../licenses/squint.txt' },
  'sql.js': { license: 'MIT', url: 'https://sql.js.org/', file: '../licenses/sql.js.txt' },
};

/** 別館の、自分のページを持つ部屋（projects/ で組み立てたもの）に入っている部品 */
const ANNEX = ['Zig', 'Fable', 'Dart', 'Nim', 'ReScript runtime', 'Haxe', 'Agda', 'fengari', 'sprintf-js', 'squint-cljs', 'sql.js'];

/** npm のフォルダに許諾文が入っていない部品。配布元の原文を置いてある */
const SPARE: Record<string, string> = {
  '@react-three/fiber': 'react-three-fiber', '@tensorflow/tfjs-core': 'tfjs', '@tensorflow/tfjs-backend-cpu': 'tfjs',
  'qrcode-generator': 'qrcode-generator', seedrandom: 'seedrandom',
};

/** ファイルの場所から、どの部品のものかを取り出す。自分で書いたものなら undefined */
export const owner = (id: string): string | undefined => id.replaceAll('\\', '/').match(/^.*node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[0];

/** 部品のフォルダから、名前と許諾文を読む。許諾文のない部品は、黙って通さない */
export function read(folder: string): Omit<Part, 'rooms'> {
  const { name, version, license, homepage } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { name: string; version: string; license: string; homepage?: string };
  const files = readdirSync(folder).filter((file) => /^(licen[sc]e|copying|notice)/i.test(file)).sort();
  const spare = SPARE[name];
  if (!files.length && !spare) throw new Error(`${name} に許諾文がありません。配布元の原文を apps/web/licenses/ に置いてください`);
  return { name, version, license, url: homepage ?? `https://www.npmjs.com/package/${name}`, text: files.length ? files.map((file) => readFileSync(join(folder, file), 'utf8').trim()).join('\n\n') : own(`../licenses/${spare}.txt`) };
}

const parts = new Map<string, Part>();
export function use(room: string, folder: string) {
  const part = parts.get(folder) ?? { ...(BUILT[folder] ? { name: folder, version: '', ...BUILT[folder], text: own(BUILT[folder].file) } : read(folder)), rooms: new Set<string>() };
  part.rooms.add(room);
  parts.set(folder, part);
}
export const npm = (name: string) => join(MODULES, name, '/');

/** 組み立ての記録に出ないもの。WebAssembly の中に入ったものと、楽器の音と、拡張機能の中身 */
export function hidden(room: string) {
  if (room === 'annex' || room === 'mahjong') for (const name of ['Emscripten', 'musl', 'libc++ / libc++abi']) use(room, name);
  if (room === 'annex') for (const name of ANNEX) use(room, name);
  if (room === 'mahjong') for (const name of ['Mikiri', 'FluidR3 GM']) use(room, name);
  if (room === 'marker' || room === 'annex') use(room, npm('assemblyscript'));
}

/** Vite で組み立てたものから、本当に中身が残った部品だけを数える */
export const collect = (room: string): Plugin => ({
  name: 'licenses',
  generateBundle(_, bundle) {
    for (const file of Object.values(bundle)) {
      if (file.type !== 'chunk') continue;
      for (const [id, { renderedLength }] of Object.entries(file.modules)) {
        const folder = owner(id);
        if (folder && renderedLength) use(room, folder);
        if (id === '\0engine') use(room, npm('assemblyscript'));
        if (id.endsWith('.peggy')) use(room, npm('peggy'));
      }
    }
  },
});

/** esbuild で組み立てたものから数える */
export function inspect(room: string, { outputs }: Metafile, root: string) {
  for (const { inputs } of Object.values(outputs)) for (const [id, { bytesInOutput }] of Object.entries(inputs)) {
    const folder = owner(join(root, id));
    if (folder && bytesInOutput) use(room, folder);
    if (id === 'engine:engine') use(room, npm('assemblyscript'));
  }
}

const safe = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
/** 行末の空白と改行の種類は、配布元でばらばらなので、そろえる */
const tidy = (text: string) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[ \t\f]+$/gm, '').trim();

export function page(names: Record<string, string>): string {
  const key = ({ name, version }: Part) => `${name.toLowerCase()} ${version}`;
  const list = [...parts.values()].sort((a, b) => key(a) < key(b) ? -1 : 1);
  const rows = list.map(({ name, version, license, url, text, rooms }) => `<details><summary><b>${safe(name)}</b> <span>${safe(`${version} ${license}`.trim())}</span><small>${[...rooms].map((room) => names[room] ?? room).sort().map(safe).join('、')}</small></summary><p><a href="${safe(url)}">配布元</a></p><pre tabindex="0">${safe(tidy(text))}</pre></details>`);
  return own('../licenses/page.html').replace('<!-- 部品 -->', () => rows.join('\n')).trimEnd() + '\n';
}
