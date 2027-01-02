// 音の出口。音を鳴らせるようにして、止まったら起こす。音そのものは sound.ts にある。
import Kiln from './kiln.worker.ts?worker&inline';
import { $, on } from './page.ts';
import { Sound } from './sound.ts';

let speaker: Sound | null = null;
/** 今、鳴らせる効果音。止まっているあいだの分は、たまって一度に鳴らないように、捨てる */
export const loud = () => on('sound') && speaker && (speaker.box.state === 'running' || speaker.box.currentTime === 0) ? speaker : null;
export const clack = (strength = 1) => { loud()?.clack(strength); };
/** 曲を流す。null で、すっと消える */
export const song = (level: number | null) => speaker?.song(level);
/** 流れている曲を、全部止める */
export const mute = () => { speaker?.groove(0); speaker?.song(null); };
// 音を切ったら、鳴っている曲も止める
$('sound').onclick = () => { $('sound').setAttribute('aria-pressed', String(!on('sound'))); if (!on('sound')) mute(); };

/** 音は、押した瞬間でないと鳴らせるようにならない */
export const warm = () => { try { speaker ??= new Sound(new AudioContext(), new Kiln()); } catch { /* 音が出せなくても遊べる */ } };
/**
 * 止まった音を、起こす。iPhone と iPad は、ほかのアプリの音、電話、画面の消灯で、ページの音を丸ごと止めて、戻ってきても止めたままにすることがある。
 * 起こしても時計が進まなければ、作り直す。作り直すのは、押したときだけ。押した瞬間でないと、鳴らせるようにならないため
 */
let stuck: { time: number; since: number } | null = null;
function rouse(pressed: boolean) {
  const box = speaker?.box as AudioContext | undefined;
  if (!box || document.hidden) return;
  const now = performance.now();
  if (!stuck || box.currentTime !== stuck.time) stuck = { time: box.currentTime, since: now };
  else if (pressed && now - stuck.since > 1000) {
    [speaker, stuck] = [null, null];
    void box.close().catch(() => { /* もう閉じている */ });
    warm();
    return;
  }
  if (box.state !== 'running') void box.resume().catch(() => { /* 次に押したときに、もう一度 */ });
}
for (const name of ['pointerup', 'click', 'keydown']) document.addEventListener(name, () => rouse(true), { capture: true, passive: true });
document.addEventListener('visibilitychange', () => rouse(false));
for (const name of ['pageshow', 'focus']) window.addEventListener(name, () => rouse(false));
