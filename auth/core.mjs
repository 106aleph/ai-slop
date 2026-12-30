// 認証の本体。暗号は本物ですが、守っているものはありません。

import { createHmac, createPublicKey, sign, timingSafeEqual, verify } from 'node:crypto';

export const TOKEN_SECONDS = 15 * 60; // いい感じと同じ長さ
export const CODE_SECONDS = 30;
export const MAX_ATTEMPTS = 3;

const ISSUER = 'https://github.com/106aleph/ai-slop';
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** RFC 6238 の TOTP（6 桁、SHA-1）。 */
export function totp(secret, now) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / CODE_SECONDS)));
  const digest = createHmac('sha1', secret).update(counter).digest();
  const offset = digest.at(-1) & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** 画面を見て打ち直す時間を考えて、1 つ前のコードまでは認める。 */
export function checkCode(secret, code, now) {
  if (!/^\d{6}$/.test(code)) return false;
  return [now, now - CODE_SECONDS].some((at) => timingSafeEqual(Buffer.from(totp(secret, at)), Buffer.from(code)));
}

export function issueToken(privateKey, name, now) {
  const body = `${encode({ alg: 'EdDSA', typ: 'JWT' })}.${encode({
    iss: ISSUER,
    sub: name,
    role: 'スロップ愛好家',
    iat: now,
    exp: now + TOKEN_SECONDS,
  })}`;
  return `${body}.${sign(null, Buffer.from(body), privateKey).toString('base64url')}`;
}

/** 正しければ中身を、だめなら理由を付けて例外を返す。alg はトークンの言い分を信じない。 */
export function verifyToken(privateKey, token, now) {
  const [header, payload, signature, ...rest] = String(token).split('.');
  if (!header || !payload || !signature || rest.length > 0) throw new Error('トークンの形をしていません');
  const valid = verify(
    null,
    Buffer.from(`${header}.${payload}`),
    createPublicKey(privateKey),
    Buffer.from(signature, 'base64url'),
  );
  if (!valid) throw new Error('署名が合いません。どなたですか');
  const { alg } = JSON.parse(Buffer.from(header, 'base64url'));
  if (alg !== 'EdDSA') throw new Error(`alg が ${alg} です。その手には乗りません`);
  const claims = JSON.parse(Buffer.from(payload, 'base64url'));
  if (claims.iss !== ISSUER) throw new Error('よそのトークンです');
  if (!(now < claims.exp)) throw new Error('期限が切れています。さっきまでは、ご本人でした');
  return claims;
}

const RULES = {
  read: [true, 'どうぞ。ログインしなくても読めます'],
  write: [true, 'どうぞ。PR を出してください'],
  deploy: [true, '許可されています。人間は、まだ誰もしていません（#96）'],
  review: [true, 'ぜひお願いします（#95）'],
  delete: [false, 'スロップは減らせません。権限の問題ではありません'],
};

export const OPERATIONS = Object.keys(RULES);

export function authorize(operation) {
  const [allowed, reason] = RULES[operation];
  return { allowed, reason };
}
