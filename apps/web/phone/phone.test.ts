import test from 'node:test';
import assert from 'node:assert/strict';
import { add, MOST, pathOf, readInk } from './ink.ts';
import jsQR from 'jsqr';
import qrcode from 'qrcode-generator';
import { expand, read, shrink } from './code.ts';

const print = Array.from({ length: 32 }, (_, i) => (i * 7).toString(16).padStart(2, '0').toUpperCase()).join(':');
const SDP = ['v=0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'a=candidate:1 1 udp 2113937151 0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0.local 51234 typ host generation 0', 'a=candidate:2 1 tcp 1 192.168.0.5 9 typ host tcptype active', 'a=candidate:3 1 UDP 5 192.168.0.5 40000 typ host', 'a=ice-ufrag:aB+/', 'a=ice-pwd:abcdefghijklmnopqrstuv+/', `a=fingerprint:sha-256 ${print}`, 'a=setup:actpass', ''].join('\r\n');

test('符丁は QR コードに入る長さで、元に戻せる', () => {
  const code = shrink('offer', SDP);
  assert.ok(code.length < 200, String(code.length));
  const hello = read(`https://106aleph.github.io/ai-slop/phone.html#${code}`);
  assert.deepEqual(hello, { type: 'offer', ufrag: 'aB+/', pwd: 'abcdefghijklmnopqrstuv+/', print, places: [['0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0.local', 51234], ['192.168.0.5', 40000]] });
  const again = expand(hello);
  assert.equal(again.type, 'offer');
  assert.equal(shrink('offer', again.sdp!), code);
});
test('住所がわからないときは、そう言う', () => assert.throws(() => shrink('offer', SDP.replace(/^a=candidate.*$/gm, '')), /住所がわからず/));
test('形の違うものや、行を混ぜたものは受け取らない', () => {
  const code = shrink('offer', SDP);
  for (const bad of ['', 'こんにちは', 'https://example.com/', code.replace('o*', 'x*'), code.replace('aB', 'a%0D%0Aa%3Dx'), code.replace('192.168.0.5', 'example.com'), code.replace('40000', '99999'), code.replace('40000', '4%0D%0A'), code.split('*').slice(0, 4).join('*'), code.replace('aB%2B', '%')]) assert.throws(() => read(bad), /符丁ではありません/, bad);
});
test('画面に出した QR コードを、カメラの側で読める', () => {
  const link = `https://106aleph.github.io/ai-slop/phone.html#${shrink('answer', SDP)}`;
  const qr = qrcode(0, 'L');
  qr.addData(link);
  qr.make();
  const size = (qr.getModuleCount() + 8) * 4;
  const picture = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [row, column] = [Math.floor(y / 4) - 4, Math.floor(x / 4) - 4];
    if (row >= 0 && column >= 0 && row < qr.getModuleCount() && column < qr.getModuleCount() && qr.isDark(row, column)) picture.fill(0, (y * size + x) * 4, (y * size + x) * 4 + 3);
  }
  assert.equal(jsQR(picture, size, size)?.data, link);
});

test('絵は、形のおかしいものを受け取らない', () => {
  assert.deepEqual(readInk([[0, 0, 1000, 1000], [5, 5]]), [[0, 0, 1000, 1000], [5, 5]]);
  for (const bad of [null, [], {}, 'M0 0', [[]], [[1]], [[1, 2, 3]], [[0, 1001]], [[0, -1]], [[0.5, 1]], [['"/><script>', 1]], [Array(MOST * 2 + 2).fill(1)]]) assert.equal(readInk(bad), null, JSON.stringify(bad)?.slice(0, 40));
  assert.equal(pathOf([[1, 2], [3, 4, 5, 6]]), 'M1 2 1 2M3 4 5 6');
  const line: number[] = [];
  assert.deepEqual([add(line, -5, 10.4), add(line, 1, 11), add(line, 2000, 11)], [true, false, true]);
  assert.deepEqual(line, [0, 10, 1000, 11]);
});
