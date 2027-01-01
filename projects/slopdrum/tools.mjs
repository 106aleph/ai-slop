#!/usr/bin/env node
// Faust の音を、WebAssembly にする。使い方: node tools.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FaustCompiler, instantiateFaustModuleFromFile, LibFaust } from '@grame/faustwasm/dist/esm/index.js';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const faust = new FaustCompiler(new LibFaust(await instantiateFaustModuleFromFile(at('node_modules/@grame/faustwasm/libfaust-wasm/libfaust-wasm.js'))));
const made = await faust.createMonoDSPFactory('drum', readFileSync(at('src/drum.dsp'), 'utf8'), '-ftz 2');
if (!made) throw new Error(faust.getErrorMessage());
const { size, ui } = JSON.parse(made.json), spots = {};
const walk = ({ items, label, index }) => items ? items.forEach(walk) : spots[label] = index;
ui.forEach(walk);
mkdirSync(at('_build/'), { recursive: true });
writeFileSync(at('_build/drum.wasm'), made.code);
writeFileSync(at('_build/drum.json'), JSON.stringify({ size, spots }));
console.log(`${made.code.length} バイト、つまみ ${Object.keys(spots).length} 個`);
