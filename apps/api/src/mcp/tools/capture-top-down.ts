import { z } from 'zod';
import { rasterize } from '../../photos/draw';
import {
  DEFAULT_PLAN_WIDTH,
  PLAN_WIDTHS,
  planSvg,
  type PlanDrawing,
} from '../../read/plan-drawing';
import { CapturedPlan } from '../../read/shapes';
import { defineTool, Pictured } from '../registry';
import { PICTURE_UI } from '../viewer';
import { HomeIdInput } from './inputs';

export const planLine = (
  label: string,
  { rectangle, metresPerPixel }: Pick<PlanDrawing, 'rectangle' | 'metresPerPixel'>,
) =>
  `${label}: x ${rectangle.minX} to ${rectangle.maxX} m, z ${rectangle.minZ} to ${rectangle.maxZ} m, ${metresPerPixel} m per pixel`;

export const DRAWING_LIMIT = { group: 'drawing', perMinute: 30 } as const;

export const captureTopDown = defineTool({
  name: 'capture_top_down',
  title: 'Plan from above',
  description:
    'A picture of the apartment from straight above, or of one room: a drawn plan with walls, windows, doors, the furniture and the room names and areas. Its answer says which rectangle of the plan the picture covers and the metres per pixel, so a position from list_furniture can be found in it.',
  scope: 'home:read',
  input: z.strictObject({
    homeId: HomeIdInput,
    roomId: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe('The id of the room to draw. Leave it out for the whole apartment.'),
    labels: z
      .boolean()
      .optional()
      .describe('Whether the room names and areas are written in. They are when left out.'),
    width: z
      .union(PLAN_WIDTHS.map((width) => z.literal(width)))
      .optional()
      .describe(`The long side of the picture in pixels: ${DEFAULT_PLAN_WIDTH} when left out.`),
  }),
  output: CapturedPlan,
  ui: PICTURE_UI,
  limit: DRAWING_LIMIT,
  async run({ reader }, { homeId, roomId, labels, width }) {
    const drawing = await reader.planDrawing(homeId, { roomId, labels, width });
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
  },
});
