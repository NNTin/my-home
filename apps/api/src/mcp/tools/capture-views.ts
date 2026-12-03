import {
  ANGLES,
  ViewerCamera,
  type Captured,
  type CaptureRequest,
  type ViewerScene,
} from '@my-home/shared/viewer';
import { z } from 'zod';
import { found, refused } from '../../core/errors';
import { jpegWithin, rasterize } from '../../photos/draw';
import { DEFAULT_PLAN_WIDTH, PLAN_WIDTHS, planSvg } from '../../read/plan-drawing';
import { CapturedPlanOrView, CapturedViews } from '../../read/shapes';
import {
  defineTool,
  MAX_IMAGE_BYTES,
  Pictured,
  Unavailable,
  type ToolContext,
  type ToolImage,
} from '../registry';
import { PICTURE_UI } from '../viewer';
import { DRAWING_LIMIT, planLine } from './capture-top-down';
import { HomeIdInput } from './inputs';

export const RENDER_LIMIT = { group: 'render', perMinute: 6, perHour: 60 } as const;

const VIEW_WIDTHS = [512, 768, 1024] as const;
const DEFAULT_VIEW_WIDTH = 768;
const ANGLE_SIZE = { width: 640, height: 480 } as const;
const REACH_M = 60;
const FOV = { min: 5, max: 90 } as const;

const RoomIdInput = z
  .string()
  .min(1)
  .max(64)
  .optional()
  .describe('The id of a room of the apartment. Leave it out for the whole apartment.');
const WidthInput = z
  .union(VIEW_WIDTHS.map((width) => z.literal(width)))
  .optional()
  .describe(`The width of the picture in pixels: ${DEFAULT_VIEW_WIDTH} when left out. It is 4:3.`);

const hundredths = (value: number) => Math.round(value * 100) / 100 || 0;
const rounded = (camera: Captured['camera']) => ({
  position: camera.position.map(hundredths) as [number, number, number],
  target: camera.target.map(hundredths) as [number, number, number],
  fov: Math.round(camera.fov * 10) / 10,
});

export const viewLine = (label: string, camera: ReturnType<typeof rounded>) =>
  `${label}: camera at [${camera.position.join(', ')}] m, looking at [${camera.target.join(', ')}] m, fov ${camera.fov}°`;

const fourToThree = (width: number) => ({ width, height: Math.round((width * 3) / 4) });

function roomOf(scene: ViewerScene, roomId: string | undefined) {
  if (roomId === undefined) return null;
  const room = found(
    scene.home.rooms.find((r) => r.id === roomId),
    'Room',
    roomId,
  );
  return { id: room.id, name: room.name };
}

function checkedCamera(scene: ViewerScene, camera: ViewerCamera): ViewerCamera {
  const xs = scene.home.building.footprint.map((p) => p.x);
  const zs = scene.home.building.footprint.map((p) => p.z);
  const floor = scene.home.level.elevation;
  const near = ([x, y, z]: readonly number[]) =>
    x! >= Math.min(...xs) - REACH_M &&
    x! <= Math.max(...xs) + REACH_M &&
    z! >= Math.min(...zs) - REACH_M &&
    z! <= Math.max(...zs) + REACH_M &&
    y! >= floor - REACH_M &&
    y! <= floor + REACH_M;
  if (!near(camera.position) || !near(camera.target)) {
    throw refused(
      'invalid',
      'The camera is far from the apartment: pass the camera the viewer stated',
    );
  }
  if (camera.fov < FOV.min || camera.fov > FOV.max) {
    throw refused('invalid', `The camera's fov is ${FOV.min} to ${FOV.max} degrees`);
  }
  if (camera.position.every((value, axis) => value === camera.target[axis])) {
    throw refused('invalid', 'The camera looks at the point where it stands');
  }
  return camera;
}

async function taken(
  { renderer }: ToolContext,
  scene: ViewerScene,
  shots: CaptureRequest[],
): Promise<Captured[]> {
  if (!renderer) throw new Unavailable('Pictures of the 3D view are not available here');
  return renderer.shots(scene, shots);
}

async function pictures(
  captured: Captured[],
  labels: string[],
): Promise<{ images: ToolImage[]; listed: z.input<typeof CapturedViews>['images'] }> {
  const images: ToolImage[] = [];
  for (const [index, one] of captured.entries()) {
    images.push({
      data: await jpegWithin(Buffer.from(one.data, 'base64'), MAX_IMAGE_BYTES),
      mimeType: 'image/jpeg',
      says: viewLine(labels[index]!, rounded(one.camera)),
    });
  }
  return {
    images,
    listed: captured.map((one, index) => ({
      index,
      label: labels[index]!,
      mimeType: 'image/jpeg' as const,
      width: one.width,
      height: one.height,
      taken: { kind: 'camera' as const, camera: rounded(one.camera) },
    })),
  };
}

const levelOf = (scene: ViewerScene) => ({ id: scene.home.level.id, name: scene.home.level.name });
const shownName = (scene: ViewerScene, room: { name: string } | null) =>
  room?.name ?? scene.home.apartments[0]?.name ?? scene.home.level.name;

export const captureCurrentView = defineTool({
  name: 'capture_current_view',
  title: 'Picture of the 3D view',
  description:
    'A picture of the apartment in 3D as the viewer draws it, from the camera the viewer stated, or of the whole apartment or one room when no camera is given. It is a render of the model, not a photo.',
  scope: 'home:read',
  input: z.strictObject({
    homeId: HomeIdInput,
    camera: ViewerCamera.optional().describe(
      "The camera the viewer stated: position and target as [x, y, z] in the plan's metres, and fov in degrees.",
    ),
    roomId: RoomIdInput,
    width: WidthInput,
  }),
  output: CapturedViews,
  ui: PICTURE_UI,
  limit: RENDER_LIMIT,
  async run(context, { homeId, camera, roomId, width }) {
    const scene = await context.reader.viewerScene(homeId);
    const room = roomOf(scene, roomId);
    const size = fourToThree(width ?? DEFAULT_VIEW_WIDTH);
    const shot: CaptureRequest = camera
      ? { ...size, camera: checkedCamera(scene, camera) }
      : { ...size, view: room ? { kind: 'room', roomId: room.id } : { kind: 'apartment' } };
    const { images, listed } = await pictures(await taken(context, scene, [shot]), [
      camera ? "The viewer's current view" : `The ${shownName(scene, room)} in 3D`,
    ]);
    return new Pictured({ level: levelOf(scene), room, piece: null, images: listed }, images);
  },
});

export const captureMultipleAngles = defineTool({
  name: 'capture_multiple_angles',
  title: 'Pictures from several angles',
  description:
    'Pictures of the apartment or of one room in 3D from its corners in turn, clockwise seen from above, each with the walls towards that camera lowered. They are renders of the model, not photos.',
  scope: 'home:read',
  input: z.strictObject({
    homeId: HomeIdInput,
    roomId: RoomIdInput,
    angles: z
      .number()
      .int()
      .min(ANGLES.min)
      .max(ANGLES.max)
      .optional()
      .describe(`How many angles: ${ANGLES.max} when left out, ${ANGLES.min} at least.`),
  }),
  output: CapturedViews,
  ui: PICTURE_UI,
  limit: RENDER_LIMIT,
  async run(context, { homeId, roomId, angles }) {
    const scene = await context.reader.viewerScene(homeId);
    const room = roomOf(scene, roomId);
    const count = angles ?? ANGLES.max;
    const shots = Array.from({ length: count }, (_, index): CaptureRequest => ({
      ...ANGLE_SIZE,
      view: { kind: 'angle', index, count, ...(room && { roomId: room.id }) },
    }));
    const { images, listed } = await pictures(
      await taken(context, scene, shots),
      shots.map((_, index) => `The ${shownName(scene, room)}, angle ${index + 1} of ${count}`),
    );
    return new Pictured({ level: levelOf(scene), room, piece: null, images: listed }, images);
  },
});

export const captureSelectedObject = defineTool({
  name: 'capture_selected_object',
  title: 'Close-up of one piece',
  description:
    'A close-up in 3D of one piece of the apartment: furniture, a fixture, a window or a door, by its use id, which the viewer states for the selected piece and list_furniture, list_openings or search find. It is a render of the model, not a photo.',
  scope: 'home:read',
  input: z.strictObject({
    homeId: HomeIdInput,
    useId: z.string().min(1).max(64).describe('The use id of the piece.'),
    width: WidthInput,
  }),
  output: CapturedViews,
  ui: PICTURE_UI,
  limit: RENDER_LIMIT,
  async run(context, { homeId, useId, width }) {
    const scene = await context.reader.viewerScene(homeId);
    const piece =
      scene.placements.find((p) => p.id === useId) ??
      scene.home.openings.find((o) => o.id === useId);
    if (!piece) {
      throw refused(
        'invalid',
        `Piece "${useId}" is not in the apartment the viewer shows: list_furniture, list_openings or search find an id`,
      );
    }
    const shot: CaptureRequest = {
      ...fourToThree(width ?? DEFAULT_VIEW_WIDTH),
      view: { kind: 'piece', useId },
    };
    const { images, listed } = await pictures(await taken(context, scene, [shot]), [
      `Close-up of ${piece.name}`,
    ]);
    return new Pictured(
      {
        level: levelOf(scene),
        room: null,
        piece: { id: piece.id, name: piece.name },
        images: listed,
      },
      images,
    );
  },
});

export const captureTopDownOrRender = defineTool({
  name: 'capture_top_down',
  title: 'Plan from above',
  description:
    'A picture of the apartment from straight above, or of one room: a drawn plan with walls, windows, doors, the furniture and the room names and areas, or with style "render" the 3D model seen from above. Its answer says what the picture covers, so a position from list_furniture can be found in a drawn plan.',
  scope: 'home:read',
  input: z.strictObject({
    homeId: HomeIdInput,
    roomId: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe('The id of the room to draw. Leave it out for the whole apartment.'),
    style: z
      .enum(['drawing', 'render'])
      .optional()
      .describe('"drawing", the labelled plan, when left out; "render", the 3D model from above.'),
    labels: z
      .boolean()
      .optional()
      .describe('Whether a drawing has the room names and areas. It has when left out.'),
    width: z
      .union(PLAN_WIDTHS.map((width) => z.literal(width)))
      .optional()
      .describe(`The long side of the picture in pixels: ${DEFAULT_PLAN_WIDTH} when left out.`),
  }),
  output: CapturedPlanOrView,
  ui: PICTURE_UI,
  limit: ({ style }) => (style === 'render' ? RENDER_LIMIT : DRAWING_LIMIT),
  async run(context, { homeId, roomId, style, labels, width }) {
    if (style !== 'render') {
      const drawing = await context.reader.planDrawing(homeId, { roomId, labels, width });
      const image = await rasterize(planSvg(drawing));
      const label = `Plan of the ${drawing.room?.name ?? drawing.level.name} from above`;
      return new Pictured(
        {
          level: drawing.level,
          room: drawing.room,
          images: [
            {
              index: 0,
              label,
              mimeType: image.mimeType,
              width: image.width,
              height: image.height,
              taken: {
                kind: 'plan' as const,
                metresPerPixel: drawing.metresPerPixel,
                rectangle: drawing.rectangle,
                labels: drawing.labels,
              },
            },
          ],
        },
        [{ ...image, says: planLine(label, drawing) }],
      );
    }
    const scene = await context.reader.viewerScene(homeId);
    const room = roomOf(scene, roomId);
    const shot: CaptureRequest = {
      ...fourToThree(width ?? DEFAULT_PLAN_WIDTH),
      view: { kind: 'top', ...(room && { roomId: room.id }) },
    };
    const { images, listed } = await pictures(await taken(context, scene, [shot]), [
      `The ${shownName(scene, room)} in 3D from above`,
    ]);
    return new Pictured({ level: levelOf(scene), room, images: listed }, images);
  },
});
