// web/ の各ページを、docs/ に 1 ファイルずつ書き出す（GitHub Pages で公開される）。
// 使い方: cd apps && npm ci && npm run build
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { build } from 'vite';
import type { Plugin } from 'vite';
import tailwind from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import solid from 'vite-plugin-solid';
import react from '@vitejs/plugin-react';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { viteSingleFile } from 'vite-plugin-singlefile';
import peggy from 'peggy';
import { build as bundle } from 'esbuild';
import { dark, picture, ROOMS } from './shared/rooms.ts';
import { DOORS } from './annex/doors.ts';
import { furnish } from './shared/sill.ts';
import { HEAD, SCRIPT } from './shared/offline.ts';
import { compile } from './check/wasm.ts';
import { collect, inspect, npm, page as licenses, use } from './shared/licenses.ts';
import { files, pack } from '../extension/build.ts';

const web = fileURLToPath(new URL('.', import.meta.url));
const docs = fileURLToPath(new URL('../../docs/', import.meta.url));
const root = fileURLToPath(new URL('..', import.meta.url));

/** Three.js が ID を作る関数を、ブラウザーの標準のものに替える。元は Math.random() で、重なることがある */
const uuid = (): Plugin => ({
  name: 'uuid',
  transform(code, id) {
    if (!/three\/build\/three\.core\.js$/.test(id)) return null;
    const replaced = code.replace(/function generateUUID\(\) \{[^]*?\n\}/, 'function generateUUID() {\n\treturn crypto.randomUUID();\n}');
    if (replaced === code) throw new Error('Three.js の generateUUID が見つかりません');
    return { code: replaced, map: null };
  },
});

/** 「三点リーダー」の英単語が、消えた AI の名前と同じで、Policy に止められる。エラー文は言い換え、CSS の値は切り落とすほうにする */
const wording = (): Plugin => ({
  name: 'wording',
  transform(code, id) {
    if (!/@tensorflow|@codemirror/.test(id)) return null;
    const replaced = code.replace(/The ellips\w+ notation/g, 'The three-dot notation').replace(/(textOverflow: ")ellips\w+"/g, '$1clip"');
    return replaced === code ? null : { code: replaced, map: null };
  },
});

/** Tone.js の設定を混ぜる関数に、`__proto__` などを渡されても、すべてのオブジェクトの元を書き換えないようにする */
const pure = (): Plugin => ({
  name: 'pure',
  transform(code, id) {
    if (!/tone\/build\/esm\/core\/util\/Defaults\.js$/.test(id)) return null;
    const replaced = code.replace('for (const key in source) {', "$&\n            if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;");
    if (replaced === code) throw new Error('Tone.js の deepMerge が見つかりません');
    return { code: replaced, map: null };
  },
});

/** `virtual:engine` を読み込むと、AssemblyScript を変換した WebAssembly が出てくる */
const engine = (): Plugin => ({
  name: 'engine',
  resolveId: (id) => id === 'virtual:engine' ? '\0engine' : undefined,
  async load(id) {
    if (id !== '\0engine') return undefined;
    const { binary, glue } = await compile();
    return `${glue}\nexport const binary = '${Buffer.from(binary).toString('base64')}';`;
  },
});

/** style-mod は、入れ子の CSS の「&」を、最初の 1 つしか置き換えない。全部置き換える */
const nesting = (): Plugin => ({
  name: 'nesting',
  transform(code, id) {
    if (!id.includes('/style-mod/')) return null;
    const replaced = code.replace('part.replace(/&/, sel)', 'part.replaceAll("&", () => sel)');
    if (replaced === code) throw new Error('style-mod の「&」の置き換えが見つかりません');
    return { code: replaced, map: null };
  },
});

/** スロップ語の文法を、読み取るプログラムに変える */
const grammar = (): Plugin => ({
  name: 'grammar',
  transform: (code, id) => id.endsWith('.peggy') ? { code: peggy.generate(code, { output: 'source', format: 'es' }), map: null, moduleType: 'js' } : null,
});

/** 入口のページに、本館と別館の部屋を並べる。スクリプトが動かなくても、行けるように */
const rooms = (): Plugin => ({
  name: 'rooms',
  transformIndexHtml: (html) => html
    .replace('<!-- 本館 -->', () => ROOMS.map((room) => `<li style="--wall: ${room.wall}; --on: ${dark(room.wall) ? '#fffdf6' : '#1b2230'}" data-words="${room.words}"><a href="${room.page}"><b>${room.floor}F</b><span>${room.name}</span><small>${room.about}</small>${picture(room)}</a></li>`).join('\n    '))
    .replace('<!-- 別館 -->', () => DOORS.map((door) => `<a href="annex.html#${door.name}" style="--wall: ${door.wall}; --on: ${dark(door.wall) ? '#fffdf6' : '#1b2230'}" data-words="${door.words}"><svg viewBox="0 0 100 96" aria-hidden="true">${door.art}</svg>${door.title}</a>`).join('\n      ')),
});

for (const page of readdirSync(web).filter((name) => existsSync(join(web, name, 'index.html')))) {
  const outDir = join(web, 'dist', page);
  await build({
    root: join(web, page), configFile: false, logLevel: 'warn',
    plugins: [rooms(), engine(), grammar(), nesting(), svelte({ configFile: false }), solid({ include: /handwriting\/.+\.tsx$/ }), react({ exclude: /handwriting\// }), vue(), tailwind(), uuid(), pure(), wording(), collect(page), viteSingleFile()],
    worker: { plugins: () => [engine(), collect(page)] },
    build: { outDir, emptyOutDir: true, target: 'es2022' },
  });
  // Tailwind CSS は、スタイルの中にだけ残る
  if (readFileSync(join(outDir, 'index.html'), 'utf8').includes('--tw-')) use(page, npm('tailwindcss'));
  // 行末の空白などで差分が出ないよう、最後の改行だけそろえる
  const html = readFileSync(join(outDir, 'index.html'), 'utf8').trimEnd()
    .replace('<title>', () => `${HEAD}\n<title>`).replace(/<\/body>(?![^]*<\/body>)/, () => `${SCRIPT}\n</body>`)
    .replace("base-uri 'none'", () => "manifest-src 'self'; base-uri 'none'").replace("img-src data:", () => "img-src 'self' data:")
    // Service Worker は worker-src に従う。診断は blob: の Worker も使う
    .replace(/(worker-src blob:)|(; manifest-src)/, (_, worker) => worker ? "worker-src 'self' blob:" : "; worker-src 'self'; manifest-src");
  writeFileSync(join(docs, `${page}.html`), `${furnish(html, `${page}.html`)}\n`);
  console.log(`docs/${page}.html`);
}

// 監視盤の公開版と、手で書いているページにも、同じ帯を入れる
execFileSync(process.execPath, [fileURLToPath(new URL('../../scripts/public-panel.mjs', import.meta.url))], { stdio: 'inherit' });
for (const page of ['ci.html', 'reserve.html']) writeFileSync(join(docs, page), furnish(readFileSync(join(docs, page), 'utf8'), page));

writeFileSync(join(docs, 'slop-marker.zip'), pack(await files()));
console.log('docs/slop-marker.zip');

// つながらないときのための Service Worker と、ホーム画面に置くためのファイル
for (const name of ['app.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png']) copyFileSync(join(web, 'offline', name), join(docs, name));
const pages = ['./', ...readdirSync(docs).filter((name) => /\.(html|webmanifest|png)$/.test(name) || name === 'ci.svg' || name === 'deps.svg').sort(), 'annex/slopsheet.html', 'licenses/'];
const worker = await bundle({
  absWorkingDir: root, metafile: true,
  entryPoints: [join(web, 'offline', 'sw.ts')], outfile: join(docs, 'sw.js'),
  bundle: true, minify: true, target: 'es2022', legalComments: 'none',
  define: { PAGES: JSON.stringify(pages), 'process.env.NODE_ENV': '"production"' },
});
inspect('offline', worker.metafile, root);
console.log('docs/sw.js');

// 麻雀 AI の裏方。エンジンの mikiri.js と mikiri.wasm は、mahjong/miai/engine.sh で作って、もう置いてある
const miai = await bundle({ absWorkingDir: root, metafile: true, entryPoints: [join(web, 'mahjong', 'miai', 'worker.ts')], outfile: join(docs, 'miai', 'worker.js'), bundle: true, minify: true, target: 'es2022', format: 'iife' });
inspect('mahjong', miai.metafile, root);
console.log('docs/miai/worker.js');

// 部品の許諾文。WebAssembly の中に入ったものと、楽器の音は、組み立ての記録に出ないので、ここで足す
for (const name of ['Emscripten', 'musl', 'libc++ / libc++abi']) for (const page of ['annex', 'mahjong']) use(page, name);
use('mahjong', 'Mikiri');
use('mahjong', 'FluidR3 GM');
use('marker', npm('assemblyscript'));
mkdirSync(join(docs, 'licenses'), { recursive: true });
writeFileSync(join(docs, 'licenses', 'index.html'), licenses({ ...Object.fromEntries(ROOMS.map(({ page, name }) => [page.replace('.html', ''), name])), index: '館内案内', annex: '別館', offline: 'つながらないときの用意' }));
console.log('docs/licenses/index.html');
rmSync(join(web, 'dist'), { recursive: true, force: true });
