// 1 枚の HTML にまとめる。そのまま開いて使える
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['src/main.ts'], bundle: true, minify: true, write: false, format: 'iife', target: 'es2023' });
const page = await readFile('src/index.html', 'utf8');
const css = await readFile('src/style.css', 'utf8');
await mkdir('dist', { recursive: true });
// 置きかえる文字の中の $ が、特別な意味にならないように、関数で渡す
await writeFile('dist/index.html', page.replace('/* style */', () => css).replace('/* script */', () => outputFiles[0].text.replaceAll('</script', '<\\/script')));
