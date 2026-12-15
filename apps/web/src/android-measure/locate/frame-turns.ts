export const HANDS_EVERY = 2;

export const handsTurn = (frame: number): boolean => frame % HANDS_EVERY === 0;
