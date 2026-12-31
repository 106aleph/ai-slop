// どのページにも足す部分。Service Worker の登録と、ホーム画面に置くための情報。
export const HEAD = `<link rel="manifest" href="app.webmanifest">
<link rel="apple-touch-icon" href="icon-180.png">`;
export const SCRIPT = `<script>navigator.serviceWorker?.register('sw.js').catch(() => {});</script>`;
