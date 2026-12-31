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
    plugins: [engine(), svelte({ configFile: false }), react(), uuid(), viteSingleFile()],
    worker: { plugins: () => [engine()] },
    build: { outDir, emptyOutDir: true, target: 'es2022' },
  });
  // 行末の空白などで差分が出ないよう、最後の改行だけそろえる
  writeFileSync(join(docs, `${page}.html`), `${readFileSync(join(outDir, 'index.html'), 'utf8').trimEnd()}\n`);
  console.log(`docs/${page}.html`);
}
rmSync(join(web, 'dist'), { recursive: true, force: true });
