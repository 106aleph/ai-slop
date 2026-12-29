#!/usr/bin/env node
// 認証の練習用コマンド。使い方は auth/README.md をご覧ください。

import { createPrivateKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MAX_ATTEMPTS, OPERATIONS, authorize, checkCode, issueToken, totp, verifyToken } from './core.mjs';

const STATE = process.env.SLOP_AUTH_STATE ?? fileURLToPath(new URL('.state.json', import.meta.url));
const USAGE = `使い方: node auth/cli.mjs <コマンド>

  login <名前>   ログインを始める（パスワードは聞きません）
  verify <数字>  確認コードを入力する
  whoami         自分が誰なのかを確認する
  can <操作>     してもよいか確認する（${OPERATIONS.join(' / ')}）
  logout         忘れてもらう`;

const now = () => Math.floor(Date.now() / 1000);

function fail(message, code = 1) {
  console.error(message);
  process.exit(code);
}

function load() {
  try {
    return JSON.parse(readFileSync(STATE, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

// 秘密鍵が入るので、本人以外は読めないようにする
function save(state) {
  rmSync(STATE, { force: true });
  writeFileSync(STATE, JSON.stringify(state), { mode: 0o600 });
}

function currentUser() {
  const { token, key } = load();
  if (!token) fail('401: ログインしていません。困ることはありません。');
  try {
    return verifyToken(createPrivateKey(key), token, now());
  } catch (error) {
    return fail(`401: ${error.message}。`);
  }
}

const commands = {
  login(name) {
    if (!name?.trim()) fail(USAGE, 2);
    const secret = randomBytes(20);
    save({ pending: { name: name.trim(), secret: secret.toString('hex'), attempts: 0 } });
    console.log(`${name.trim()}さんですね。信じます。`);
    console.log('念のため、確認コードをお送りしました。送信先: この画面');
    console.log(`\n  確認コード: ${totp(secret, now())}\n`);
    console.log('30 秒から 1 分以内に verify で入力してください。ほかの人には教えないでください。');
  },

  verify(code) {
    const { pending } = load();
    if (!pending) fail('先に login してください。');
    if (!checkCode(Buffer.from(pending.secret, 'hex'), code ?? '', now())) {
      pending.attempts += 1;
      if (pending.attempts >= MAX_ATTEMPTS) {
        rmSync(STATE, { force: true });
        fail(`${MAX_ATTEMPTS} 回間違えたので、最初からやり直してください。答えは画面に出ていました。`);
      }
      save({ pending });
      fail(`コードが違います。あと ${MAX_ATTEMPTS - pending.attempts} 回です。`);
    }
    const { privateKey } = generateKeyPairSync('ed25519');
    save({ key: privateKey.export({ type: 'pkcs8', format: 'pem' }), token: issueToken(privateKey, pending.name, now()) });
    console.log('ご本人だと確認できました。15 分間は、ご本人です。');
  },

  whoami() {
    const { sub, role, exp } = currentUser();
    console.log(`${sub}（${role}）。あと ${Math.ceil((exp - now()) / 60)} 分は、ご本人です。`);
  },

  can(operation) {
    if (!OPERATIONS.includes(operation)) fail(USAGE, 2);
    const { sub } = currentUser();
    const { allowed, reason } = authorize(operation);
    if (!allowed) fail(`403: ${reason}。`);
    console.log(`200: ${sub}さん、${reason}。`);
  },

  logout() {
    rmSync(STATE, { force: true });
    console.log('忘れました。');
  },
};

const [name, argument] = process.argv.slice(2);
if (name === undefined || name === '--help' || name === '-h') console.log(USAGE);
else if (Object.hasOwn(commands, name)) commands[name](argument);
else fail(USAGE, 2);
