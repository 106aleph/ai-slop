// web/ の各ページを、docs/ に 1 ファイルずつ書き出す（GitHub Pages で公開される）。
// 使い方: cd apps && npm ci && npm run build
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { build } from 'vite';
import type { Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { build as bundle } from 'esbuild';
import { dark, picture, ROOMS } from './shared/rooms.ts';
import { DOORS } from './annex/doors.ts';
import { furnish } from './shared/sill.ts';
import { HEAD, SCRIPT } from './shared/offline.ts';
import { collect, hidden, inspect, npm, page as licenses, use } from './shared/licenses.ts';
import { engine, kits } from './shared/kits.ts';
import { files, pack } from '../extension/build.ts';

const web = fileURLToPath(new URL('.', import.meta.url));
const docs = fileURLToPath(new URL('../../docs/', import.meta.url));
const root = fileURLToPath(new URL('..', import.meta.url));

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
    plugins: [rooms(), ...await kits(), collect(page), viteSingleFile()],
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
const pages = ['./', ...readdirSync(docs).filter((name) => /\.(html|webmanifest|png)$/.test(name) || name === 'ci.svg' || name === 'deps.svg').sort(), ...readdirSync(join(docs, 'annex')).filter((name) => name.endsWith('.html')).sort().map((name) => `annex/${name}`), 'licenses/'];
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
for (const page of ['annex', 'mahjong', 'marker']) hidden(page);
mkdirSync(join(docs, 'licenses'), { recursive: true });
writeFileSync(join(docs, 'licenses', 'index.html'), licenses({ ...Object.fromEntries(ROOMS.map(({ page, name }) => [page.replace('.html', ''), name])), index: '館内案内', annex: '別館', offline: 'つながらないときの用意' }));
console.log('docs/licenses/index.html');
rmSync(join(web, 'dist'), { recursive: true, force: true });
