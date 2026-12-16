export const DETECTOR = 'EfficientDet-Lite0, 8-bit, on the CPU in a worker of the page';
export const DETECT_EVERY = 6;
export const DETECT_OFFSET = 3;
export const READBACK_SHORT_PX = 320;
export const HOME_WAIT_MS = 30_000;
export const LOAD_MOST_MS = 30_000;
export const NO_ANSWER_MS = 30_000;
export const THERMAL_EVERY_MS = 30_000;
export const SEND_EVERY_MS = 1_000;
export const ASK_MOST_MS = 8_000;
export const RETRY_MS = 5_000;
export const RETRY_MOST_MS = 60_000;
export const PEOPLE_FOR_MS = 1_000;

export const detectsNow = (frame: number): boolean => frame % DETECT_EVERY === DETECT_OFFSET;
