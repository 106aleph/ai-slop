// 端末に QR コードを出す。使い方: node slopqr.mjs 文 [L|M|Q|H]
import { make } from './lib/es6/src/Write.mjs';

const [, , text, level = 'M'] = process.argv;
if (!text || !['L', 'M', 'Q', 'H'].includes(level)) { console.error('使い方: node slopqr.mjs 文 [L|M|Q|H]'); process.exit(2); }
const made = make(text, level);
if (!made) { console.error('長すぎて、入りません'); process.exit(1); }
const dark = (x, y) => x >= 0 && y >= 0 && x < made.size && y < made.size && made.cells[y * made.size + x];
// 1 文字に、上下 2 マスを詰めこむ
for (let y = -3; y < made.size + 3; y += 2) {
  let row = '';
  for (let x = -3; x < made.size + 3; x++) row += `\x1b[${dark(x, y) ? 30 : 97};${dark(x, y + 1) ? 40 : 107}m▀`;
  console.log(`${row}\x1b[0m`);
}
