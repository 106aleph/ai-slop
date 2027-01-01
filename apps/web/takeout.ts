#!/usr/bin/env node
// 本館の部屋を 1 つだけ取り出して、それだけで動くフォルダにする。npm ci をしていなくても動く。
// 使い方: node apps/web/takeout.ts          部屋の一覧
//         node apps/web/takeout.ts game     いまいる場所に game/ を作る（2 つ目に、置く場所も書ける）
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { partsOf, pick } from './shared/kits.ts';
import { outward } from './shared/outward.ts';
import { ROOMS } from './shared/rooms.ts';
import { furnish } from './shared/sill.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CODE = /\.(ts|tsx|js|mjs|svelte|vue|css|html)$/;
/** どの部屋にも付けるもの。組み立て方と、帯と、許諾文 */
const ALWAYS = ['LICENSE', 'apps/web/shared/alone.ts', ...readdirSync(join(ROOT, 'apps/web/licenses')).filter((name) => !name.includes('.test.')).map((name) => `apps/web/licenses/${name}`)];
/** 読み込みの行には出てこないが、要るもの */
const EXTRA: Record<string, string[]> = { mahjong: ['docs/miai', 'docs/band'], marker: ['docs/slop-marker.zip'], check: ['docs/ROADMAP.md'], vending: ['slop'], search: ['slop', 'docs/*.md'] };
/** docs/ に直接書いてあるページ。組み立てなくても開く */
const FLAT: Record<string, string[]> = { ci: ['ci.svg', 'deps.svg'], admin: [], reserve: [] };

const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');
/** フォルダなら中のファイルを全部、`*` があれば合うものを並べる */
function spread(spot: string): string[] {
  if (spot.includes('*')) return readdirSync(join(ROOT, dirname(spot))).filter((name) => name.endsWith(spot.split('*')[1]!)).map((name) => `${dirname(spot)}/${name}`);
  return statSync(join(ROOT, spot)).isDirectory() ? readdirSync(join(ROOT, spot)).sort().flatMap((name) => spread(`${spot}/${name}`)) : [spot];
}

/** 部屋のファイルから読み込みをたどって、要るファイルと、外の部品の名前を集める */
export function gather(room: string): { files: string[]; parts: string[]; kits: string[] } {
  const todo = [`apps/web/${room}`, ...ALWAYS, ...EXTRA[room] ?? []].flatMap(spread);
  const files = new Set<string>();
  const parts = new Set(['vite']);
  let own = '';
  for (let file = todo.pop(); file; file = todo.pop()) {
    if (files.has(file)) continue;
    files.add(file);
    // kits.ts は、使う道具だけを読み込む。何を使うかは、あとで部屋のファイルから決める
    if (!CODE.test(file) || file === 'apps/web/shared/kits.ts') continue;
    const text = read(file);
    // 道具を選ぶときは、どの部屋にも付けるものを見ない
    if (!file.startsWith('apps/web/shared/')) own += text;
    for (const [, type, url, name] of text.matchAll(/(\bimport type [^;]*?)?(?:\bfrom\s*|\bimport\s*\(?\s*|<script[^>]*\ssrc=|(new URL\(\s*))['"]([^'"\n]+)['"]/g)) {
      const clean = (url && !/^[.\w]+:/.test(name!) ? './' : '') + name!.replace(/\?.*$/, '');
      if (clean === 'virtual:engine') todo.push(...['wasm.ts', 'engine.as.ts', 'engine.d.ts'].map((one) => `apps/web/check/${one}`));
      else if (clean.startsWith('.')) {
        const spot = relative(ROOT, resolve(ROOT, dirname(file), clean)).split(sep).join('/');
        if (spot && !spot.startsWith('..') && existsSync(join(ROOT, spot)) && statSync(join(ROOT, spot)).isFile()) todo.push(spot);
      } else if (!type && !/^(https?:|node:|virtual:|data:)/.test(clean) && /^(@[\w.-]+\/)?[\w.-]+/.test(clean)) parts.add(clean.match(/^(@[\w.-]+\/)?[\w.-]+/)![0]);
    }
  }
  const kits = pick(own);
  for (const part of partsOf(kits)) parts.add(part);
  return { files: [...files].sort(), parts: [...parts].sort(), kits };
}

/** ひとりで動く package.json。版は、館で使っているものにそろえる */
export function manifest(room: string, parts: string[]) {
  const { dependencies, devDependencies, overrides } = JSON.parse(read('apps/package.json')) as Record<string, Record<string, string>>;
  const all: Record<string, string> = { ...devDependencies, ...dependencies };
  const missing = parts.filter((part) => !all[part]);
  if (missing.length) throw new Error(`apps/package.json にない部品: ${missing.join('、')}`);
  return {
    name: `slop-${room}`, private: true, license: 'MIT', type: 'module',
    scripts: { build: 'vite build --configLoader native', start: 'vite build --configLoader native && vite preview --configLoader native', test: `node --test "apps/web/${room}/**/*.test.ts"` },
    dependencies: Object.fromEntries(parts.map((part) => [part, all[part]!])), overrides,
  };
}

const intro = (room: string, name: string, about: string) => `# ${name}\n\n${about}。\n\n[ai-slop](https://github.com/106aleph/ai-slop) の本館 ${ROOMS.find(({ page }) => page === `${room}.html`)!.floor}F から、この部屋だけを持って帰ってきたものです。\n`;
const NOTES: Record<string, string> = {
  stamps: '\nほかの階は付いてきていないので、手元の印は 1 つもたまりません。\n',
  mahjong: '\n麻雀 AI「Miai」の重みは入っていません。強い相手を選ぶと、そのときに読みに行きます。重みは MIT ではなく、[Miai Model License 1.0](https://github.com/106aleph/ai-slop/blob/models/MODEL-LICENSE.txt) です。\n',
  handwriting: '\n見本の文のライセンスは、それぞれの出どころのものです。[文ごとの出どころ](apps/web/handwriting/texts/README.md)を見てください。\n',
};

export function takeout(room: string, to: string) {
  const found = ROOMS.find(({ page }) => page === `${room}.html`);
  if (!found) throw new Error(`「${room}」という部屋はありません`);
  if (existsSync(to)) throw new Error(`${to} は、もうあります`);
  const put = (file: string, text: string) => { mkdirSync(dirname(join(to, file)), { recursive: true }); writeFileSync(join(to, file), text); };
  const copy = (from: string, file = from) => { mkdirSync(dirname(join(to, file)), { recursive: true }); cpSync(join(ROOT, from), join(to, file)); };
  const flat = FLAT[room];
  if (flat) {
    const html = read(`docs/${room}.html`).replace(/<link rel="(manifest|apple-touch-icon)"[^>]*>\n/g, '').replace(/<script>navigator\.serviceWorker[^\n]*<\/script>\n/, '');
    put('index.html', outward(furnish(html, `${room}.html`, { licenses: false }), `${room}.html`));
    copy('LICENSE');
    for (const file of flat) copy(`docs/${file}`, file);
    put('README.md', `${intro(room, found.name, found.about)}\n${flat.length ? '`python3 -m http.server` などで配って、ブラウザーで開いてください。' : '`index.html` を、そのままブラウザーで開けます。'}\n`);
    return;
  }
  const { files, parts, kits } = gather(room);
  for (const file of files) copy(file);
  const carried = files.some((file) => /^docs\/(?!.*\.md$)/.test(file));
  put('package.json', `${JSON.stringify(manifest(room, parts), null, 2)}\n`);
  // 版をそろえるための控え。要らない部品は、npm install が消す
  copy('apps/package-lock.json', 'package-lock.json');
  put('vite.config.ts', `import { alone } from './apps/web/shared/alone.ts';\n\nexport default await alone('${room}', ${JSON.stringify(kits).replaceAll('"', "'").replaceAll(',', ', ')}, ${carried});\n`);
  put('.gitignore', 'node_modules/\ndist/\n');
  put('README.md', `${intro(room, found.name, found.about)}\n\`\`\`bash\nnpm install\nnpm start    # 組み立てて、ブラウザーで開ける URL を出す\nnpm test\n\`\`\`\n\nNode.js 22.18 以上が必要です。組み立てたものは \`dist/\` にできます。使っている部品と許諾文は、その中の \`licenses.html\` にまとまります。\n${NOTES[room] ?? ''}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [room, to = room] = process.argv.slice(2);
  if (!room) for (const { page, floor, name } of ROOMS) console.log(`${page.replace('.html', '').padEnd(12)} ${floor}F ${name}`);
  else try {
    takeout(room, resolve(to!));
    console.log(`${to} に、袋ごと置きました。続きは ${to}/README.md にあります`);
  } catch (error) { console.error((error as Error).message); process.exitCode = 1; }
}
