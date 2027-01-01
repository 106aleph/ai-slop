// リポジトリの中身を読むところ。MCP、GraphQL、言語サーバーで使い回す。
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createIndex, split, type Section } from '../web/search/engine.ts';
import { judge, toHits, type Hit, type Report } from '../web/check/judge.ts';
import { compile } from '../web/check/wasm.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));

export interface Book { name: string; title: string; text: string }

/** slop/ の本。開くたびに読むので、直したらすぐ反映される。 */
export const books = (): Book[] => readdirSync(`${root}slop`).filter((name) => name.endsWith('.md')).sort().map((file) => {
  const text = readFileSync(`${root}slop/${file}`, 'utf8');
  return { name: file.slice(0, -3), title: text.match(/^# (.+)$/m)?.[1] ?? file, text };
});

/** 名前は一覧にあるものだけ受け付ける。ほかのファイルは読ませない。 */
export const book = (name: string): Book | undefined => books().find((one) => one.name === name);

export function search(query: string, limit = 10): Section[] {
  const files = ['slop', 'docs'].flatMap((folder) => readdirSync(`${root}${folder}`).filter((name) => name.endsWith('.md')).map((name) => `${folder}/${name}`));
  return createIndex(files.flatMap((path) => split(path, readFileSync(root + path, 'utf8'))))(query, limit);
}

let engine: Promise<{ examine(text: string): Int32Array; places(): Int32Array }> | undefined;

/** スロップ診断。ページと同じ WebAssembly を使うので、結果も同じになる。 */
export async function examine(text: string): Promise<Report & { hits: Hit[] }> {
  engine ??= compile().then(async ({ binary, glue }) => {
    const { instantiate } = await import(`data:text/javascript,${encodeURIComponent(glue)}`);
    return instantiate(await WebAssembly.compile(binary as BufferSource));
  });
  const { examine, places } = await engine;
  return { ...judge(examine(text)), hits: toHits(places()) };
}

/** 西暦から皇紀へ。0 年はない。 */
export function kouki(year: number): number {
  if (!Number.isInteger(year) || year === 0 || year < -660) throw new RangeError('西暦は、-660 以上の、0 以外の整数で指定してください');
  return year < 0 ? year + 661 : year + 660;
}
