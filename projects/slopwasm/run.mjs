// できた .wasm を動かす。表示の関数だけを貸す。
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export async function load(bytes, print = (text) => process.stdout.write(text)) {
  const { instance } = await WebAssembly.instantiate(bytes, {
    slop: {
      表示: (n) => print(`${n}\n`),
      表示する小数: (n) => print(`${n}\n`),
      文字: (n) => print(String.fromCodePoint(Number(n))),
    },
  });
  return instance.exports;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, name = 'はじめ', ...args] = process.argv.slice(2);
  const main = (await load(await readFile(file)))[name];
  if (!main) throw new Error(`公開された関数「${name}」がありません`);
  const answer = main(...args.map((a) => (a.includes('.') ? Number(a) : BigInt(a))));
  if (answer !== undefined) console.log(String(answer));
}
