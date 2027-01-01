import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Matrix4,
  Object3D,
  Quaternion,
  Vector3,
  type InstancedMesh,
  type Mesh,
  type MeshStandardMaterial,
} from 'three';
import { lampRooms, roomsSwitchedOn, sceneEmitters } from '../../lighting/lamps';
import { rigFor } from '../../lighting/rig';
import { FrameLoop } from '../../scene/Frame';
import { FurnitureLayer, type FurnitureHandlers } from '../../scene/FurnitureLayer';
import { useDoorLayer } from '../../scene/door-places';
import { useFrameGovernor } from '../../scene/SceneCanvas';
import { ShellMeshes } from '../../scene/ShellMeshes';
import { BONES } from '../hands/mesh';
import { CUBE_SIZE } from '../hands/room';
import { ArCats } from './ar-cats';
import type { ArHomeScene } from './ar-home';
import { HAND_JOINTS, type Point3 } from './hand-joints';

export interface ArFrame {
  view: { projection: ArrayLike<number>; matrix: ArrayLike<number> } | null;
  toHome: number[] | null;
  hand: Point3[] | null;
  pinching: boolean;
  cube: { x: number; y: number; z: number; held: boolean } | null;
  doors: ReadonlyMap<string, number>;
}

export const blankFrame = (): ArFrame => ({
  view: null,
  toHome: null,
  hand: null,
  pinching: false,
  cube: null,
  doors: new Map(),
});

const IDLE: FurnitureHandlers = {
  onSelect: () => {},
  onMoveStart: () => {},
  onMove: () => {},
  onRotateStart: () => {},
  onRotate: () => {},
  onDragEnd: () => {},
};
const NONE_OFF: ReadonlySet<string> = new Set();
const SKIN = '#e0ac8a';
const PINCH = '#ffd76a';
const CUBE = '#4d80d9';
const HELD = '#ffe673';
const JOINT_M = 0.009;
const BONE_M = 0.007;
const UP = new Vector3(0, 1, 0);
const ON_TOP = 10;

function ArRig({ frame }: { frame: ArFrame }) {
  const camera = useThree((state) => state.camera);
  const world = useMemo(() => new Matrix4(), []);
  const pose = useMemo(() => new Matrix4(), []);
  useFrame(() => {
    const { view, toHome } = frame;
    if (!view || !toHome) return;
    world.fromArray(toHome).multiply(pose.fromArray(view.matrix));
    world.decompose(camera.position, camera.quaternion, camera.scale);
    camera.projectionMatrix.fromArray(view.projection);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  });
  return null;
}

function ArHand({ frame }: { frame: ArFrame }) {
  const joints = useRef<InstancedMesh>(null);
  const bones = useRef<InstancedMesh>(null);
  const skin = useRef<MeshStandardMaterial>(null);
  const flesh = useRef<MeshStandardMaterial>(null);
  const at = useMemo(() => new Object3D(), []);
  const from = useMemo(() => new Vector3(), []);
  const to = useMemo(() => new Vector3(), []);
  const turn = useMemo(() => new Quaternion(), []);
  useFrame(() => {
    const hand = frame.toHome ? frame.hand : null;
    for (const mesh of [joints.current, bones.current]) if (mesh) mesh.visible = hand !== null;
    if (!hand || !joints.current || !bones.current) return;
    for (const paint of [skin.current, flesh.current])
      paint?.color.set(frame.pinching ? PINCH : SKIN);
    hand.slice(0, HAND_JOINTS).forEach((joint, index) => {
      at.position.set(joint.x, joint.y, joint.z);
      at.quaternion.identity();
      at.scale.setScalar(1);
      at.updateMatrix();
      joints.current?.setMatrixAt(index, at.matrix);
    });
    BONES.forEach(([a, b], index) => {
      const start = hand[a];
      const end = hand[b];
      if (!start || !end) return;
      from.set(start.x, start.y, start.z);
      to.set(end.x, end.y, end.z);
      const length = from.distanceTo(to);
      at.position.copy(from).add(to).multiplyScalar(0.5);
      at.quaternion.copy(turn.setFromUnitVectors(UP, to.sub(from).normalize()));
      at.scale.set(1, Math.max(length, 1e-4), 1);
      at.updateMatrix();
      bones.current?.setMatrixAt(index, at.matrix);
    });
    joints.current.instanceMatrix.needsUpdate = true;
    bones.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <>
      <instancedMesh
        ref={joints}
        args={[undefined, undefined, HAND_JOINTS]}
        frustumCulled={false}
        visible={false}
        renderOrder={ON_TOP}
      >
        <sphereGeometry args={[JOINT_M, 12, 8]} />
        <meshStandardMaterial
          ref={skin}
          color={SKIN}
          roughness={0.6}
          depthTest={false}
          transparent
        />
      </instancedMesh>
      <instancedMesh
        ref={bones}
        args={[undefined, undefined, BONES.length]}
        frustumCulled={false}
        visible={false}
        renderOrder={ON_TOP}
      >
        <cylinderGeometry args={[BONE_M, BONE_M, 1, 8]} />
        <meshStandardMaterial
          ref={flesh}
          color={SKIN}
          roughness={0.6}
          depthTest={false}
          transparent
        />
      </instancedMesh>
    </>
  );
}

function ArCube({ frame }: { frame: ArFrame }) {
  const mesh = useRef<Mesh>(null);
  const paint = useRef<MeshStandardMaterial>(null);
  useFrame(() => {
    const cube = frame.toHome ? frame.cube : null;
    if (!mesh.current) return;
    mesh.current.visible = cube !== null;
    if (!cube) return;
    mesh.current.position.set(cube.x, cube.y + CUBE_SIZE / 2, cube.z);
    paint.current?.color.set(cube.held ? HELD : CUBE);
  });
  return (
    <mesh ref={mesh} visible={false} castShadow>
      <boxGeometry args={[CUBE_SIZE, CUBE_SIZE, CUBE_SIZE]} />
      <meshStandardMaterial ref={paint} color={CUBE} roughness={0.5} />
    </mesh>
  );
}

export function ArParts({ frame }: { frame: ArFrame }) {
  return (
    <>
      <ArRig frame={frame} />
      <ArHand frame={frame} />
      <ArCube frame={frame} />
    </>
  );
}

export function ArDoors({ home, frame }: { home: ArHomeScene; frame: ArFrame }) {
  const { places, leaf, onLive } = useDoorLayer(home.scene, home.visibility);
  const [doors, setDoors] = useState(frame.doors);
  useFrame(() => {
    if (frame.doors !== doors) setDoors(frame.doors);
  });
  useEffect(() => {
    onLive(new Set([...doors.keys()].filter((openingId) => places.has(openingId))));
    return () => onLive(new Set());
  }, [doors, places, onLive]);
  return (
    <group>
      {[...doors].map(([openingId, angle]) => {
        const place = places.get(openingId);
        if (!place) return null;
        return (
          <group
            key={openingId}
            position={place.center}
            rotation={[0, place.rotationY, 0]}
            visible={place.shown}
          >
            {leaf(openingId, angle, place.modelAngle)}
          </group>
        );
      })}
    </group>
  );
}

export function ArHome({ home, frame }: { home: ArHomeScene; frame: ArFrame }) {
  const governor = useFrameGovernor('fast', false, false);
  const rig = useMemo(() => rigFor({ kind: 'eye' }), []);
  const emitters = useMemo(
    () => roomsSwitchedOn(sceneEmitters(home.furniture, lampRooms(home.scene)), NONE_OFF),
    [home],
  );
  return (
    <FrameLoop
      governor={governor}
      phone
      rig={rig}
      emitters={emitters}
      eye
      beautiful={false}
      pacedByXr
    >
      <ShellMeshes scene={home.scene} visibility={home.visibility} />
      <FurnitureLayer items={home.furniture} handlers={IDLE} touch editable={false} />
      <ArDoors home={home} frame={frame} />
      <ArParts frame={frame} />
      {home.cats && <ArCats {...home.cats} levels={home.scene.levels} />}
    </FrameLoop>
  );
}
