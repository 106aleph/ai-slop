import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, type ThreeEvent, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import { CanvasTexture, Color, type InstancedMesh, Object3D, RepeatWrapping, Vector3 } from 'three';
import { KINDS, SIZE, type Building, type City } from './plan.ts';

interface Props { city: City; picked: Building | null; kind: number | null; night: boolean; onPick(building: Building | null): void }

/** 窓の明かり。ついている部屋と、消えている部屋がある */
function windows(): CanvasTexture {
  const canvas = document.createElement('canvas');
  const pen = (canvas.width = 64, canvas.height = 128, canvas.getContext('2d')!);
  for (let 手 = -1, x = 0, y = 0, 明 = 0; ; 手++, x = 手 & 3, y = 手 >> 2, 明 = (x * 7 + y * 13 + x * y) % 5) {
    if (手 === 32) break;
    pen.fillStyle = 手 < 0 || 明 > 2 ? '#000' : 明 === 2 ? '#777' : '#fff';
    if (手 < 0) pen.fillRect(0, 0, 64, 128); else pen.fillRect(x * 16 + 4, y * 16 + 4, 8, 7);
  }
  // 使い終わった pen に、できた絵を入れて返す
  return Object.assign(new CanvasTexture(canvas), { wrapS: RepeatWrapping, wrapT: RepeatWrapping });
}

function Buildings({ city: { buildings }, picked, kind, night, onPick }: Props) {
  const lights = useMemo(windows, []);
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
      ref={mesh} args={[undefined, undefined, buildings.length]} castShadow receiveShadow
      onPointerMove={(event) => { setHovered(at(event)); document.body.style.cursor = 'pointer'; }}
      onPointerOut={() => { setHovered(-1); document.body.style.cursor = ''; }}
      // 回している途中で指を離しただけなら、選ばない
      onClick={(event) => { const i = at(event); if (event.delta <= 4) onPick(buildings[i] ?? null); }}
    >
      <boxGeometry />
      <meshStandardMaterial key={String(night)} roughness={0.85} {...(night ? { emissive: '#ffd07a', emissiveMap: lights, emissiveIntensity: 0.9 } : {})} />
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
      <color attach="background" args={[night ? '#0b1420' : '#a9c4d0']} />
      <hemisphereLight args={night ? ['#3f5d94', '#0b1420', 1.1] : ['#ffffff', '#7b8f99', 1.5]} />
      <directionalLight position={[60, 90, 25]} intensity={night ? 0.35 : 2.4} color={night ? '#9fb8ff' : '#ffffff'} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-80} shadow-camera-right={80} shadow-camera-top={80} shadow-camera-bottom={-80} shadow-camera-far={260} shadow-normalBias={0.12} />
      <mesh position={[0, -0.6, 0]} receiveShadow><boxGeometry args={[SIZE + 8, 1, SIZE + 8]} /><meshStandardMaterial color="#5f7680" /></mesh>
      {blocks.map(({ name, x, z, width, depth, level }) => (
        <mesh key={name} position={[x, 0.02 + level * 0.06, z]} receiveShadow><boxGeometry args={[width, 0.2, depth]} /><meshStandardMaterial color={level % 2 ? '#d8dedf' : '#bcc7ca'} /></mesh>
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
