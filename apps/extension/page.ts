// 開いているページに入れる。ページ自身のプログラムからは見えないところで動く。
import * as paint from '../web/marker/paint.ts';

// 2 回目からは、消す前の文字を覚えている最初のものを使い続ける
if (!('slopMarker' in globalThis)) Object.assign(globalThis, { slopMarker: paint });
