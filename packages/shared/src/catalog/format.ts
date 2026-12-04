export const formatCm = (metres: number): string => `${(metres * 100).toFixed(1)} cm`;

export function parseCm(text: string): number | undefined {
  const match = /^\s*(-?\d+(?:[.,]\d*)?|-?[.,]\d+)\s*(?:cm)?\s*$/i.exec(text);
  if (!match) return undefined;
  const cm = Number(match[1]!.replace(',', '.'));
  return Number.isFinite(cm) ? Math.round(cm * 10) / 1000 : undefined;
}

export const formatPercent = (share: number): string => `${Math.round(share * 100)} %`;
export const formatDegrees = (degrees: number): string => `${Math.round(degrees)}°`;
