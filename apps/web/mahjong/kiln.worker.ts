// 効果音を焼く裏方。画面を止めないように、別のところで計算する。
import { bake, type Effect } from './effects.ts';

const here = self as unknown as DedicatedWorkerGlobalScope;
here.onmessage = ({ data: { name, way } }: MessageEvent<{ name: Effect; way: number }>) => {
  const wave = bake(name, way);
  here.postMessage({ name, way, wave }, [wave.buffer]);
};
