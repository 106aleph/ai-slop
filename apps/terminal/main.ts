#!/usr/bin/env node
// 使い方: node apps/terminal/main.ts
import { createElement } from 'react';
import { render } from 'ink';
import { App } from './app.ts';

if (!process.stdin.isTTY) { console.error('端末の中で動かしてください'); process.exit(1); }
// 終わったら、動かす前の画面に戻す
process.stdout.write('\u001b[?1049h');
try { await render(createElement(App)).waitUntilExit(); } finally { process.stdout.write('\u001b[?1049l'); }
