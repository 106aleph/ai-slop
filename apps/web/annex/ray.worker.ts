// 絵を描くのは重いので、裏でやる。1 回りするたびに、そこまでの絵を送る
import load from './live/ray.mjs';

declare const self: DedicatedWorkerGlobalScope;
const ready = load();
self.onmessage = async ({ data: { scene, width, height, rounds, turn } }: MessageEvent<{ scene: string | number; width: number; height: number; rounds: number; turn: number }>) => {
  const painter = await ready;
  // 数をもらったら、その番号の、てきとうな場面
  const text = typeof scene === 'number' ? painter.UTF8ToString(painter._ray_any(scene)) : scene;
  if (text !== scene) self.postMessage({ text });
  const shapes = painter.ccall('ray_start', 'number', ['string', 'number', 'number', 'number'], [text, width, height, turn]);
  if (!shapes) { self.postMessage({ why: painter.UTF8ToString(painter._ray_why()) || '何も置いてありません' }); return; }
  for (let n = 0; n < rounds; n++) {
    // ざらつきを消すのは重いので、ときどきだけ
    const at = painter._ray_more(1, Number(n === 3 || n % 8 === 7));
    const picture = painter.HEAPU8.slice(at, at + width * height * 4);
    self.postMessage({ picture, clean: n === 3 || n % 8 === 7, round: n + 1, rounds, shapes }, { transfer: [picture.buffer] });
  }
};
