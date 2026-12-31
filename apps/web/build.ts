// web/ の各ページを、docs/ に 1 ファイルずつ書き出す（GitHub Pages で公開される）。
// 使い方: cd apps && npm ci && npm run build
import { readdirSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { build } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { compile } from './check/wasm.ts';

const web = fileURLToPath(new URL('.', import.meta.url));
const docs = fileURLToPath(new URL('../../docs/', import.meta.url));

/** ライブラリーが ID を作るのに使う Math.random() を、推測できない乱数に替える */
const random = (): Plugin => ({
  name: 'random',
  renderChunk: (code) => code.includes('Math.random')
    ? { code: `const strongRandom=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;${code.replaceAll('Math.random', 'strongRandom')}`, map: null }
    : null,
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

for (const page of readdirSync(web).filter((name) => existsSync(join(web, name, 'index.html')))) {
  const outDir = join(web, 'dist', page);
  await build({
    root: join(web, page), configFile: false, logLevel: 'warn',
    plugins: [engine(), svelte({ configFile: false }), react(), random(), viteSingleFile()],
    worker: { plugins: () => [engine()] },
    build: { outDir, emptyOutDir: true, target: 'es2022' },
  });
  // 行末の空白などで差分が出ないよう、最後の改行だけそろえる
  writeFileSync(join(docs, `${page}.html`), `${readFileSync(join(outDir, 'index.html'), 'utf8').trimEnd()}\n`);
  console.log(`docs/${page}.html`);
}
rmSync(join(web, 'dist'), { recursive: true, force: true });
