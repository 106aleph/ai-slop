import jsQR from 'jsqr';
import qrcode from 'qrcode-generator';
import { Line, type News } from './line.ts';
import './style.css';

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const status = (text: string) => { $('status').textContent = text; };
const show = (name: 'idle' | 'hang' | 'talk') => { for (const one of ['idle', 'hang', 'talk']) $(one).hidden = one !== name; };

// 糸: 点ごとに、隣に引かれる力と重さだけを計算する
const N = 26;
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const points = Array.from({ length: N }, (_, i) => ({ x: 162 + (676 * i) / (N - 1), y: 140, speed: 0 }));
let tied = false;
function swing() {
  const before = points.map(({ y }) => y);
  for (const [i, point] of points.entries()) {
    if (i === 0 || (i === N - 1 && tied)) { point.y = 140; point.speed = 0; continue; }
    const pull = (before[i - 1]! + (before[i + 1] ?? before[i - 1]!)) / 2 - point.y;
    point.speed = (point.speed + pull * 0.5 + (tied ? 0.09 : 0.6)) * 0.975;
    point.y += point.speed;
    // 張っていない糸は、床に落ちる
    if (point.y > 250) { point.y = 250; point.speed = 0; }
  }
  $('string').setAttribute('d', `M${points.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`);
}
const shake = (from: 'mine' | 'yours', power: number) => { if (!CALM) for (let i = 1; i < 5; i++) points[from === 'mine' ? i : N - 1 - i]!.speed += power * Math.sin((i * Math.PI) / 5); };
for (let i = 0; i < 300; i++) swing();
const draw = () => { swing(); requestAnimationFrame(draw); };
if (!CALM) requestAnimationFrame(draw);
const tie = (on: boolean) => { tied = on; $('scene').classList.toggle('alone', !on); if (CALM) for (let i = 0; i < 600; i++) swing(); };

let line: Line | null = null;
let link = '';
let camera: MediaStream | null = null;
let voice: MediaStream | null = null;
let waiting: ReturnType<typeof setTimeout> | undefined;

function write(text: string, who: 'mine' | 'yours') {
  const one = document.createElement('li');
  one.className = who;
  one.textContent = text;
  $('said').append(one);
  $('said').scrollTop = $('said').scrollHeight;
  shake(who, 12);
}
function hear(news: News) {
  if (news.type === 'open') { clearTimeout(waiting); closeCamera(); tie(true); show('talk'); status('つながりました。'); window.history.replaceState(null, '', location.pathname); $('words').focus(); }
  else if (news.type === 'text') write(news.text, 'yours');
  else if (news.type === 'pull') { shake('yours', 34); status('相手が糸を引きました。'); navigator.vibrate?.(200); }
  else if (news.type === 'voice') { $<HTMLAudioElement>('ear').srcObject = news.stream; status('相手の声が聞こえます。'); }
  else if (news.type === 'quiet') { $<HTMLAudioElement>('ear').srcObject = null; status('相手が声で話すのをやめました。'); }
  else { hush(); line = null; tie(false); $('said').replaceChildren(); show('idle'); status('糸が切れました。'); }
}
function paper(code: string) {
  link = `${location.origin}${location.pathname}#${code}`;
  const qr = qrcode(0, 'L');
  qr.addData(link);
  qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
  const svg = $('qr').firstElementChild!;
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'つなぐための QR コード');
}
const reason = (error: unknown) => error instanceof Error && /[ぁ-ん]/.test(error.message) ? `${error.message}。` : 'うまくいきませんでした。もう一度試してください。';

$('call').onclick = async () => {
  status('糸を用意しています。');
  try {
    line = new Line(hear);
    paper(await line.call());
    $('t1').textContent = '1. この QR コードを、相手のスマホで読んでもらう';
    $('back').hidden = false;
    show('hang');
    status('相手を待っています。この画面は開いたままにしてください。');
  } catch (error) { line = null; status(reason(error)); }
};
async function meet(code: string) {
  await line!.meet(code);
  closeCamera();
  status('つないでいます。');
  waiting = setTimeout(() => status('つながりません。2 台が同じ Wi-Fi にいるか、確かめてください。'), 15_000);
}
$<HTMLFormElement>('paste').onsubmit = async (event) => {
  event.preventDefault();
  try { await meet($<HTMLInputElement>('code').value); } catch (error) { status(reason(error)); }
};
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(link); status('リンクをコピーしました。'); } catch { status('コピーできませんでした。QR コードを使ってください。'); } };

function closeCamera() {
  for (const track of camera?.getTracks() ?? []) track.stop();
  camera = null;
  $('camera').hidden = true;
  $('scan').textContent = 'カメラで読む';
}
$('scan').onclick = async () => {
  if (camera) { closeCamera(); return; }
  try { camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); } catch { status('カメラを使えませんでした。リンクを貼ってつないでください。'); return; }
  const video = $<HTMLVideoElement>('camera');
  video.srcObject = camera;
  video.hidden = false;
  $('scan').textContent = 'カメラを止める';
  await video.play();
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  const look = async () => {
    if (!camera) return;
    if (video.videoWidth) {
      const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      pen.drawImage(video, 0, 0, canvas.width, canvas.height);
      const found = jsQR(pen.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
      if (found?.data) try { await meet(found.data); return; } catch (error) { status(reason(error)); }
    }
    setTimeout(look, 150);
  };
  void look();
};

$<HTMLFormElement>('send').onsubmit = (event) => {
  event.preventDefault();
  const words = $<HTMLInputElement>('words');
  if (!words.value.trim() || !line) return;
  line.say(words.value);
  write(words.value, 'mine');
  words.value = '';
};
$('pull').onclick = () => { line?.pull(); shake('mine', 34); status('糸を引きました。'); };
function hush() {
  if (!voice) return;
  for (const track of voice.getTracks()) track.stop();
  voice = null;
  line?.hush();
  $('voice').setAttribute('aria-pressed', 'false');
  $('voice').textContent = '声で話す';
}
$('voice').onclick = async () => {
  if (voice) { hush(); status('声で話すのをやめました。'); return; }
  try { voice = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { status('マイクを使えませんでした。'); return; }
  if (!line) { hush(); return; }
  line.speak(voice);
  $('voice').setAttribute('aria-pressed', 'true');
  $('voice').textContent = '声を止める';
  status('あなたの声が届いています。');
};
$('cut').onclick = () => line?.cut();

async function begin() {
  tie(false);
  const code = location.hash.slice(1);
  if (typeof RTCPeerConnection === 'undefined') { status('このブラウザーでは、糸を張れません。'); return; }
  if (code.startsWith('a*')) { show('idle'); status('これは返事の QR コードです。糸を垂らした画面の「カメラで読む」で読んでください。'); return; }
  if (!code) { show('idle'); return; }
  try {
    line = new Line(hear);
    paper(await line.answer(code));
    $('t1').textContent = 'この QR コードを、糸を垂らした人に読んでもらう';
    $('back').hidden = true;
    show('hang');
    status('糸をつかみました。この画面は開いたままにしてください。');
  } catch (error) { line = null; show('idle'); status(reason(error)); }
}
window.addEventListener('hashchange', () => { if (!line) void begin(); });
void begin();
