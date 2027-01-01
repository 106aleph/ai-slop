// 糸。文字はデータチャネルで、声は、つながったあとで同じ糸の上に足す。
import { expand, read, shrink } from './code.ts';
import { readInk, type Ink } from './ink.ts';

export type News = { type: 'open' } | { type: 'closed' } | { type: 'text'; text: string } | { type: 'ink'; ink: Ink } | { type: 'pull' } | { type: 'voice'; stream: MediaStream } | { type: 'quiet' };
type Mail = { text: string } | { ink: unknown } | { pull: true } | { quiet: true } | { description: RTCSessionDescriptionInit } | { candidate: RTCIceCandidateInit };

const LONG = 500;

export class Line {
  // 中継のサーバーは使わない。つながるのは、同じ Wi-Fi の中だけ
  #peer = new RTCPeerConnection({ iceServers: [] });
  #channel: RTCDataChannel | null = null;
  #tell: (news: News) => void;
  #polite = false;
  #offering = false;
  #ignored = false;
  #voices: RTCRtpSender[] = [];
  #ended = false;

  constructor(tell: (news: News) => void) {
    // つながる前の「失敗」は、まだ相手が符丁を読んでいないだけのことが多い。待っていれば、あとからつながる
    this.#tell = tell;
    this.#peer.addEventListener('connectionstatechange', () => { if (this.#channel?.readyState === 'open' && this.#peer.connectionState === 'failed') this.#end(); });
    this.#peer.addEventListener('track', ({ streams: [stream], track }) => tell({ type: 'voice', stream: stream ?? new MediaStream([track]) }));
  }

  async #gathered(): Promise<string> {
    const peer = this.#peer;
    if (peer.iceGatheringState !== 'complete') await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 3000);
      peer.addEventListener('icegatheringstatechange', () => { if (peer.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); } });
    });
    return shrink(peer.localDescription!.type as 'offer' | 'answer', peer.localDescription!.sdp);
  }
  #use(channel: RTCDataChannel) {
    this.#channel = channel;
    channel.onopen = () => {
      // ここから先のやりとりは、もう糸の上でできる
      this.#peer.onnegotiationneeded = () => void this.#offer();
      this.#peer.onicecandidate = ({ candidate }) => { if (candidate) this.#send({ candidate: candidate.toJSON() }); };
      this.#tell({ type: 'open' });
    };
    channel.onclose = () => this.#end();
    channel.onmessage = ({ data }) => void this.#read(String(data)).catch(() => {});
  }
  #end() { if (this.#ended) return; this.#ended = true; this.#peer.close(); this.#tell({ type: 'closed' }); }
  #send(mail: Mail) { if (this.#channel?.readyState === 'open') this.#channel.send(JSON.stringify(mail)); }

  /** 糸を垂らす側。返ってきた符丁を meet() に渡すと、つながる */
  async call(): Promise<string> {
    this.#use(this.#peer.createDataChannel('糸'));
    await this.#peer.setLocalDescription();
    return this.#gathered();
  }
  async meet(code: string) {
    const hello = read(code);
    if (hello.type !== 'answer') throw new Error('それは、糸を垂らすほうの符丁です。相手の画面に出た符丁を読んでください');
    await this.#peer.setRemoteDescription(expand(hello));
  }
  /** 糸をつかむ側。返す符丁を、相手に読んでもらう */
  async answer(code: string): Promise<string> {
    const hello = read(code);
    if (hello.type !== 'offer') throw new Error('それは、返事の符丁です。糸を垂らした画面で読んでください');
    this.#polite = true;
    this.#peer.ondatachannel = ({ channel }) => this.#use(channel);
    await this.#peer.setRemoteDescription(expand(hello));
    await this.#peer.setLocalDescription();
    return this.#gathered();
  }

  async #offer() {
    try { this.#offering = true; await this.#peer.setLocalDescription(); this.#send({ description: this.#peer.localDescription!.toJSON() }); } finally { this.#offering = false; }
  }
  // 両方が同時に話し始めても、つかんだ側が譲るので、もつれない
  async #read(data: string) {
    const mail = JSON.parse(data) as Mail;
    if ('text' in mail && typeof mail.text === 'string') this.#tell({ type: 'text', text: mail.text.slice(0, LONG) });
    else if ('ink' in mail) { const ink = readInk(mail.ink); if (ink) this.#tell({ type: 'ink', ink }); }
    else if ('pull' in mail) this.#tell({ type: 'pull' });
    else if ('quiet' in mail) this.#tell({ type: 'quiet' });
    else if ('description' in mail) {
      const clash = mail.description.type === 'offer' && (this.#offering || this.#peer.signalingState !== 'stable');
      this.#ignored = !this.#polite && clash;
      if (this.#ignored) return;
      await this.#peer.setRemoteDescription(mail.description);
      if (mail.description.type === 'offer') { await this.#peer.setLocalDescription(); this.#send({ description: this.#peer.localDescription!.toJSON() }); }
    } else if ('candidate' in mail) try { await this.#peer.addIceCandidate(mail.candidate); } catch (error) { if (!this.#ignored) throw error; }
  }

  say(text: string) { this.#send({ text: text.slice(0, LONG) }); }
  draw(ink: Ink) { this.#send({ ink }); }
  pull() { this.#send({ pull: true }); }
  speak(stream: MediaStream) { for (const track of stream.getAudioTracks()) this.#voices.push(this.#peer.addTrack(track, stream)); }
  hush() { for (const sender of this.#voices.splice(0)) { sender.track?.stop(); this.#peer.removeTrack(sender); } this.#send({ quiet: true }); }
  cut() { this.#end(); }
}
