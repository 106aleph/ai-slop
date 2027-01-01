import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, type ThreeEvent, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import { BoxGeometry, CanvasTexture, Color, type InstancedMesh, Object3D, Vector3 } from 'three';
import { KINDS, SIZE, type Building, type City } from './plan.ts';

interface Props { city: City; picked: Building | null; kind: number | null; night: boolean; onPick(building: Building | null): void }

/** 夜の壁。窓の点は並べず、通りの明かりが足もとから届いて、上へなめらかに消える */
function streetlight(): CanvasTexture {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 128 });
  const pen = canvas.getContext('2d')!;
  const fade = pen.createLinearGradient(0, 128, 0, 0);
  for (const [stop, light] of [[0, 170], [0.25, 80], [0.6, 24], [1, 10]] as const) fade.addColorStop(stop, `rgb(${light} ${light} ${light})`);
  pen.fillStyle = fade;
  pen.fillRect(0, 0, 1, 128);
  return new CanvasTexture(canvas);
}
/** 1 辺が 1 の箱。屋根には、壁のいちばん上の暗さを使う */
function tower(): BoxGeometry {
  const box = new BoxGeometry();
  const uv = box.getAttribute('uv');
  for (let i = 8; i < 12; i++) uv.setXY(i, 0.5, 1);
  return box;
}

function Buildings({ city: { buildings }, picked, kind, night, onPick }: Props) {
  const lights = useMemo(streetlight, []);
  const shape = useMemo(tower, []);
  const mesh = useRef<InstancedMesh>(null);
  const [hovered, setHovered] = useState(-1);
  const invalidate = useThree((state) => state.invalidate);

  useLayoutEffect(() => {
    const box = new Object3D();
    buildings.forEach(({ x, z, width, depth, height }, i) => {
      box.position.set(x, height / 2 + 0.3, z);
      box.scale.set(width, height, depth);
      box.updateMatrix();
      mesh.current!.setMatrixAt(i, box.matrix);
    });
    mesh.current!.instanceMatrix.needsUpdate = true;
    mesh.current!.computeBoundingSphere();
    invalidate();
  }, [buildings, invalidate]);

  useLayoutEffect(() => {
    const faded = new Color('#9fb3bd');
    buildings.forEach((building, i) => {
      const color = new Color(KINDS[building.kind]!.color);
      if (kind !== null && kind !== building.kind) color.lerp(faded, 0.88);
      if (building.path === picked?.path) color.set('#111111');
      else if (i === hovered) color.lerp(new Color('#ffffff'), 0.45);
      mesh.current!.setColorAt(i, color);
    });
    mesh.current!.instanceColor!.needsUpdate = true;
    invalidate();
  }, [buildings, picked, kind, hovered, invalidate]);

  const at = (event: ThreeEvent<PointerEvent | MouseEvent>) => { event.stopPropagation(); return event.instanceId ?? -1; };
  return (
    <instancedMesh
      ref={mesh} args={[shape, undefined, buildings.length]} castShadow receiveShadow
      onPointerMove={(event) => { setHovered(at(event)); document.body.style.cursor = 'pointer'; }}
      onPointerOut={() => { setHovered(-1); document.body.style.cursor = ''; }}
      // 回している途中で指を離しただけなら、選ばない
      onClick={(event) => { const i = at(event); if (event.delta <= 4) onPick(buildings[i] ?? null); }}
    >
      <meshStandardMaterial key={String(night)} roughness={0.85} {...(night ? { emissive: '#ffb765', emissiveMap: lights, emissiveIntensity: 0.55 } : {})} />
    </instancedMesh>
  );
}

/** はじめは街の全体が入る距離から見る。建物を選んだら、向きと距離はそのままで、そこを中心にする。 */
function Gaze({ picked }: { picked: Building | null }) {
  const { camera, controls, invalidate, size } = useThree();
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (placed.current || !size.width) return;
    placed.current = true;
    camera.position.set(0.52, 0.62, 0.78).normalize().multiplyScalar(Math.min(330, 186 * Math.max(1, 1.25 / (size.width / size.height))));
    camera.lookAt(0, 0, 0);
    invalidate();
  }, [camera, size, invalidate]);
  useLayoutEffect(() => {
    if (!picked || !controls) return;
    const orbit = controls as unknown as { target: Vector3; update(): void };
    const move = new Vector3(picked.x, picked.height / 2, picked.z).sub(orbit.target);
    orbit.target.add(move);
    camera.position.add(move);
    orbit.update();
    invalidate();
  }, [picked, controls, camera, invalidate]);
  return null;
}

export function Scene(props: Props) {
  const { blocks } = props.city;
  const streets = useMemo(() => blocks.filter(({ level }) => level === 1), [blocks]);
  const { picked, night } = props;
  return (
    <Canvas shadows="percentage" frameloop="demand" dpr={[1, 2]} camera={{ fov: 38, near: 1, far: 900 }} onPointerMissed={() => props.onPick(null)}>
      <color attach="background" args={[night ? '#0b1420' : '#8fc7e8']} />
      <hemisphereLight args={night ? ['#3f5d94', '#0b1420', 1.1] : ['#ffffff', '#7b8f99', 1.5]} />
      <directionalLight position={[60, 90, 25]} intensity={night ? 0.35 : 2.4} color={night ? '#9fb8ff' : '#ffffff'} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-80} shadow-camera-right={80} shadow-camera-top={80} shadow-camera-bottom={-80} shadow-camera-far={260} shadow-normalBias={0.12} />
      <mesh position={[0, -0.6, 0]} receiveShadow><boxGeometry args={[SIZE + 8, 1, SIZE + 8]} /><meshStandardMaterial color="#5f7680" emissive="#e08a3c" emissiveIntensity={night ? 0.38 : 0} /></mesh>
      {blocks.map(({ name, x, z, width, depth, level }) => (
        <mesh key={name} position={[x, 0.02 + level * 0.06, z]} receiveShadow><boxGeometry args={[width, 0.2, depth]} /><meshStandardMaterial color={night ? '#3b4a63' : level % 2 ? '#d8dedf' : '#bcc7ca'} /></mesh>
      ))}
      <Buildings {...props} />
      {streets.map(({ name, x, z, width, depth }) => width * depth > 60 && (
        <Html key={name} position={[x, 1, z + depth / 2]} center className="label" zIndexRange={[5, 0]}>{name}</Html>
      ))}
      {picked && <Html position={[picked.x, picked.height + 2.5, picked.z]} center className="label picked" zIndexRange={[20, 10]}>{picked.path.split('/').at(-1)}</Html>}
      <OrbitControls makeDefault enableDamping={false} maxPolarAngle={Math.PI / 2.15} minDistance={18} maxDistance={360} />
      <Gaze picked={picked} />
    </Canvas>
  );
}
