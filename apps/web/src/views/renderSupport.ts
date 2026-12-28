import { gpuPower, graphicsNow, type GpuPower } from '../graphics/settings';

export type RenderSupport = 'ok' | 'software' | 'none';

interface Adapter {
  info?: { isFallbackAdapter?: boolean; architecture?: string };
  isFallbackAdapter?: boolean;
}
interface Gpu {
  requestAdapter(options?: { powerPreference?: GpuPower }): Promise<Adapter | null>;
}

export async function renderSupport(
  gpu: Gpu | undefined = (navigator as Navigator & { gpu?: Gpu }).gpu,
  power: { powerPreference?: GpuPower } = gpuPower(graphicsNow(false).gpu),
): Promise<RenderSupport> {
  if (!gpu) return 'none';
  try {
    const adapter = await gpu.requestAdapter(power);
    if (!adapter) return 'none';
    const software =
      (adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter) === true ||
      adapter.info?.architecture === 'swiftshader';
    return software ? 'software' : 'ok';
  } catch {
    return 'none';
  }
}

export const NO_RENDER = 'This browser cannot make path-traced renders';
