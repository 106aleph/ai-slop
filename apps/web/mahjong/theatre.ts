// 卓の中で起きる演出。平らな絵は重ねず、本物の牌、光、カメラを動かす。
// どれも、始まってからの秒数だけで決まる。途中で飛ばしても、牌は元の場所に戻る。点数の名前の演出は ranks.ts、役満の入り口は launch.ts、役満の演出は legends.ts にある。
import { launch } from './launch.ts';
import { legends } from './legends.ts';
import { ranks } from './ranks.ts';

export type { Pose } from './props.ts';

export const acts = () => ({ ...ranks(), ...legends(), 打ち上げ: launch() });
export type ActName = keyof ReturnType<typeof acts>;
/** 流し方。時間は秒。cue は、名前が出て、いちばん大きな音が鳴る時刻。speed は進む速さ */
export interface Play { hero: number; tier: number; life: number; cue: number; hand?: readonly number[]; hold?: boolean; speed?: () => number }
