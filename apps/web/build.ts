// web/ の各ページを、docs/ に 1 ファイルずつ書き出す（GitHub Pages で公開される）。
// 使い方: cd apps && npm ci && npm run build
import { readdirSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { build } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { viteSingleFile } from 'vite-plugin-singlefile';

const web = fileURLToPath(new URL('.', import.meta.url));
const docs = fileURLToPath(new URL('../../docs/', import.meta.url));

for (const page of readdirSync(web).filter((name) => existsSync(join(web, name, 'index.html')))) {
  const outDir = join(web, 'dist', page);
  await build({
    root: join(web, page), configFile: false, logLevel: 'warn',
    plugins: [svelte({ configFile: false }), viteSingleFile()],
    build: { outDir, emptyOutDir: true, target: 'es2022' },
  });
  // 行末の空白などで差分が出ないよう、最後の改行だけそろえる
  writeFileSync(join(docs, `${page}.html`), `${readFileSync(join(outDir, 'index.html'), 'utf8').trimEnd()}\n`);
  console.log(`docs/${page}.html`);
}
rmSync(join(web, 'dist'), { recursive: true, force: true });
