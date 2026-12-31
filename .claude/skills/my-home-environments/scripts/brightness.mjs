export const STEP = 0.25;
export const BASE = 0.02;
export const SLOPE = 1;
export const NEAR_DOOR = 0.1;
export const SHORT_STRIDE = 0.04;
export const STRIDE = 0.12;

export function mostStops(from, to) {
  const [low, high] = [Math.min(from, to), Math.max(from, to)];
  const near = Math.max(0, Math.min(high, NEAR_DOOR) - Math.max(low, -NEAR_DOOR));
  return Math.ceil(near / SHORT_STRIDE) + Math.ceil((high - low - near) / STRIDE) + 2;
}

export const allowed = (apart) => BASE + SLOPE * apart;

export const TIMES = { noon: '2026-06-15T11:00:00Z', dusk: '2026-03-20T18:30:00Z' };
export const STOPS_PER_METRE = 0.5;
export const STOP_NOISE = 0.05;
export const MOVING_SETTLED = 0.03;
export const SAME_POSE = 0.02;
const DARKEST = 1e-4;

export const BLOCKING = {
  step: { noon: true, dusk: false },
  stops: { noon: false, dusk: false },
  settled: { noon: false, dusk: false },
};

export const stopsBetween = (a, b) =>
  Math.abs(Math.log2(Math.max(b, DARKEST) / Math.max(a, DARKEST)));
export const stopsAllowed = (apart) => STOP_NOISE + STOPS_PER_METRE * apart;

export function stopFindings(stops) {
  const found = [];
  let steepest = { share: 0 };
  for (let j = 1; j < stops.length; j++)
    for (let i = 0; i < j; i++) {
      const [a, b] = [stops[i], stops[j]];
      const apart = Math.hypot(b.x - a.x, b.z - a.z);
      const change = stopsBetween(a.linear, b.linear);
      const share = change / stopsAllowed(apart);
      if (share > steepest.share) steepest = { share, a, b, apart, change };
      if (share > 1)
        found.push(
          `the light went from ${a.linear.toFixed(4)} to ${b.linear.toFixed(4)} between ${place(a)} and ${place(b)}, ${apart.toFixed(3)} m apart: ${change.toFixed(2)} stops, more than ${stopsAllowed(apart).toFixed(2)}`,
        );
    }
  return { found, steepest };
}

export function settledFindings(stops) {
  const found = [];
  const unmeasured = [];
  let largest = 0;
  for (const stop of stops) {
    const { moving, settled } = stop;
    if (!moving || !settled) {
      if (stop.strode) unmeasured.push(`no frame was drawn while moving before ${place(stop)}`);
      continue;
    }
    const apart = Math.hypot(moving.x - settled.x, moving.z - settled.z);
    if (apart > SAME_POSE) {
      unmeasured.push(
        `the last frame drawn while moving was ${apart.toFixed(3)} m from the settled one at ${place(stop)}`,
      );
      continue;
    }
    const change = Math.abs(settled.luma - moving.luma) / Math.max(settled.luma, DARKEST);
    largest = Math.max(largest, change);
    if (change > MOVING_SETTLED)
      found.push(
        `at ${place(stop)} the last frame drawn while moving had brightness ${moving.luma.toFixed(3)} and the settled one ${settled.luma.toFixed(3)}: ${(change * 100).toFixed(1)} %, more than ${MOVING_SETTLED * 100} %`,
      );
  }
  return { found, unmeasured, largest };
}
export const BEFORE_DOOR = 0.9;
export const PAST_DOOR = 1.2;
const FIGURE = 0.3;

const num = (value) => (typeof value === 'object' && value !== null ? value.value : value);
const point = (p) => [num(p.x), num(p.z)];

function inside(outline, [x, z]) {
  let within = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, zi] = outline[i];
    const [xj, zj] = outline[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) within = !within;
  }
  return within;
}

function doorway(model, door, rooms) {
  const wall = model.walls.find((w) => w.id === door.wallId);
  if (!wall) return undefined;
  const [sx, sz] = point(wall.start);
  const [ex, ez] = point(wall.end);
  const length = Math.hypot(ex - sx, ez - sz);
  if (length === 0) return undefined;
  const dir = [(ex - sx) / length, (ez - sz) / length];
  const along = num(door.offset) + num(door.width) / 2;
  const centre = [sx + dir[0] * along, sz + dir[1] * along];
  const least = num(wall.thickness) / 2 + FIGURE;
  const roomAt = (at) => rooms.find((room) => inside(room.outline.map(point), at));
  for (const side of [1, -1]) {
    const inward = [-dir[1] * side, dir[0] * side];
    const at = (d) => [centre[0] + inward[0] * d, centre[1] + inward[1] * d];
    for (const reach of [BEFORE_DOOR, 0.75, 0.6, least]) {
      const room = reach >= least ? roomAt(at(reach)) : undefined;
      const level = room && model.levels.find((l) => l.id === room.levelId);
      if (!level || roomAt(at(reach + FIGURE)) !== room) continue;
      return {
        levelId: room.levelId,
        y: num(level.elevation),
        from: at(reach),
        to: at(-PAST_DOOR),
        threshold: centre,
        yaw: Math.atan2(inward[0], inward[1]),
        room,
        beyond: roomAt(at(-PAST_DOOR)),
      };
    }
  }
  return undefined;
}

const named = (name, { room: _room, beyond: _beyond, ...route }) => ({ name, ...route });

export function doorRoutes(model) {
  for (const apartment of model.apartments ?? []) {
    const rooms = model.rooms.filter((room) => room.apartmentId === apartment.id);
    for (const entrance of apartment.entrances ?? []) {
      const out = model.openings.find((o) => o.id === entrance.viaId);
      const outdoors = out && doorway(model, out, rooms);
      if (!outdoors || outdoors.beyond) continue;
      const routes = [];
      for (const door of model.openings) {
        if (door.type !== 'door' || door.id === out.id) continue;
        const way = doorway(model, door, rooms);
        if (!way?.beyond || way.beyond === way.room) continue;
        routes.push(named(`from "${way.room.name}" into "${way.beyond.name}"`, way));
        break;
      }
      routes.push(named(`from "${outdoors.room.name}" out through "${out.name}"`, outdoors));
      return routes;
    }
  }
  return [];
}

const DAYLIGHT = ['sunLight', 'environmentLight', 'exposure'];
const place = (stop) => `(${stop.x.toFixed(2)}, ${stop.z.toFixed(2)})`;

export function daylightKnown(stops) {
  return stops.every((stop) => DAYLIGHT.every((name) => typeof stop.light?.[name] === 'number'));
}

export function findings(stops, { step = STEP } = {}) {
  const found = [];
  const known = daylightKnown(stops);
  stops.forEach((stop, index) => {
    if (known) {
      if (stop.light.lightsAtEye > 0)
        found.push(`a light is at the eye at ${place(stop)}: ${stop.light.lightsAtEye}`);
      for (const name of DAYLIGHT)
        if (stop.light[name] !== stops[0].light[name])
          found.push(
            `${name} is ${stop.light[name]} at ${place(stop)}, and ${stops[0].light[name]} at the start`,
          );
    }
    const before = stops[index - 1];
    if (!before) return;
    const apart = Math.hypot(stop.x - before.x, stop.z - before.z);
    if (apart > step)
      found.push(
        `the stops ${place(before)} and ${place(stop)} are ${apart.toFixed(2)} m apart, more than ${step} m`,
      );
    const change = Math.abs(stop.luminance - before.luminance);
    if (change > allowed(apart))
      found.push(
        `the picture's brightness went from ${before.luminance.toFixed(3)} to ${stop.luminance.toFixed(3)} between ${place(before)} and ${place(stop)}, ${apart.toFixed(3)} m apart: a change of ${change.toFixed(3)}, more than ${allowed(apart).toFixed(3)}`,
      );
  });
  return found;
}

export function pastDoor(route, at) {
  const [dx, dz] = [route.to[0] - route.from[0], route.to[1] - route.from[1]];
  const length = Math.hypot(dx, dz);
  return ((at[0] - route.threshold[0]) * dx + (at[1] - route.threshold[1]) * dz) / length;
}

export function atDoor(route, metres) {
  const [dx, dz] = [route.to[0] - route.from[0], route.to[1] - route.from[1]];
  const length = Math.hypot(dx, dz);
  return [route.threshold[0] + (dx / length) * metres, route.threshold[1] + (dz / length) * metres];
}

export function crossed(route, stops) {
  const side = (stop) =>
    (stop.x - route.threshold[0]) * (route.to[0] - route.from[0]) +
    (stop.z - route.threshold[1]) * (route.to[1] - route.from[1]);
  let crossings = 0;
  for (let i = 1; i < stops.length; i++)
    if (side(stops[i - 1]) < 0 !== side(stops[i]) < 0) crossings += 1;
  return crossings;
}

export const POSE = {
  photo: '31ca7d51',
  x: 3.7,
  z: -4.7,
  levelId: 'souterrain',
  yaw: 2.9251723071795865,
  pitch: -0.062832,
  date: '2026-12-23T11:00:00Z',
  viewport: { width: 1080, height: 1440 },
};
export const POSE_MINUTES = { noon: 720, dusk: 1170 };

export function poseFindings(minute, adapted, fixed) {
  const grey = (frame) =>
    `mean grey ${(frame.luma * 255).toFixed(1)}, light ${frame.linear.toFixed(4)}`;
  const moved = Math.log2(Math.max(adapted.linear, DARKEST) / Math.max(fixed.linear, DARKEST));
  return `the calibration pose (photo ${POSE.photo}) at minute ${minute}: ${grey(adapted)} with eye adaptation, ${grey(fixed)} without (?adapt=off): ${moved >= 0 ? '+' : ''}${moved.toFixed(2)} stops`;
}
