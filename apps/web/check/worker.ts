import { instantiate, binary } from 'virtual:engine';

// 1 回だけ組み立てて、あとは使い回す
const engine = WebAssembly.compile(Uint8Array.from(atob(binary), (letter) => letter.charCodeAt(0)) as BufferSource).then((module) => instantiate(module));

self.onmessage = async ({ data: { id, text } }: MessageEvent<{ id: number; text: string }>) => {
  try {
    const { examine, places } = await engine;
    const start = performance.now();
    const counts = examine(text);
    self.postMessage({ id, counts, places: places(), took: performance.now() - start });
  } catch (error) {
    self.postMessage({ id, error: (error as Error).message });
  }
};
