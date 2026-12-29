import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { checkCode, issueToken, totp, verifyToken } from '../auth/core.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { privateKey } = generateKeyPairSync('ed25519');
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

test('確認コードは RFC 6238 の例と一致し、古くなると使えない', () => {
  const secret = Buffer.from('12345678901234567890');
  assert.equal(totp(secret, 59), '287082');
  assert.equal(totp(secret, 1111111109), '081804');
  assert.ok(checkCode(secret, '287082', 59));
  assert.ok(checkCode(secret, '287082', 89));
  assert.ok(!checkCode(secret, '287082', 120));
  assert.ok(!checkCode(secret, '', 59));
});

test('トークンは改ざん、期限切れ、別の鍵、alg: none を断る', () => {
  const token = issueToken(privateKey, 'aleph', 1000);
  assert.equal(verifyToken(privateKey, token, 1000).sub, 'aleph');
  assert.equal(verifyToken(privateKey, token, 1899).sub, 'aleph');
  assert.throws(() => verifyToken(privateKey, token, 1900), /期限/);

  const [header, payload, signature] = token.split('.');
  const forged = encode({ ...JSON.parse(Buffer.from(payload, 'base64url')), sub: '別人' });
  assert.throws(() => verifyToken(privateKey, `${header}.${forged}.${signature}`, 1000), /署名/);
  assert.throws(() => verifyToken(generateKeyPairSync('ed25519').privateKey, token, 1000), /署名/);

  const none = encode({ alg: 'none' });
  assert.throws(() => verifyToken(privateKey, `${none}.${payload}.`, 1000), /形/);
  assert.throws(() => verifyToken(privateKey, `${none}.${payload}.${signature}`, 1000), /署名/);
  const signed = sign(null, Buffer.from(`${none}.${payload}`), privateKey).toString('base64url');
  assert.throws(() => verifyToken(privateKey, `${none}.${payload}.${signed}`, 1000), /alg/);
});

test('ログインからログアウトまでできる', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ai-slop-auth-'));
  const state = join(dir, 'state.json');
  const run = (...args) =>
    execFileSync(process.execPath, ['auth/cli.mjs', ...args], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, SLOP_AUTH_STATE: state },
      stdio: 'pipe',
    });
  const denied = (args, pattern) => assert.throws(() => run(...args), (error) => pattern.test(error.stderr));
  try {
    denied(['whoami'], /401/);
    const code = run('login', 'aleph').match(/確認コード: (\d{6})/)[1];
    const wrong = code === '000000' ? '111111' : '000000';
    denied(['verify', 'abc'], /あと 2 回/);
    denied(['whoami'], /401/);
    assert.match(run('verify', code), /ご本人/);
    assert.equal(statSync(state).mode & 0o777, 0o600);
    denied(['verify', code], /先に login/);
    assert.match(run('whoami'), /aleph（スロップ愛好家）/);
    assert.match(run('can', 'deploy'), /200/);
    denied(['can', 'delete'], /403/);
    denied(['can', 'toString'], /使い方/);
    run('logout');
    denied(['whoami'], /401/);

    run('login', 'aleph');
    for (let i = 0; i < 2; i++) denied(['verify', `${wrong}x`], /あと/);
    denied(['verify', `${wrong}x`], /最初から/);
    assert.ok(!existsSync(state));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
