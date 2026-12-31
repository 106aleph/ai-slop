// AssemblyScript を WebAssembly に変換する。ビルドとテストの両方から使う。
import { fileURLToPath } from 'node:url';
import asc from 'assemblyscript/asc';
import { readFileSync } from 'node:fs';

export async function compile(): Promise<{ binary: Uint8Array; glue: string }> {
  const files = new Map<string, string | Uint8Array>();
  const { error, stderr } = await asc.main(
    ['engine.as.ts', '--outFile', 'engine.wasm', '--bindings', 'raw', '--optimize', '--runtime', 'incremental'],
    {
      readFile: (name) => { try { return readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8'); } catch { return null; } },
      writeFile: (name, contents) => { files.set(name, contents); },
      listFiles: () => [],
    },
  );
  if (error) throw new Error(stderr.toString());
  return { binary: files.get('engine.wasm') as Uint8Array, glue: files.get('engine.js') as string };
}
