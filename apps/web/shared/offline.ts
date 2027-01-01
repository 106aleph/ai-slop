// どのページにも足す部分。Service Worker の登録と、ホーム画面に置くための情報と、スタンプラリーの印。
import { readFileSync } from 'node:fs';

export const HEAD = `<link rel="manifest" href="app.webmanifest">
<link rel="apple-touch-icon" href="icon-180.png">`;
// 何か触ったら、スタンプラリーの印を押す
const STAMP = readFileSync(new URL('stamp.js', import.meta.url), 'utf8').trim();
export const SCRIPT = `<script>${STAMP}</script>\n<script>navigator.serviceWorker?.register('sw.js').catch(() => {});</script>`;
