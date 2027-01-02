// 結果の板に並べる牌。卓の牌と同じ形、同じ絵、同じ光で、卓に寝かせたところを 1 度だけ撮っておき、切り抜いて使う。
import { CanvasTexture, Matrix4, OrthographicCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import { cellOf, small } from './art.ts';
import { D, DOWN, daylight, H, SIDE, Tiles, UP, W } from './table.ts';
import { isRed } from './tiles.ts';

/** 見下ろす角度。手前の厚みが見えて、絵も読める */
const PITCH = 1.08;
/** 牌の幅 1 の画素数 */
const SCALE = 120;
const ACROSS = 10;
const ROOM = 1.7;
/** 縦、横向き、裏返し */
const WAYS = [UP, SIDE, DOWN];
/** 1 つの向きにつき、絵の種類（37）の分だけ場所を取る。裏は 1 枚で足りる */
const SHOTS = 37 * 2 + 1;

/** 37 種類を、縦と横向きで撮り、裏を 1 枚足す。描く道具は、撮ったらすぐ片付ける */
function shoot(art: HTMLCanvasElement): HTMLCanvasElement {
  const down = Math.ceil(SHOTS / ACROSS);
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  const scene = new Scene();
  const map = new CanvasTexture(art);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const { sky, lamp } = daylight();
  scene.add(sky, lamp);
  const camera = new OrthographicCamera(0, ACROSS * ROOM, 0, -down * ROOM, 1, 100);
  camera.position.set(0, Math.sin(PITCH) * 50, Math.cos(PITCH) * 50);
  camera.lookAt(0, 0, 0);
  const one = new Vector3(1, 1, 1);
  // 同じ牌は 2 度置けないので、縦と、横と裏とを、別の組にする
  const sets = [new Tiles(scene, map, false), new Tiles(scene, map, false)];
  for (const tiles of sets) for (let tile = 0; tile < 136; tile++) tiles.set(tile, new Matrix4().makeScale(0, 0, 0));
  const put = (set: number, tile: number, shot: number, way: number) => {
    const at = new Vector3((shot % ACROSS + 0.5) * ROOM, -(Math.floor(shot / ACROSS) + 0.5) * ROOM, 0).applyQuaternion(camera.quaternion);
    sets[set]!.set(tile, new Matrix4().compose(at, WAYS[way]!, one));
  };
  for (let tile = 0; tile < 136; tile++) if (isRed(tile) || tile % 4 === 1) for (const way of [0, 1]) put(way, tile, way * 37 + cellOf(tile), way);
  put(1, 2, SHOTS - 1, 2);
  for (const tiles of sets) tiles.done();
  const photo = document.createElement('canvas');
  try {
    renderer.setSize(ACROSS * ROOM * SCALE, down * ROOM * SCALE, false);
    renderer.render(scene, camera);
    [photo.width, photo.height] = [renderer.domElement.width, renderer.domElement.height];
    photo.getContext('2d')!.drawImage(renderer.domElement, 0, 0);
  } finally {
    map.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
  return photo;
}

let photo: HTMLCanvasElement | null | undefined;
/** 先に撮っておく。結果を出すときに、止まって見えないように。撮れなければ null */
export function develop(art: HTMLCanvasElement) {
  if (photo === undefined) try { photo = shoot(art); } catch { photo = null; }
  return photo;
}

/** 寝かせた牌 1 枚。下のふちが、牌の手前の角になる */
export function solid(art: HTMLCanvasElement, tile: number, way: 'up' | 'side' | 'back' = 'up'): HTMLCanvasElement {
  const source = develop(art);
  // 描く道具を借りられなかったら、平らな絵で我慢する。結果が出ないよりはいい
  if (!source) return small(art, tile, way === 'side');
  const shot = way === 'back' ? SHOTS - 1 : cellOf(tile) + (way === 'side' ? 37 : 0);
  const [wide, deep] = way === 'side' ? [H, W] : [W, H];
  const tall = deep * Math.sin(PITCH) + D * Math.cos(PITCH);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [Math.round(wide * SCALE), Math.round(tall * SCALE)];
  const [x, y] = [(shot % ACROSS + 0.5) * ROOM, (Math.floor(shot / ACROSS) + 0.5) * ROOM];
  canvas.getContext('2d')!.drawImage(source, Math.round((x - wide / 2) * SCALE), Math.round((y - tall / 2) * SCALE), canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
  canvas.className = way === 'side' ? 'tile solid side' : 'tile solid';
  return canvas;
}
