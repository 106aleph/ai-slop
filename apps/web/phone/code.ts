// WebRTC のあいさつ（SDP）から、つなぐのに要るところだけ抜き出して、QR コードに収まる長さにする。
export interface Hello { type: 'offer' | 'answer'; ufrag: string; pwd: string; print: string; places: [string, number][] }

const bytes = (hex: string) => Uint8Array.from(hex.split(':'), (pair) => parseInt(pair, 16));
const toBase = (data: Uint8Array) => btoa(String.fromCharCode(...data)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export function shrink(type: 'offer' | 'answer', sdp: string): string {
  const pick = (pattern: RegExp) => { const found = sdp.match(pattern)?.[1]; if (!found) throw new Error('あいさつを作れませんでした'); return found; };
  const places = [...sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gim)].map(([, host, port]) => `${host}!${port}`);
  if (!places.length) throw new Error('この端末の住所がわからず、糸を用意できませんでした。Wi-Fi につながっているか、確かめてください');
  // 多すぎると QR コードが細かくなるので、4 つまで
  return [type === 'offer' ? 'o' : 'a', encodeURIComponent(pick(/^a=ice-ufrag:(.+?)\r?$/m)), encodeURIComponent(pick(/^a=ice-pwd:(.+?)\r?$/m)), toBase(bytes(pick(/^a=fingerprint:sha-256 (\S+)/im))), ...[...new Set(places)].slice(0, 4)].join('*');
}

/** 受け取った符丁を読む。ほかの行を混ぜられないよう、形が合うものだけ通す */
export function read(code: string): Hello {
  const [kind, ufrag = '', pwd = '', print = '', ...places] = code.trim().replace(/^.*#/s, '').split('*');
  const secret = /^[A-Za-z0-9+/]{4,256}$/;
  const wrong = new Error('糸電話の符丁ではありません');
  let raw: Uint8Array;
  let names: string[];
  try { raw = fromBase(print); names = [decodeURIComponent(ufrag), decodeURIComponent(pwd)]; } catch { throw wrong; }
  if ((kind !== 'o' && kind !== 'a') || !names.every((name) => secret.test(name)) || raw.length !== 32 || !places.length || places.length > 4) throw wrong;
  return {
    type: kind === 'o' ? 'offer' : 'answer', ufrag: names[0]!, pwd: names[1]!, print: Array.from(raw, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':'),
    places: places.map((place) => {
      const [, host, port] = place.match(/^([0-9a-f.:]+|[0-9a-f-]{36}\.local)!(\d{1,5})$/i) ?? [];
      if (!host || Number(port) > 65535) throw wrong;
      return [host, Number(port)];
    }),
  };
}

export const expand = ({ type, ufrag, pwd, print, places }: Hello): RTCSessionDescriptionInit => ({
  type,
  sdp: ['v=0', 'o=- 1 1 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
    ...places.map(([host, port], i) => `a=candidate:${i + 1} 1 udp ${2122260223 - i} ${host} ${port} typ host generation 0`), 'a=end-of-candidates',
    `a=ice-ufrag:${ufrag}`, `a=ice-pwd:${pwd}`, `a=fingerprint:sha-256 ${print}`, `a=setup:${type === 'offer' ? 'actpass' : 'active'}`, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', ''].join('\r\n'),
});
