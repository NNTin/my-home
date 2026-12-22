const enders = new Set<() => void>();

export function whileWalkSharing(stop: () => void): () => void {
  enders.add(stop);
  return () => enders.delete(stop);
}

export function endWalkSharing(): void {
  for (const stop of [...enders]) stop();
}
