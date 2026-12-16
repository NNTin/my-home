import { leafDirection, type DoorSwing, type Vec2 } from '@my-home/shared';
import { Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { xrToHome } from '../android-measure/locate/ar-camera';
import { IDENTITY, type PlanTransform } from '../android-measure/locate/frame';
import { depthPicture } from '../android-measure/locate/points';
import { toBase64, type RecordingLine } from '../android-measure/locate/recording';
import type { DepthFrame } from '../android-measure/locate/doors/rays';

export const DEPTH_WIDTH = 96;
export const DEPTH_HEIGHT = 72;
const IDENTITY_UV = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const FACE_GAP = 0.02;
const LEAF_DEPTH = 0.04;
const ROOM_M = 3.5;

export interface DoorPoint {
  a: number;
  b: number;
  height: number;
}

export interface Block {
  from: DoorPoint;
  to: DoorPoint;
}

export interface DoorScene {
  swing: DoorSwing;
  angle: number;
  blocks?: readonly Block[];
}

export interface Shot {
  eye: DoorPoint;
  look?: DoorPoint;
  plan?: PlanTransform;
  seenPlan?: PlanTransform;
  noise?: number;
  seed?: number;
}

interface Box {
  origin: Vec2;
  u: Vec2;
  v: Vec2;
  a: [number, number];
  b: [number, number];
  y: [number, number];
}

function hit(box: Box, from: Vector3, direction: Vector3): number {
  const rx = from.x - box.origin[0];
  const rz = from.z - box.origin[1];
  const start = [rx * box.u[0] + rz * box.u[1], rx * box.v[0] + rz * box.v[1], from.y];
  const step = [
    direction.x * box.u[0] + direction.z * box.u[1],
    direction.x * box.v[0] + direction.z * box.v[1],
    direction.y,
  ];
  let near = 0;
  let far = Infinity;
  for (const [axis, [low, high]] of [box.a, box.b, box.y].entries()) {
    const s = start[axis] ?? 0;
    const d = step[axis] ?? 0;
    if (Math.abs(d) < 1e-12) {
      if (s < low || s > high) return Infinity;
      continue;
    }
    const t1 = (low - s) / d;
    const t2 = (high - s) / d;
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));
    if (near > far) return Infinity;
  }
  return near;
}

function boxesOf({ swing, angle, blocks = [] }: DoorScene): Box[] {
  const { pivot, closed, opened, width, thickness, bottom, top } = swing;
  const inDoor = (a: [number, number], b: [number, number], y: [number, number]): Box => ({
    origin: pivot,
    u: closed,
    v: opened,
    a,
    b,
    y,
  });
  const wall: [number, number] = [-thickness / 2, thickness / 2];
  const face = thickness / 2 - FACE_GAP;
  const hinge: Vec2 = [pivot[0] + opened[0] * face, pivot[1] + opened[1] * face];
  const big = ROOM_M + 3;
  const u = leafDirection(swing, angle);
  const v = leafDirection(swing, angle + 90);
  return [
    inDoor([-big, 0], wall, [bottom - 1, top + 0.6]),
    inDoor([width, width + big], wall, [bottom - 1, top + 0.6]),
    inDoor([0, width], wall, [top, top + 0.6]),
    inDoor([-big, big], [-big, big], [bottom - 1, bottom]),
    inDoor([-big, big], [ROOM_M, ROOM_M + 0.1], [bottom - 1, top + 2]),
    inDoor([-big, big], [-ROOM_M - 0.1, -ROOM_M], [bottom - 1, top + 2]),
    inDoor([-big - 0.1, -big], [-big, big], [bottom - 1, top + 2]),
    inDoor([big, big + 0.1], [-big, big], [bottom - 1, top + 2]),
    {
      origin: hinge,
      u,
      v,
      a: [0.01, width - 0.02],
      b: [-LEAF_DEPTH, 0],
      y: [bottom + 0.01, top - 0.02],
    },
    ...blocks.map((block) =>
      inDoor(
        [Math.min(block.from.a, block.to.a), Math.max(block.from.a, block.to.a)],
        [Math.min(block.from.b, block.to.b), Math.max(block.from.b, block.to.b)],
        [bottom + block.from.height, bottom + block.to.height],
      ),
    ),
  ];
}

function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32 - 0.5;
  };
}

export function homePoint({ pivot, closed, opened, bottom }: DoorSwing, at: DoorPoint) {
  return new Vector3(
    pivot[0] + closed[0] * at.a + opened[0] * at.b,
    bottom + at.height,
    pivot[1] + closed[1] * at.a + opened[1] * at.b,
  );
}

export interface DepthShot {
  projection: number[];
  transform: number[];
  plan: PlanTransform;
  values: Float32Array<ArrayBuffer>;
}

export function shoot(scene: DoorScene, shot: Shot): DepthShot {
  const { swing } = scene;
  const plan = shot.plan ?? IDENTITY;
  const look = shot.look ?? { a: swing.width / 2, b: 0, height: 1 };
  const camera = new PerspectiveCamera(65, DEPTH_WIDTH / DEPTH_HEIGHT, 0.05, 30);
  camera.position.copy(homePoint(swing, shot.eye));
  camera.lookAt(homePoint(swing, look));
  camera.updateMatrixWorld(true);
  const homeFromXr = new Matrix4().fromArray(xrToHome(plan, 0, 0));
  const xrPose = homeFromXr.clone().invert().multiply(camera.matrixWorld);
  const inverse = camera.projectionMatrixInverse;
  const boxes = boxesOf(scene);
  const noise = random(shot.seed ?? 1);
  const values = new Float32Array(DEPTH_WIDTH * DEPTH_HEIGHT);
  const local = new Vector3();
  const direction = new Vector3();
  for (let row = 0; row < DEPTH_HEIGHT; row++)
    for (let column = 0; column < DEPTH_WIDTH; column++) {
      const u = (column + 0.5) / DEPTH_WIDTH;
      const v = (row + 0.5) / DEPTH_HEIGHT;
      local
        .set(2 * u - 1, 1 - 2 * v, -1)
        .applyMatrix4(inverse)
        .normalize();
      direction.copy(local).transformDirection(camera.matrixWorld);
      const t = Math.min(...boxes.map((box) => hit(box, camera.position, direction)));
      values[row * DEPTH_WIDTH + column] = Number.isFinite(t)
        ? t * -local.z * (1 + (shot.noise ?? 0.01) * 2 * noise())
        : 0;
    }
  return {
    projection: Array.from(camera.projectionMatrix.elements),
    transform: Array.from(xrPose.elements),
    plan: shot.seenPlan ?? plan,
    values,
  };
}

export function depthFrame(scene: DoorScene, shot: Shot): DepthFrame {
  const { projection, transform, plan, values } = shoot(scene, shot);
  return {
    projection,
    transform,
    floorY: 0,
    plan,
    depth: depthPicture({
      width: DEPTH_WIDTH,
      height: DEPTH_HEIGHT,
      rawValueToMeters: 1,
      normDepthBufferFromNormView: IDENTITY_UV,
      values,
    }),
  };
}

export function depthLine(
  scene: DoorScene,
  shot: Shot,
  t: number,
  i: number,
): Extract<RecordingLine, { kind: 'depth' }> {
  const { projection, transform, plan, values } = shoot(scene, shot);
  return {
    t,
    kind: 'depth',
    i,
    width: DEPTH_WIDTH,
    height: DEPTH_HEIGHT,
    format: 'float32',
    rawValueToMeters: 1,
    normDepthBufferFromNormView: IDENTITY_UV,
    data: toBase64(new Uint8Array(values.buffer)),
    projection,
    view: transform,
    floorX: 0,
    plan,
    use: 'between',
  };
}
