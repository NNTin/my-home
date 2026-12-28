import type { ParamValues } from '../params';

export const CHAIR_SEAT = 0.46;

export const SCREEN_WALL_DEPTH = 0.08;
export const SCREEN_WALL_BEZEL = 0.012;
export const AUTOMATION_BOARD_DEPTH = 0.03;

const num = (values: ParamValues, key: string) => Number(values[key]);

export const CORNER_SOFA = {
  seatDepth: 1.06,
  arm: 0.26,
  seat: 0.45,
  armTop: 0.63,
  pullOut: 0.69,
  platform: 0.38,
};

export function cornerSofaLayout(values: ParamValues) {
  const { seatDepth, arm, pullOut } = CORNER_SOFA;
  const [w, l, chaise] = [num(values, 'width'), num(values, 'depth'), num(values, 'chaiseWidth')];
  const side = values.chaise === 'right' ? 1 : -1;
  const reach = Math.min(seatDepth + pullOut * num(values, 'pullOut'), l);
  return { w, l, chaise, arm, side, seatDepth, reach, bed: reach - seatDepth >= 0.1 };
}

export const COFFEE_TABLES = {
  shelf: 0.12,
};

export const PEGBOARD = 0.7;

export const COUNTER_DESK = 0.75;
