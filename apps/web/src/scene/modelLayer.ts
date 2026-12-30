export type ModelLayer = typeof import('../models/model-layer');

export async function modelLayer(): Promise<ModelLayer | undefined> {
  try {
    return await import('../models/model-layer');
  } catch {
    return undefined;
  }
}
