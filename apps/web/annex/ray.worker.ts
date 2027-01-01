// 絵を描くのは重いので、裏でやる。1 回りするたびに、そこまでの絵を送る
import load from './live/ray.mjs';

declare const self: DedicatedWorkerGlobalScope;
const ready = load();
self.onmessage = async ({ data: { scene, width, height, rounds } }: MessageEvent<{ scene: string; width: number; height: number; rounds: number }>) => {
  const painter = await ready;
  const shapes = painter.ccall('ray_start', 'number', ['string', 'number', 'number'], [scene, width, height]);
  if (!shapes) { self.postMessage({ why: painter.UTF8ToString(painter._ray_why()) || '何も置いてありません' }); return; }
  for (let n = 0; n < rounds; n++) {
    const at = painter._ray_more(1);
    const picture = painter.HEAPU8.slice(at, at + width * height * 4);
    self.postMessage({ picture, round: n + 1, rounds, shapes }, { transfer: [picture.buffer] });
  }
};
