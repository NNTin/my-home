import { z } from 'zod';

export const UI_PROTOCOL_VERSION = '2026-01-26';

export const DisplayMode = z.enum(['inline', 'fullscreen', 'pip']);
export type DisplayMode = z.infer<typeof DisplayMode>;

const lenient = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (schema.safeParse(value).success ? value : undefined), schema.optional());

export const HostContext = z.looseObject({
  theme: lenient(z.enum(['light', 'dark'])),
  displayMode: lenient(DisplayMode),
  availableDisplayModes: lenient(z.array(z.string())),
  containerDimensions: lenient(
    z.looseObject({
      width: z.number().optional(),
      maxWidth: z.number().optional(),
      height: z.number().optional(),
      maxHeight: z.number().optional(),
    }),
  ),
  platform: lenient(z.enum(['web', 'desktop', 'mobile'])),
  deviceCapabilities: lenient(
    z.looseObject({ touch: z.boolean().optional(), hover: z.boolean().optional() }),
  ),
  safeAreaInsets: lenient(
    z.looseObject({ top: z.number(), right: z.number(), bottom: z.number(), left: z.number() }),
  ),
  userAgent: lenient(z.string()),
});
export type HostContext = z.infer<typeof HostContext>;

export const HostInitialized = z.looseObject({
  protocolVersion: z.string().optional(),
  hostInfo: z.looseObject({ name: z.string(), version: z.string().optional() }).optional(),
  hostCapabilities: z.looseObject({}).optional(),
  hostContext: HostContext.optional(),
});
export type HostInitialized = z.infer<typeof HostInitialized>;

export const PICTURES_META = 'my-home/pictures';

export const HostToolResult = z.looseObject({
  content: z
    .array(
      z.looseObject({
        type: z.string(),
        text: z.string().optional(),
        data: z.string().optional(),
        mimeType: z.string().optional(),
      }),
    )
    .optional(),
  structuredContent: z.record(z.string(), z.unknown()).optional(),
  _meta: z.record(z.string(), z.unknown()).optional(),
  isError: z.boolean().optional(),
});
export type HostToolResult = z.infer<typeof HostToolResult>;

export const HostMessage = z.looseObject({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
  result: z.unknown().optional(),
  error: z.looseObject({ code: z.number().optional(), message: z.string().optional() }).optional(),
});
export type HostMessage = z.infer<typeof HostMessage>;

export const HostToolInput = z.looseObject({
  arguments: z.record(z.string(), z.unknown()).optional(),
});

export const HostToolCancelled = z.looseObject({ reason: z.string().optional() });

export const HostDisplayMode = z.looseObject({ mode: DisplayMode });

export const ToolProblem = z.looseObject({ code: z.string(), message: z.string() });
export type ToolProblem = z.infer<typeof ToolProblem>;

const Triple = z.tuple([z.number(), z.number(), z.number()]);

export const ViewerCamera = z.strictObject({
  position: Triple,
  target: Triple,
  fov: z.number().min(5).max(120),
});
export type ViewerCamera = z.infer<typeof ViewerCamera>;

export const CAPTURE_METHOD = 'my-home/capture';
export const CAPTURE_SIZE = { min: 64, max: 1024 } as const;

const CaptureSide = z.number().int().min(CAPTURE_SIZE.min).max(CAPTURE_SIZE.max);

const RoomId = z.string().min(1).max(64);

export const ANGLES = { min: 2, max: 4 } as const;

export const CaptureView = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('apartment') }),
  z.strictObject({ kind: z.literal('room'), roomId: RoomId }),
  z.strictObject({ kind: z.literal('piece'), useId: RoomId }),
  z.strictObject({
    kind: z.literal('angle'),
    index: z.number().int().min(0),
    count: z.number().int().min(ANGLES.min).max(ANGLES.max),
    roomId: RoomId.optional(),
  }),
  z.strictObject({ kind: z.literal('top'), roomId: RoomId.optional() }),
]);
export type CaptureView = z.infer<typeof CaptureView>;

export const CaptureRequest = z.strictObject({
  width: CaptureSide,
  height: CaptureSide,
  camera: ViewerCamera.optional(),
  view: CaptureView.optional(),
});
export type CaptureRequest = z.infer<typeof CaptureRequest>;

export const Captured = z.strictObject({
  mimeType: z.literal('image/jpeg'),
  data: z.string().min(1),
  width: CaptureSide,
  height: CaptureSide,
  camera: ViewerCamera,
});
export type Captured = z.infer<typeof Captured>;

export const ViewerUpdate = z.strictObject({
  roomId: z.string().nullable(),
  selected: z.strictObject({ useId: z.string(), name: z.string() }).nullable(),
  camera: ViewerCamera.nullable(),
});
export type ViewerUpdate = z.infer<typeof ViewerUpdate>;
