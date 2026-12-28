import { fetchHomes } from '../../api';
import type { Scope } from '../../scope/scope';
import { loadLocateStart } from '../../walk/walkSession';
import { arHome } from './ar-home';
import { startArView } from './ar-view';
import { fetchTrajectoryReferences } from './xr-trajectory';

export interface ViewCheck {
  ok: boolean;
  line: string;
}

const VIEW_MS = 45_000;
const FRAMES = 3;
const VIEW_SIZE = { width: 540, height: 1170 };
const EYE_HEIGHT = 1.5;
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const LABEL = 'the home as Walk draws it, outside AR';

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function perspective(fovY: number, aspect: number, near: number, far: number): number[] {
  const f = 1 / Math.tan(fovY / 2);
  const range = near - far;
  return [
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) / range,
    -1,
    0,
    0,
    (2 * far * near) / range,
    0,
  ];
}

async function homeId(scope: Scope): Promise<string> {
  const saved = loadLocateStart()?.homeId;
  if (saved) return saved;
  const [first] = (await fetchHomes(scope.signal)).items;
  if (!first) throw new Error('no home here');
  return first.id;
}

async function firstFrameMs(scope: Scope): Promise<number> {
  const { home, placements, overrides } = await fetchTrajectoryReferences(
    await homeId(scope),
    scope.signal,
  );
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2');
  if (!gl) throw new Error('no WebGL2 here');
  const view = startArView(gl, canvas, arHome(home, placements, overrides));
  const forget = scope.onEnd(() => view.dispose());
  const from = performance.now();
  let first: number | null = null;
  try {
    const room = home.rooms[0];
    const level = home.levels.find(({ id }) => id === room?.levelId);
    const outline = room?.outline ?? [];
    const centre = (axis: 'x' | 'z') =>
      outline.reduce((sum, point) => sum + point[axis].value, 0) / (outline.length || 1);
    const eye = [...IDENTITY];
    eye.splice(12, 3, centre('x'), (level?.elevation.value ?? 0) + EYE_HEIGHT, centre('z'));
    view.frame.view = {
      projection: perspective(1, VIEW_SIZE.width / VIEW_SIZE.height, 0.1, 100),
      matrix: eye,
    };
    view.frame.toHome = IDENTITY;
    let drawn = 0;
    while (drawn < FRAMES && performance.now() - from < VIEW_MS && !scope.ended) {
      if (view.render(performance.now() / 1000, { framebuffer: null, ...VIEW_SIZE }) === 'drawn') {
        drawn++;
        first ??= performance.now() - from;
      }
      await scope.sleep(50);
    }
  } finally {
    forget();
    view.dispose();
  }
  if (first === null) throw new Error(`nothing drawn in ${VIEW_MS / 1000} s`);
  return first;
}

export async function viewCheck(scope: Scope): Promise<ViewCheck> {
  try {
    const first = await firstFrameMs(scope);
    return { ok: true, line: `${LABEL}: first frame after ${(first / 1000).toFixed(1)} s` };
  } catch (error) {
    return { ok: false, line: `${LABEL}: ${message(error)} (FAILED)` };
  }
}
