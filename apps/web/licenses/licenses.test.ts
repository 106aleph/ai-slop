import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { npm, owner, read } from '../shared/licenses.ts';

const shown = readFileSync(new URL('../../../docs/licenses/index.html', import.meta.url), 'utf8');

test('ファイルの場所から、どの部品のものか分かる', () => {
  assert.equal(owner('/a/node_modules/three/build/three.core.js'), '/a/node_modules/three/');
  assert.equal(owner('/a/node_modules/x/node_modules/@b/c/d.js?v=1'), '/a/node_modules/x/node_modules/@b/c/');
  assert.equal(owner('/a/web/city/App.tsx'), undefined);
});

test('部品の許諾文が読めて、一覧にも載っている', () => {
  for (const name of ['react', 'three', 'jsqr', '@react-three/fiber', '@tensorflow/tfjs-core', 'seedrandom', 'qrcode-generator', 'tailwindcss', 'assemblyscript']) {
    assert.match(read(npm(name)).text, /Permission is hereby granted|Apache License/, name);
    assert.ok(shown.includes(`<b>${name}</b>`), name);
  }
  for (const name of ['Miai Mahjong by nanomena', 'Mikiri', 'FluidR3 GM', 'Emscripten', 'musl']) assert.ok(shown.includes(`<b>${name}</b>`), name);
});
