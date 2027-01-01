// 拡張機能を組み立てて、1 つの zip にする。同じソースからは、いつも同じ zip ができる。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { zipSync } from 'fflate';
import { compile } from '../web/check/wasm.ts';
import { npm, read } from '../web/shared/licenses.ts';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export async function files(): Promise<Record<string, Uint8Array>> {
  const { outputFiles } = await build({
    entryPoints: [here('page.ts'), here('popup.ts')], outdir: 'out', write: false, bundle: true, minify: true, target: 'es2022', legalComments: 'none', format: 'iife', charset: 'utf8',
    plugins: [{
      name: 'engine',
      setup({ onResolve, onLoad }) {
        onResolve({ filter: /^virtual:engine$/ }, () => ({ path: 'engine', namespace: 'engine' }));
        onLoad({ filter: /.*/, namespace: 'engine' }, async () => { const { binary, glue } = await compile(); return { contents: `${glue}\nexport const binary = '${Buffer.from(binary).toString('base64')}';` }; });
      },
    }],
  });
  const made: Record<string, Uint8Array> = {};
  for (const name of ['manifest.json', 'popup.html']) made[name] = new Uint8Array(readFileSync(here(name)));
  for (const size of [180, 512]) made[`icon-${size}.png`] = new Uint8Array(readFileSync(here(`../web/offline/icon-${size}.png`)));
  // 単独で配るので、許諾文も一緒に入れる
  const { name, text } = read(npm('assemblyscript'));
  made['LICENSE.txt'] = new TextEncoder().encode(`${readFileSync(here('../../LICENSE'), 'utf8')}\n----\n${name}\n\n${text}\n`);
  for (const { path, contents } of outputFiles) made[path.split(/[\\/]/).at(-1)!] = contents;
  return made;
}

/** 時刻を入れると毎回変わるので、固定する */
export const pack = (made: Record<string, Uint8Array>) => zipSync(Object.fromEntries(Object.entries(made).map(([name, data]) => [`slop-marker/${name}`, data])), { level: 9, mtime: new Date(1980, 0, 1), os: 3 });
