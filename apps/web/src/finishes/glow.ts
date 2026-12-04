export interface Glow {
  color: string;
  intensity: number;
}

export const glowOfMaterial = (
  m: { emissive?: string; emissiveIntensity?: number } | undefined,
  selected?: Glow,
): Glow | undefined =>
  selected ??
  (m?.emissive ? { color: m.emissive, intensity: m.emissiveIntensity ?? 1 } : undefined);
