// 卓を 3D で見せる。牌の置き場所を決めて、そこへ動かすだけで、進行は知らない。
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, CanvasTexture, Color, DirectionalLight, Euler, type Group, HemisphereLight, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial,
  PointLight, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, ShaderMaterial, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { atlas, cellOf, COLUMNS, ROWS } from './art.ts';
import type { Game, Result } from './game.ts';
import { type Glare, LEAK, SMALL, SPILL } from './glare.ts';
import { MOMENTS, moments, type MomentName } from './moments.ts';
import { acts, type ActName, type Play, type Pose } from './theatre.ts';
import { faceOf, STANDARD, type Rules } from './rules.ts';
import { doraOf, isRed, kindOf, lay, sideOf, topRow, WINDS } from './tiles.ts';

export const W = 1;
export const H = 1.36;
export const D = 0.8;
const GAP = 1.03;
const HALF = 13.4;
const WHITE = new Color(0xffffff);
const DIM = new Color(0x8b8f9c);
const MARK = new Color(0x9fd0ff);
/** 助言が勧める牌 */
const TIP = new Color(0xffcf3a);

const turn = (x: number, y = 0, z = 0) => new Quaternion().setFromEuler(new Euler(x, y, z));
const STAND = turn(0);
export const UP = turn(-Math.PI / 2);
export const DOWN = turn(Math.PI / 2);
export const SIDE = turn(0, Math.PI / 2).multiply(UP);
/** 卓を照らす空と灯り。結果の板の牌（photo.ts）も、同じ光で撮る */
export const daylight = () => {
  const lamp = new DirectionalLight(0xfff3dc, 2.1);
  lamp.position.set(-9, 24, 7);
  return { sky: new HemisphereLight(0xffffff, 0x8fa39b, 1.6), lamp };
};
/** 卓の 4 つの辺。下、右、上、左。3 人のときは、上が空く */
const SEATS = [0, 1, 2, 3].map((seat) => turn(0, (seat * Math.PI) / 2));

/** 牌の形を 136 個分まとめて描く。手に持っている分は、影を落とさない別の組にする */
export class Tiles {
  body: InstancedMesh;
  face: InstancedMesh;
  constructor(scene: Scene, map: CanvasTexture, shadow: boolean) {
    // 白い面と、色の付いた背中を重ねて 1 枚にする
    const part = (depth: number, z: number, color: number) => {
      const shape = new RoundedBoxGeometry(W, H, depth, 3, 0.09);
      shape.translate(0, 0, z);
      const tint = new Color(color);
      const colors = new Float32Array(shape.getAttribute('position').count * 3);
      for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
      shape.setAttribute('color', new BufferAttribute(colors, 3));
      return shape;
    };
    const shape = mergeGeometries([part(0.56, D / 2 - 0.28, 0xfbf6e9), part(0.34, -D / 2 + 0.17, 0xe39a1f)]);
    this.body = new InstancedMesh(shape, new MeshStandardMaterial({ vertexColors: true, roughness: 0.42 }), 136);
    const plane = new PlaneGeometry(W * 0.86, H * 0.88).translate(0, 0, D / 2 + 0.002);
    plane.setAttribute('cell', new InstancedBufferAttribute(new Float32Array(136 * 2), 2));
    const skin = new MeshStandardMaterial({ map, roughness: 0.9 });
    skin.onBeforeCompile = (shader) => {
      shader.vertexShader = `attribute vec2 cell;\n${shader.vertexShader}`.replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = (uv * 0.98 + 0.01 + cell) / vec2(${COLUMNS}.0, ${ROWS}.0);`);
    };
    this.face = new InstancedMesh(plane, skin, 136);
    this.wear(STANDARD);
    for (const mesh of [this.body, this.face]) {
      mesh.frustumCulled = false;
      for (let i = 0; i < 136; i++) mesh.setColorAt(i, WHITE);
      scene.add(mesh);
    }
    this.body.castShadow = shadow;
    this.body.receiveShadow = this.face.receiveShadow = shadow;
  }
  set(tile: number, matrix: Matrix4) { this.body.setMatrixAt(tile, matrix); this.face.setMatrixAt(tile, matrix); }
  /** 牌に絵を貼る。赤なしなら、赤い 5 も、ただの 5 になる */
  wear(rules: Rules) {
    const cells = this.face.geometry.getAttribute('cell');
    for (let tile = 0; tile < 136; tile++) { const cell = cellOf(faceOf(tile, rules)); cells.setXY(tile, cell % COLUMNS, ROWS - 1 - Math.floor(cell / COLUMNS)); }
    cells.needsUpdate = true;
  }
  show(on: boolean) { this.body.visible = this.face.visible = on; }
  paint(tile: number, color: Color) { this.body.setColorAt(tile, color); this.face.setColorAt(tile, color); }
  done() { for (const mesh of [this.body, this.face]) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; } }
}

/** ドラの表に重ねる光。金のふちはいつも付けて、虹の帯ときらめきは、ときどき走らせる */
const SWEEP = 2.8; // 何秒ごとに走るか
const SHINE = 1.1; // 走っている秒数
function shine(scene: Scene): InstancedMesh<PlaneGeometry, ShaderMaterial> {
  const skin = new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { time: { value: 9 } },
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 at; uniform float time;
      float star(vec2 p, vec2 from, float born) {
        float age = (time - born) / 0.55;
        if (age < 0.0 || age > 1.0) return 0.0;
        vec2 d = abs(p - from) * vec2(1.0, 1.36) / (0.5 * sin(age * 3.1416) + 0.001);
        return clamp(1.0 - (sqrt(d.x) + sqrt(d.y)), 0.0, 1.0) * 2.0;
      }
      void main() {
        vec2 side = min(at, 1.0 - at) * vec2(1.0, 1.36);
        float rim = 1.0 - smoothstep(0.035, 0.1, min(side.x, side.y));
        float way = at.x + at.y * 0.7 - time * 2.4 + 0.45;
        float band = exp(-way * way * 13.0);
        vec3 rainbow = 0.55 + 0.45 * cos(6.2832 * (way * 1.3 + vec3(0.0, 0.33, 0.67)));
        float twinkle = min(1.0, star(at, vec2(0.8, 0.84), 0.25) + star(at, vec2(0.2, 0.2), 0.5) + star(at, vec2(0.76, 0.3), 0.55));
        vec3 color = mix(mix(vec3(1.0, 0.62, 0.02), rainbow, band), vec3(1.0, 0.72, 0.0), twinkle);
        gl_FragColor = vec4(color, max(max(rim * 0.95, band * 0.8), twinkle));
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new InstancedMesh(new PlaneGeometry(W * 0.9, H * 0.92).translate(0, 0, D / 2 + 0.006), skin, 136);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  scene.add(mesh);
  return mesh;
}

export interface Spot { tile: number; x: number; y: number; width: number; height: number }

/** だれから、だれへ、何点か */
export interface Payment { from: number | null; to: number; points: number }
/** 途中の演出の、だれの、どの牌か */
export interface Cue { seat?: number; marks?: readonly number[]; n?: number; color?: number; /** 同時にロンした人の席と色 */ rivals?: readonly { seat: number; color: number }[]; /** 点の動き。from が null なら、供託 */ flows?: readonly Payment[]; /** 長さ（秒）。なければ、いつもの長さ */ life?: number; speed?: () => number }

export class Table {
  readonly art = atlas();
  /** 自分の手牌が、画面のどこにあるか */
  spots: Spot[] = [];
  lifted = -1;
  /** 助言が勧める牌。色を変えて、少し浮かせる */
  tip = -1;
  hovered = -1;
  dimmed = new Set<number>();
  /** 牌譜のとき、ほかの人の手も開ける */
  peek = false;
  #spare = 0;
  /** 手牌の上に空けておく高さ。牌譜のボタンを置く */
  set spare(spare: number) { this.#spare = spare; this.#fit(); this.show(this.#game, this.#result, true); }
  #renderer: WebGLRenderer;
  #scene = new Scene();
  #camera = new PerspectiveCamera(34, 1, 0.5, 200);
  #table: Tiles;
  #hand: Tiles;
  /** 演出で使う、牌の写し */
  #copies: Tiles;
  #shine: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  /** 光らせる牌。見えているドラだけ */
  #dora = new Set<number>();
  #now: Pose[] = [];
  #goal: Pose[] = [];
  #sticks: Mesh[] = [];
  #panel = document.createElement('canvas');
  #paper: CanvasTexture;
  #host: HTMLElement;
  /** 牌に貼ってある絵の、もとになったルール */
  #worn = STANDARD;
  #still: boolean;
  /** 卓の中で流している演出。終わったら null */
  #act: { name: ActName; play: Play; t: number; start: { position: Vector3; quaternion: Quaternion }; from: Pose | null } | null = null;
  #acts = acts();
  /** 対局の途中の、短い演出。カメラを動かさないので、いくつか重なってもよい */
  #moments = moments();
  #live: { name: MomentName; cue: Cue; flock: number[]; t: number }[] = [];
  /** 最後に見せた、あがり牌の姿。続けて次の演出を流すとき、ここから始める */
  #seen: Pose | null = null;
  /** 描くのが間に合わなかったコマの数。続いたら、演出のあいだだけ、細かさを落とす */
  #slow = 0;
  #eye = new PerspectiveCamera();
  #lights = [new PointLight(0xffffff, 0, 40, 1.6), new PointLight(0xffffff, 0, 40, 1.6)];
  #light = daylight();
  #sky = this.#light.sky;
  #lamp = this.#light.lamp;
  /** 演出の光を、卓の外まであふれさせる。動きを減らす設定では、渡さない */
  glare: Glare | null = null;
  #busy = true;
  #last = 0;
  #game: Game | null = null;
  #result: Result | null = null;
  onMove: () => void = () => {};

  constructor(host: HTMLElement, still: boolean) {
    this.#host = host;
    this.#still = still;
    this.#renderer = new WebGLRenderer({ antialias: true });
    this.#renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.#renderer.shadowMap.enabled = true;
    this.#renderer.shadowMap.type = PCFSoftShadowMap;
    host.append(this.#renderer.domElement);
    this.#scene.background = new Color(0x10202c);

    const cloth = new Mesh(new BoxGeometry(HALF * 2, 0.6, HALF * 2), new MeshStandardMaterial({ color: 0x1b6b57, roughness: 0.95 }));
    cloth.position.y = -0.3;
    cloth.receiveShadow = true;
    this.#scene.add(cloth);
    const wood = new MeshStandardMaterial({ color: 0x6b3d22, roughness: 0.6 });
    for (const seat of SEATS) {
      const rail = new Mesh(new RoundedBoxGeometry(HALF * 2 + 1.6, 1.1, 0.8, 2, 0.2), wood);
      rail.position.set(0, -0.2, HALF + 0.4).applyQuaternion(seat);
      rail.quaternion.copy(seat);
      rail.castShadow = rail.receiveShadow = true;
      this.#scene.add(rail);
      const stick = new Mesh(new RoundedBoxGeometry(3.6, 0.14, 0.26, 2, 0.06), new MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }));
      const spot = new Mesh(new BoxGeometry(0.2, 0.02, 0.2), new MeshStandardMaterial({ color: 0xd42a1e }));
      spot.position.y = 0.07;
      stick.add(spot);
      stick.position.set(0, 0.1, 2.85).applyQuaternion(seat);
      stick.quaternion.copy(seat);
      stick.castShadow = true;
      stick.visible = false;
      this.#sticks.push(stick);
      this.#scene.add(stick);
    }
    this.#panel.width = this.#panel.height = 768;
    this.#paper = new CanvasTexture(this.#panel);
    this.#paper.colorSpace = SRGBColorSpace;
    this.#paper.anisotropy = 8;
    const center = new Mesh(new PlaneGeometry(5.2, 5.2), new MeshStandardMaterial({ map: this.#paper, roughness: 0.7 }));
    center.rotation.x = -Math.PI / 2;
    center.position.y = 0.02;
    center.receiveShadow = true;
    this.#scene.add(center);

    // 灯りの数が変わると、絵の部品を作り直して止まるので、演出の灯りも、消したまま置いておく
    this.#scene.add(this.#sky, ...this.#lights);
    const lamp = this.#lamp;
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(2048, 2048);
    Object.assign(lamp.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 5, far: 50 });
    lamp.shadow.bias = -0.0008;
    lamp.shadow.normalBias = 0.03;
    this.#scene.add(lamp);

    const map = new CanvasTexture(this.art);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 8;
    this.#table = new Tiles(this.#scene, map, true);
    this.#hand = new Tiles(this.#scene, map, false);
    this.#copies = new Tiles(this.#scene, map, false);
    this.#shine = shine(this.#scene);
    for (let i = 0; i < 136; i++) this.#now.push({ at: new Vector3(0, -3, 0), turn: new Quaternion(), size: 0, held: false });
    new ResizeObserver(() => { this.#fit(); this.show(this.#game, this.#result, true); }).observe(host);
    this.#fit();
    requestAnimationFrame((time) => this.#draw(time));
    // 演出の部品を、先に準備しておく。初めて流すときに、止まって見えないように
    for (const [i, { props }] of [...Object.values(this.#moments), ...Object.values(this.#acts)].entries()) setTimeout(() => this.#renderer.compile(props, this.#camera, this.#scene), 1500 + i * 150);
  }

  /** 卓の全体が、手牌の上に収まる場所までカメラを引く */
  #fit() {
    const { clientWidth: width, clientHeight: height } = this.#host;
    if (!width || !height) return;
    this.#renderer.setSize(width, height);
    this.#camera.aspect = width / height;
    this.#camera.updateProjectionMatrix();
    const floor = -1 + (2 * (this.#handTop() + 14)) / height;
    const roof = 1 - 12 / height;
    const pitch = width < height ? 1.3 : 0.92;
    const edge = HALF + 0.9;
    const corners = [-1, 1].flatMap((x) => [-edge, edge - 1.6].map((z) => new Vector3(x * edge, 0, z)));
    const place = (far: number, z: number) => {
      this.#camera.position.set(0, Math.sin(pitch) * far, z + Math.cos(pitch) * far);
      this.#camera.lookAt(0, 0, z);
      this.#camera.updateMatrixWorld();
      const seen = corners.map((corner) => corner.clone().project(this.#camera));
      return { side: Math.max(...seen.map(({ x }) => Math.abs(x))), top: Math.max(...seen.map(({ y }) => y)), low: Math.min(...seen.map(({ y }) => y)) };
    };
    let z = 0;
    let far = 60;
    for (let lap = 0; lap < 30; lap++) {
      let [near, wide] = [15, 160];
      for (let i = 0; i < 24; i++) { far = (near + wide) / 2; const { side, top, low } = place(far, z); if (side > 1 || top - low > roof - floor) near = far; else wide = far; }
      const { top, low } = place(far, z);
      z -= ((top + low) / 2 - (roof + floor) / 2) * far * 0.3;
    }
    place(far, z);
    this.#busy = true;
  }

  /** 手牌の 1 枚の幅。狭い画面では 2 段にする */
  #handSize() {
    const { clientWidth: width, clientHeight: height } = this.#host;
    const double = width < 620;
    return { double, wide: Math.min(double ? 48 : 62, (width - 20) / (double ? 7.6 : 15), height * 0.1) };
  }
  #handTop() { const { double, wide } = this.#handSize(); return wide * 1.4 * (double ? 2 : 1) + 18 + this.#spare; }

  /** その席が、卓のどの辺か */
  #side(seat: number) { return sideOf(0, seat, this.#game?.seats ?? 4); }
  /** 山の i 番目の場所。サイコロの目だけ右から数えた所で分けて、上から見て時計回りに取っていく */
  #slot(game: Game, i: number): [seat: number, x: number, y: number, z: number] {
    const dice = game.dice[0] + game.dice[1];
    // 1 辺に積む列の数。3 人のときは 108 枚なので、14 列と 13 列を向かい合わせにする
    const rows = game.seats === 3 ? [14, 13, 14, 13] : [17, 17, 17, 17];
    let side = (this.#side(game.dealer) + dice - 1) % 4;
    let stack = dice + (i >> 1);
    while (stack >= rows[side]!) { stack -= rows[side]!; side = (side + 3) % 4; }
    return [side, -6.7 + ((17 - rows[side]!) / 2 + rows[side]! - 1 - stack) * GAP, i % 2 ? D / 2 : D * 1.5 + 0.01, 8];
  }
  /** 全自動卓のように、牌を卓の中へ落として、積んだ山をせり上げる。動きを減らす設定なら、何もしない */
  async wash(game: Game, wait: (ms: number) => Promise<unknown>) {
    this.#game = game;
    if (this.#still) return;
    const pose = (at: Vector3, way: Quaternion): Pose => ({ at, turn: way, size: 1, held: false });
    if (this.#goal.length) {
      for (const stick of this.#sticks) stick.visible = false;
      this.#goal = this.#now.map(({ at }) => pose(new Vector3(at.x * 0.25, -3, Math.min(at.z, 8) * 0.25), DOWN));
      this.#busy = true;
      await wait(450);
    }
    for (const [i, tile] of game.wall.entries()) {
      const [seat, x, y, z] = this.#slot(game, i);
      const way = SEATS[seat]!.clone().multiply(DOWN);
      this.#now[tile] = pose(new Vector3(x, y - 2.6, z).applyQuaternion(SEATS[seat]!), way);
      this.#goal[tile] = pose(new Vector3(x, y, z).applyQuaternion(SEATS[seat]!), way);
      this.#table.paint(tile, WHITE);
    }
    this.#busy = true;
    await wait(700);
  }

  /** 2 枚の居場所を入れ替える。遠くの卓で、伏せてあった牌の中身がわかったとき、そこから動き出すように */
  swap(a: number, b: number) {
    for (const poses of [this.#now, this.#goal]) if (poses[a] && poses[b]) [poses[a], poses[b]] = [poses[b]!, poses[a]!];
  }

  show(game: Game | null, result: Result | null = null, jump = false) {
    this.#game = game;
    this.#result = result;
    this.#busy = true;
    if (!game?.players.length) return;
    if (game.rules !== this.#worn) for (const tiles of [this.#table, this.#hand, this.#copies]) tiles.wear(this.#worn = game.rules);
    const goal: Pose[] = [];
    const put = (side: number, tile: number, x: number, y: number, z: number, way: Quaternion) => {
      goal[tile] = { at: new Vector3(x, y, z).applyQuaternion(SEATS[side]!), turn: SEATS[side]!.clone().multiply(way), size: 1, held: false };
    };

    // 山。2 段を 4 つの辺に
    const gone = new Set(game.spent);
    const marks = new Set(game.indicators);
    for (let i = 0; i < game.size; i++) {
      if (i < game.next || gone.has(i)) continue;
      const [side, x, y, z] = this.#slot(game, i);
      put(side, game.wall[i]!, x, y, z, marks.has(game.wall[i]!) ? UP : DOWN);
    }

    for (const [seat, player] of game.players.entries()) {
      const place = this.#side(seat);
      // 河。6 枚で折り返し、3 段目はそのまま伸ばす。立直の牌が鳴かれたら、次に切った牌を横にする
      let side = false;
      let x = -2.6;
      let row = 0;
      let inRow = 0;
      for (const { tile, riichi, called } of player.river) {
        side ||= riichi;
        if (called) continue;
        if (inRow === 6 && row < 2) { row++; inRow = 0; x = -2.6; }
        const wide = side ? H : W;
        put(place, tile, x + (wide - W) / 2, D / 2, 3.75 + row * (H + 0.06), side ? SIDE : UP);
        side = false;
        x += wide + 0.03;
        inRow++;
      }
      // 抜いた北は、右の手前に
      for (const [i, tile] of player.norths.entries()) put(place, tile, HALF - 1.4 - i * (W + 0.02), D / 2, 12.1, UP);
      // 鳴いた牌は、右の端から左へ
      let right = HALF - 0.9;
      for (const meld of player.melds) {
        const { type, called } = meld;
        const { row: order, added } = lay(meld, seat, game.seats);
        let side = 0;
        for (const tile of [...order].reverse()) {
          const wide = tile === called ? H : W;
          const back = type === 'ankan' && (tile === order[0] || tile === order[3]);
          put(place, tile, right - wide / 2, D / 2, 10.5 + (tile === called ? (H - W) / 2 : 0), tile === called ? SIDE : back ? DOWN : UP);
          if (tile === called) side = right - wide / 2;
          right -= wide + 0.02;
        }
        if (added >= 0) put(place, added, side, D / 2, 10.5 + (H - W) / 2 - W - 0.02, SIDE);
        right -= 0.2;
      }
      const winner = result?.winners.find((one) => one.player === seat);
      const open = Boolean(winner || result?.tenpai[seat] || this.peek);
      if (seat === 0) { this.#hold(goal, player.hand, player.drawn); continue; }
      const line = player.drawn === null ? player.hand : [...player.hand, player.drawn];
      for (const [i, tile] of line.entries()) put(place, tile, -6.6 + i * GAP + (tile === player.drawn ? 0.4 : 0), open ? D / 2 : H / 2, 10.5, open ? UP : STAND);
    }
    // あがり牌。卓の牌は、大きくせずに少しだけ浮かせ、手の中の牌は上へずらす。どちらも金色
    const proofs = new Set(result?.winners.map(({ tile }) => tile));
    for (const tile of proofs) {
      const pose = goal[tile] ?? (this.#now[tile] && { ...this.#now[tile]!, at: this.#now[tile]!.at.clone(), turn: this.#now[tile]!.turn.clone() });
      if (!pose) continue;
      if (pose.held) pose.at.add(new Vector3(0, pose.size * 0.3, 0).applyQuaternion(this.#camera.quaternion));
      else pose.at.y += 0.2;
      goal[tile] = pose;
    }
    this.#goal = goal;
    for (let i = 0; i < 136; i++) {
      // 行き先のない牌（あがり牌など）は、今の場所に残す
      const to = goal[i] ?? this.#now[i]!;
      this.#goal[i] = to;
      const color = i === this.tip || proofs.has(i) ? TIP : this.dimmed.has(i) ? DIM : this.hovered >= 0 && i >> 2 === this.hovered >> 2 && to.size && this.#open(i) ? MARK : WHITE;
      this.#table.paint(i, color);
      this.#hand.paint(i, color);
      if (jump || this.#still) this.#now[i] = { at: to.at.clone(), turn: to.turn.clone(), size: to.size, held: to.held };
    }
    // ほかの人の手や山の中のドラは、光らせない。あがったり流局したりして開いた手は、光らせる
    const kinds = new Set(game.indicators.map((tile) => doraOf(kindOf(tile), game.seats)));
    const norths = new Set(game.players.flatMap((player) => player.norths));
    const opened = new Set(game.players.flatMap(({ hand, drawn }, seat) => result?.tenpai[seat] || result?.winners.some(({ player }) => player === seat) ? [...hand, drawn ?? -1] : []));
    this.#dora.clear();
    for (let i = 0; i < 136; i++) if ((isRed(faceOf(i, game.rules)) || norths.has(i) || kinds.has(kindOf(i))) && !game.indicators.includes(i) && (opened.has(i) || this.#open(i))) this.#dora.add(i);
    for (const stick of this.#sticks) stick.visible = false;
    for (const [seat, { riichi }] of game.players.entries()) this.#sticks[this.#side(seat)]!.visible = riichi > 0;
    this.#write(game);
    this.onMove();
  }
  /** 自分に見えている牌か */
  #open(tile: number) { const game = this.#game!; return game.players[0]!.hand.includes(tile) || game.players[0]!.drawn === tile || game.indicators.includes(tile) || game.players.some(({ river, melds, norths }) => river.some((one) => one.tile === tile) || norths.includes(tile) || melds.some(({ tiles }) => tiles.includes(tile))); }

  /** 自分の手牌は、画面の下にくっつけて大きく見せる */
  #hold(goal: Pose[], hand: number[], drawn: number | null) {
    const { clientWidth: width, clientHeight: height } = this.#host;
    const { double, wide } = this.#handSize();
    const tall = wide * H;
    const far = 9;
    const unit = (2 * far * Math.tan((this.#camera.fov * Math.PI) / 360)) / height;
    const axis = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(this.#camera.quaternion);
    const [right, up, ahead] = [axis(1, 0, 0), axis(0, 1, 0), axis(0, 0, -1)];
    const way = this.#camera.quaternion.clone().multiply(turn(-0.16));
    const all = drawn === null ? hand : [...hand, drawn];
    // 切るたびに寄せ直すと牌が揺れるので、いつもツモ牌まである幅で場所を決める。面子の数が変わるまで、段の分け方も変えない
    const first = double ? topRow(all.length) : all.length;
    const start = (width - (double ? 7 : 14) * (wide + 2)) / 2 - (double ? wide * 0.15 : wide * 0.3);
    this.spots = all.map((tile, i) => {
      const row = i < first ? 0 : 1;
      const column = row ? i - first : i;
      const extra = tile === drawn ? wide * 0.35 : 0;
      const x = Math.max(4, start) + column * (wide + 2) + wide / 2 + extra;
      const lift = tile === this.lifted ? wide * 0.3 : tile === this.tip ? wide * 0.16 : 0;
      const y = height - 12 - tall / 2 - (double && !row ? tall * 1.06 : 0) - lift;
      goal[tile] = {
        at: this.#camera.position.clone().addScaledVector(ahead, far).addScaledVector(right, (x - width / 2) * unit).addScaledVector(up, (height / 2 - y) * unit),
        turn: way.clone(), size: wide * unit, held: true,
      };
      return { tile, x: x - wide / 2, y: y - tall / 2 + lift, width: wide, height: tall };
    });
  }

  #write(game: Game) {
    const pen = this.#panel.getContext('2d')!;
    pen.fillStyle = '#0d2a33';
    pen.fillRect(0, 0, 768, 768);
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    const font = (size: number) => { pen.font = `800 ${size}px "BIZ UDPGothic", "Hiragino Sans", "Yu Gothic", "Noto Sans CJK JP", sans-serif`; };
    pen.fillStyle = '#ffffff';
    font(96);
    pen.fillText(`${WINDS[game.roundWind]}${game.kyoku}局`, 384, 338);
    font(50);
    pen.fillStyle = '#b9d6dd';
    pen.fillText(`${game.honba} 本場　残り ${Math.max(0, game.left)}`, 384, 434);
    for (let seat = 0; seat < game.seats; seat++) {
      pen.save();
      pen.translate(384, 384);
      pen.rotate((-this.#side(seat) * Math.PI) / 2);
      if (game.current === seat && !this.#result) { pen.fillStyle = '#e8a11d'; pen.fillRect(-250, 246, 500, 112); }
      pen.fillStyle = game.current === seat && !this.#result ? '#0d2a33' : seat === game.dealer ? '#ff8f7d' : '#ffffff';
      font(78);
      pen.fillText(`${WINDS[game.windOf(seat)]} ${game.scores[seat]!.toLocaleString()}`, 0, 306);
      pen.restore();
    }
    this.#paper.needsUpdate = true;
  }

  /** その席の前が、画面のどこか。掛け声を出す場所に使う */
  front(seat: number, far = 6.2): { x: number; y: number } {
    const point = new Vector3(0, 1, far).applyQuaternion(SEATS[this.#side(seat)]!).project(this.#camera);
    return { x: ((point.x + 1) / 2) * this.#host.clientWidth, y: ((1 - point.y) / 2) * this.#host.clientHeight };
  }

  /**
   * 卓の中で、演出を流す。hold なら、終わっても次の演出までそのまま待つ。
   * 返す関数を呼ぶと、途中でも止まって、牌もカメラも、元に戻る
   */
  perform(name: ActName, play: Play): () => void {
    this.hush();
    const old = this.#act;
    const { position, quaternion } = old ? this.#eye : this.#camera;
    if (old) this.#finish(true);
    const mine = this.#act = { name, play, t: 0, start: { position: position.clone(), quaternion: quaternion.clone() }, from: old && this.#seen };
    this.#spread(this.#acts[name].props);
    // 金色の印は、灯りの色をくすませるので、演出のあいだは外す
    this.#table.paint(play.hero, WHITE);
    this.#hand.paint(play.hero, WHITE);
    this.#busy = true;
    return () => { if (this.#act === mine) this.#finish(); };
  }
  /** 対局の途中の演出を流す。待たせない。あがりの演出が始まったら、消える */
  moment(name: MomentName, cue: Cue = {}) {
    const game = this.#game;
    if (this.#act) return;
    const river = (seat: number) => game?.players[seat]?.river.filter(({ called }) => !called).map(({ tile }) => tile) ?? [];
    const me = game?.players[0];
    const flock = !game || !me ? [] : name === '聴牌' ? [...me.hand, ...me.drawn === null ? [] : [me.drawn]]
      : name === '流し満貫' ? river(cue.seat ?? 0) : name === '流局' || name === '途中流局' ? game.players.flatMap((_, seat) => river(seat)) : [];
    // 供託の点棒は、あがった人のところへ飛んでいく
    if (cue.flows?.some(({ from }) => from === null)) for (const stick of this.#sticks) stick.visible = false;
    this.#live = this.#live.filter((one) => one.name !== name);
    this.#live.push({ name, cue, flock, t: 0 });
    this.#spread(this.#moments[name].props);
    this.#busy = true;
  }
  /** 途中の演出を、全部消す */
  hush() {
    if (!this.#live.length) return;
    for (const { name } of this.#live) this.#scene.remove(this.#moments[name].props);
    this.#live = [];
    this.#calm();
  }
  /** 灯りを、ふだんに戻す */
  #calm() {
    for (const light of this.#lights) light.intensity = 0;
    [this.#sky.intensity, this.#lamp.intensity] = [1.6, 2.1];
    this.#busy = true;
  }
  /** next は、すぐ次の演出が続くとき */
  #finish(next = false) {
    const old = this.#act;
    if (!old) return;
    this.#act = null;
    this.#scene.remove(this.#acts[old.name].props);
    if (next) return;
    this.#table.paint(old.play.hero, TIP);
    this.#hand.paint(old.play.hero, TIP);
    this.#calm();
    if (this.#slow >= 8) this.#sharp(2);
    this.#slow = 0;
  }
  /** 画面の細かさ */
  #sharp(most: number) { this.#renderer.setPixelRatio(Math.min(most, devicePixelRatio)); }

  /** 演出の部品を、卓に置く。光るものだけは、あふれる光の絵にも写す */
  #spread(props: Group) {
    props.traverse((one) => { const skin = (one as Mesh).material; if (skin instanceof ShaderMaterial && skin.blending === AdditiveBlending) one.layers.enable(1); });
    this.#scene.add(props);
  }
  /** 光るものだけを、画面の隅に小さく描いて、渡す。このあと、本物の絵で上書きする */
  #leak(eye: PerspectiveCamera, props: readonly Group[], tiles: readonly Pose[], hero: number, level: number) {
    if (!this.glare) return;
    const canvas = this.#renderer.domElement;
    const [w, h] = [this.#host.clientWidth, this.#host.clientHeight];
    const ratio = this.#renderer.getPixelRatio();
    const [wide, high] = w > h ? [SMALL, Math.round((SMALL * h) / w)] : [Math.round((SMALL * w) / h), SMALL];
    // 粒の大きさは、画面の点の数で決まるので、絵に合わせて縮める
    const dots = props.flatMap((one) => one.children.flatMap((child) => { const tall = child.visible && ((child as Mesh).material as ShaderMaterial | undefined)?.uniforms?.tall; return tall ? [{ tall, was: tall.value as number }] : []; }));
    for (const { tall, was } of dots) tall.value = was * (high / (h * ratio));
    const back = this.#scene.background;
    this.#scene.background = null;
    eye.layers.set(1);
    this.#renderer.setViewport(0, 0, wide / ratio, high / ratio);
    this.#renderer.render(this.#scene, eye);
    this.#renderer.setViewport(0, 0, w, h);
    eye.layers.set(0);
    this.#scene.background = back;
    for (const { tall, was } of dots) tall.value = was;
    // 光の元は、主役の牌。色は、いちばん色の濃い灯りに合わせる
    const spot = (at: Vector3) => { const p = at.clone().project(eye); return p.z < 1 ? { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h } : { x: w / 2, y: h / 2 }; };
    const tone = { h: 0, s: 0, l: 0 };
    const weight = (lamp: PointLight) => lamp.intensity * (0.1 + lamp.color.getHSL(tone).s);
    const main = this.#lights.reduce((a, b) => weight(b) > weight(a) ? b : a);
    const won = tiles[hero];
    const ink = main.intensity > 1 && main.color.getHSL(tone).s > 0.25 ? main.color.clone().convertLinearToSRGB() : new Color(1, 0.86, 0.55);
    const middle = won && won.size > 0 && won.at.y > -1 ? { ...spot(won.at), r: 0 } : null;
    const from = middle ?? (main.intensity > 1 ? spot(main.position) : { x: w / 2, y: h / 2 });
    if (middle) middle.r = Math.abs(spot(won!.at.clone().add(new Vector3(0, won!.size, 0).applyQuaternion(eye.quaternion))).y - middle.y);
    this.glare.draw({ picture: canvas, from: canvas.height - high, wide, high, x: from.x, y: from.y, color: [ink.r, ink.g, ink.b], tile: middle, level });
  }

  #draw(time: number) {
    requestAnimationFrame((next) => this.#draw(next));
    const dt = Math.min(0.1, Math.max(0, time - this.#last) / 1000);
    this.#last = time;
    // ドラがあれば、光が走るあいだだけ描き直す
    const beat = (time / 1000) % SWEEP;
    const glint = !this.#still && this.#dora.size && beat < SHINE ? beat : 9;
    const clock = this.#shine.material.uniforms.time!;
    // 走り終えたあとにも 1 回描いて、途中の光を残さない
    if (glint < 9 || clock.value < 9) this.#busy = true;
    clock.value = glint;
    if (this.glare?.hot) this.#busy = true;
    else if (!this.#act && !this.#live.length) this.glare?.draw(null);
    // 何も動いていなければ、描き直さない
    if (!this.#busy || !this.#goal.length && !this.#game) { if (!this.#busy) return; }
    const speed = this.#still ? 1 : 1 - Math.exp(-dt * 15);
    let moving = false;
    const matrix = new Matrix4();
    const none = new Matrix4().makeScale(0, 0, 0);
    // 演出のあいだは、牌の写しと、別のカメラを渡す。元の場所は変えないので、終われば戻る
    const show = this.#act;
    let tiles = this.#now;
    let eye = this.#camera;
    let follow: Matrix4 | null = null;
    const copies: Pose[] = show ? this.#now.map((_, i) => ({ at: new Vector3(0, -3, 0), turn: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), i), size: 1, held: false })) : [];
    if (show) {
      moving = true;
      const { play, start, from } = show;
      const act = this.#acts[show.name];
      show.t = Math.min(play.life, show.t + dt * (play.speed?.() ?? 1));
      // 重くて間に合わなければ、細かさを落とす
      if (dt > 0.03 && this.#slow < 8 && ++this.#slow === 8) this.#sharp(1);
      eye = this.#eye.copy(this.#camera);
      tiles = this.#now.map(({ at, turn, size, held }) => ({ at: at.clone(), turn: turn.clone(), size, held }));
      const seat = tiles[play.hero]!;
      tiles[play.hero] = { ...(from ?? seat), at: (from ?? seat).at.clone(), turn: (from ?? seat).turn.clone() };
      act.draw({
        ...play, hand: play.hand ?? [], hold: play.hold ?? false, t: this.#still ? play.life * act.still : show.t, tiles, copies, seat, home: this.#camera, eye, start,
        lights: this.#lights, still: this.#still, tall: this.#host.clientHeight * this.#renderer.getPixelRatio(),
        room: (bright) => { [this.#sky.intensity, this.#lamp.intensity] = [1.6 * bright, 2.1 * bright]; },
      });
      const won = tiles[play.hero]!;
      // 近い灯りで、あがり牌の字が白く飛ばないように、正面に当たる光の強さに上限を付ける
      const face = eye.position.clone().sub(won.at).normalize();
      for (const lamp of this.#lights) {
        const way = lamp.position.clone().sub(won.at);
        const hit = lamp.intensity * Math.max(0, way.clone().normalize().dot(face)) / Math.max(1, way.length()) ** lamp.decay;
        if (hit > 1.1) lamp.intensity *= 1.1 / hit;
      }
      this.#seen = { ...won, at: won.at.clone(), turn: won.turn.clone() };
      eye.updateMatrixWorld();
      // 手牌は、画面にくっついたまま動く
      follow = eye.matrixWorld.clone().multiply(this.#camera.matrixWorldInverse);
    }
    if (!show && this.#live.length) {
      moving = true;
      tiles = this.#now.map(({ at, turn, size, held }) => ({ at: at.clone(), turn: turn.clone(), size, held }));
      for (const light of this.#lights) light.intensity = 0;
      let dim = 1;
      for (const one of this.#live) {
        const { name, cue } = one;
        const life = cue.life ?? MOMENTS[name];
        const act = this.#moments[name];
        one.t += dt * (cue.speed?.() ?? 1);
        const goal = this.#goal.map((pose, i) => pose ?? this.#now[i]!);
        act.draw({
          t: this.#still ? life * act.still : Math.min(life, one.t), life, marks: cue.marks ?? [], flock: one.flock, tiles, goal, way: SEATS[this.#side(cue.seat ?? 0)]!, n: cue.n ?? 1, color: cue.color ?? 0xffffff, rivals: (cue.rivals ?? []).map(({ seat, color }) => ({ way: SEATS[this.#side(seat)]!, color })),
          flows: (cue.flows ?? []).map(({ from, to, points }) => ({ from: from === null ? null : SEATS[this.#side(from)]!, to: SEATS[this.#side(to)]!, points })),
          tall: this.#host.clientHeight * this.#renderer.getPixelRatio(), still: this.#still, lights: this.#lights, room: (bright) => { dim = Math.min(dim, bright); }, home: this.#camera,
        });
        if (one.t >= life) this.#scene.remove(act.props);
      }
      [this.#sky.intensity, this.#lamp.intensity] = [1.6 * dim, 2.1 * dim];
      this.#live = this.#live.filter(({ name, cue, t }) => t < (cue.life ?? MOMENTS[name]));
      if (!this.#live.length) this.#calm();
    }
    const size = new Vector3();
    for (let i = 0; i < 136; i++) {
      const now = this.#now[i]!;
      const to = this.#goal[i] ?? now;
      if (now.at.distanceToSquared(to.at) > 1e-5 || Math.abs(now.size - to.size) > 1e-4 || now.turn.angleTo(to.turn) > 1e-3) {
        moving = true;
        now.at.lerp(to.at, speed);
        now.turn.slerp(to.turn, speed);
        now.size += (to.size - now.size) * speed;
      }
      now.held = to.held;
      const seen = tiles[i]!;
      matrix.compose(seen.at, seen.turn, size.setScalar(seen.size));
      if (seen.held && follow) matrix.premultiply(follow);
      this.#table.set(i, seen.held ? none : matrix);
      this.#hand.set(i, seen.held ? matrix : none);
      this.#shine.setMatrixAt(i, this.#dora.has(i) ? matrix : none);
    }
    this.#table.done();
    this.#hand.done();
    // 卓の下に隠れている写しは、描かない
    const shown = copies.some(({ at }, i) => i !== show?.play.hero && at.y > -1);
    this.#copies.show(shown);
    if (shown) { for (const [i, { at, turn, size: big }] of copies.entries()) this.#copies.set(i, at.y > -1 && i !== show?.play.hero ? matrix.compose(at, turn, size.setScalar(big)) : none); this.#copies.done(); }
    this.#shine.instanceMatrix.needsUpdate = true;
    if (show) this.#leak(eye, [this.#acts[show.name].props], tiles, show.play.hero, SPILL[show.play.tier] ?? 0);
    else if (this.#live.length || this.glare?.hot) {
      const level = Math.max(0, ...this.#live.map(({ name }) => LEAK[name] ?? 0));
      if (level || this.glare?.hot) this.#leak(eye, this.#live.map(({ name }) => this.#moments[name].props), tiles, this.#live[0]?.cue.marks?.[0] ?? -1, level);
    }
    this.#renderer.render(this.#scene, eye);
    this.#busy = moving;
    if (show && show === this.#act && show.t >= show.play.life && !show.play.hold) this.#finish();
  }
}
