// 合言葉から、部屋の場所と鍵を作る。中継は誰でものぞけるので、流すものは全部、暗号にする。
const encoder = new TextEncoder();
const decoder = new TextDecoder();
type Bytes = Uint8Array<ArrayBuffer>;

export const SHORTEST = 4;
export const LONGEST = 30;
/** 口で伝えても同じになるように、そろえる。大文字と小文字、全角と半角、カタカナとひらがな、すき間の違いは気にしない */
export const tidy = (word: string) => word.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '').replace(/[ァ-ヶ]/g, (one) => String.fromCharCode(one.charCodeAt(0) - 0x60));

const THINGS = ['ねぎ', 'たぬき', 'こたつ', 'みかん', 'やかん', 'いるか', 'たわし', 'ちくわ', 'らくだ', 'のれん', 'かかし', 'もなか', 'ひじき', 'すずめ', 'おでん', 'どんぐり', 'はんぺん', 'まくら', 'きのこ', 'くじら', 'めがね', 'ふとん', 'わかめ', 'つくし', 'さんま', 'とうふ', 'えのき', 'うどん', 'なまこ', 'しじみ', 'けむし', 'ほうき'];
/** 0 から top - 1 まで、かたよらずに 1 つ。はみ出したら、引き直す */
function draw(top: number): number { for (;;) { const n = crypto.getRandomValues(new Uint8Array(1))[0]! & 31; if (n < top) return n; } }
/** おまかせの合言葉。ほかの人と、まず重ならない */
export const anyWord = () => `${THINGS[draw(THINGS.length)]}${THINGS[draw(THINGS.length)]}${draw(10)}${draw(10)}${draw(10)}`;

const hex = (data: ArrayBuffer | Bytes) => Array.from(new Uint8Array(data), (n) => n.toString(16).padStart(2, '0')).join('');
export const toBase = (data: Bytes) => btoa(String.fromCharCode(...data));
const fromBase = (text: string): Bytes => Uint8Array.from(atob(text), (one) => one.charCodeAt(0));
const aes = (raw: BufferSource) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function roomOf(word: string): Promise<{ topic: string; key: CryptoKey }> {
  const base = await crypto.subtle.importKey('raw', encoder.encode(tidy(word)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode('ai-slop 麻雀 1'), iterations: 300_000 }, base, 384);
  return { topic: `slop-mahjong/${hex(bits.slice(0, 16))}`, key: await aes(bits.slice(16)) };
}

/** 場所も混ぜるので、別の場所へ流し直されたものは開かない */
export async function seal(key: CryptoKey, topic: string, value: unknown): Promise<Bytes> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(topic) }, key, encoder.encode(JSON.stringify(value))));
  const out = new Uint8Array(12 + body.length);
  out.set(iv);
  out.set(body, 12);
  return out;
}
/** 鍵が違えば、null */
export async function open(key: CryptoKey, topic: string, data: Uint8Array): Promise<unknown> {
  try { return JSON.parse(decoder.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12), additionalData: encoder.encode(topic) }, key, data.slice(12)))); } catch { return null; }
}

/** 1 人分の身分。読み直しても同じ席に戻れるように、この窓のあいだだけ取っておく */
export interface Me { pub: string; id: string; lock: CryptoKey }
const EC = { name: 'ECDH', namedCurve: 'P-256' };
export const idOf = async (pub: string) => hex(await crypto.subtle.digest('SHA-256', fromBase(pub))).slice(0, 20);
export async function whoami(shelf: Pick<Storage, 'getItem' | 'setItem'> | null): Promise<Me> {
  const NAME = 'slop-mahjong-me';
  try {
    const { pub, lock } = JSON.parse(shelf?.getItem(NAME) ?? '') as { pub: string; lock: JsonWebKey };
    return { pub, id: await idOf(pub), lock: await crypto.subtle.importKey('jwk', lock, EC, false, ['deriveBits']) };
  } catch { /* まだないか、壊れている。作り直す */ }
  const pair = await crypto.subtle.generateKey(EC, true, ['deriveBits']);
  const pub = toBase(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
  try { shelf?.setItem(NAME, JSON.stringify({ pub, lock: await crypto.subtle.exportKey('jwk', pair.privateKey) })); } catch { /* 取っておけなくても、遊べる */ }
  return { pub, id: await idOf(pub), lock: pair.privateKey };
}
/** 2 人だけの鍵。同じ合言葉を知っている人にも、手牌は読めない */
export async function between(me: Me, pub: string): Promise<CryptoKey> {
  const other = await crypto.subtle.importKey('raw', fromBase(pub), EC, false, []);
  return aes(await crypto.subtle.digest('SHA-256', await crypto.subtle.deriveBits({ name: 'ECDH', public: other }, me.lock, 256)));
}
