let captures = 0;

export function roomCaptured(): void {
  captures += 1;
}

export const roomCaptures = (): number => captures;
