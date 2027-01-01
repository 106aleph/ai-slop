// 持って帰った 1 部屋を、それだけで組み立てる。takeout.ts が作る vite.config.ts から使う。
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin, UserConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { engine, kits } from './kits.ts';
import { collect, hidden, npm, page as licenses, use } from './licenses.ts';
import { outward } from './outward.ts';
import { ROOMS } from './rooms.ts';
import { furnish, HALL } from './sill.ts';

const top = fileURLToPath(new URL('../../../', import.meta.url));

export async function alone(name: string, names: string[], carried: boolean): Promise<UserConfig> {
  const page = `${name}.html`;
  const title = ROOMS.find((room) => room.page === page)!.name;
  const outDir = join(top, 'dist');
  const settle: Plugin = {
    name: 'alone',
    transformIndexHtml: { order: 'post', handler: (html) => furnish(html, page, { licenses: true }) },
    // ほかの階は一緒に来ていないので、公開している館へつなぐ
    transform: (code, id) => id.endsWith('/shared/rooms.ts') ? { code: outward(code, page), map: null } : null,
    writeBundle() {
      if (readFileSync(join(outDir, 'index.html'), 'utf8').includes('--tw-')) use(name, npm('tailwindcss'));
      hidden(name);
      // 一覧のひな形に初めから書いてあるもののうち、ほかの部屋で使うものは外す
      const html = licenses({ [name]: title }).replace(/<details>(?:(?!<\/details>)[^])*<\/details>\n/g, (one) => one.includes(`<small>${title}</small>`) ? one : '');
      writeFileSync(join(outDir, 'licenses.html'), html.replace('<a href="../">館内案内へ戻る</a>', () => `<a href="./">${title}へ戻る</a>　<a href="${HALL}">館内案内へ行く</a>`));
    },
  };
  return {
    root: join(top, 'apps', 'web', name), base: './', publicDir: carried ? join(top, 'docs') : false,
    plugins: [settle, ...await kits(names), collect(name), viteSingleFile()],
    worker: { plugins: () => [...names.includes('engine') ? [engine()] : [], collect(name)] },
    build: { outDir, emptyOutDir: true, target: 'es2022' },
  };
}
