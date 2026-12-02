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

export const HostToolResult = z.looseObject({
  content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })).optional(),
  structuredContent: z.record(z.string(), z.unknown()).optional(),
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
