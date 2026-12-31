#!/usr/bin/env bash
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)
homes=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../../data/homes" && pwd)

SCRIPTS_DIR=$scripts HOMES_DIR=$homes node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const {
  allowed, atDoor, BASE, BLOCKING, SLOPE, STEP, crossed, daylightKnown, doorRoutes, findings, mostStops,
  MOVING_SETTLED, NEAR_DOOR, pastDoor, SAME_POSE, settledFindings, SHORT_STRIDE, STOP_NOISE, stopFindings,
  stopsAllowed, stopsBetween, STOPS_PER_METRE, STRIDE, TIMES, POSE, POSE_MINUTES, poseFindings,
} =
  await import(
  pathToFileURL(path.join(process.env.SCRIPTS_DIR, 'brightness.mjs')).href
);

let passed = 0;
const check = (name, run) => {
  run();
  passed += 1;
  console.log(`ok    ${name}`);
};

const light = { sunLight: 1.6, environmentLight: 0.15, exposure: 1, lightsAtEye: 0, lampOutput: 9 };
const walk = (luminances, each = 0.15, state = light) =>
  luminances.map((luminance, i) => ({ x: i * each, z: 2, luminance, light: state }));

check('between two stops the brightness may change by 0.02 plus 1 a metre, at most 0.25 m apart', () => {
  assert.equal(BASE, 0.02);
  assert.equal(SLOPE, 1);
  assert.equal(STEP, 0.25);
  assert.ok(Math.abs(allowed(0.04) - 0.06) < 1e-12);
  assert.ok(Math.abs(allowed(0.2) - 0.22) < 1e-12);
});

check('a walk whose picture changes slowly passes', () => {
  assert.deepEqual(findings(walk([0.3, 0.31, 0.33, 0.36, 0.4, 0.44, 0.47, 0.5])), []);
});

check('the steepest stops of a real walk toward a door pass: the picture changes with the distance', () => {
  const real = [
    [0.468, 0.31, 0.2],
    [0.265, 0.196, 0.12],
    [0.35, 0.446, 0.19],
    [0.289, 0.219, 0.19],
    [0.407, 0.462, 0.18],
    [0.234, 0.273, 0.12],
    [0.354, 0.379, 0.12],
    [0.303, 0.308, 0.03],
    [0.313, 0.317, 0.02],
  ];
  for (const [from, to, apart] of real) assert.deepEqual(findings(walk([from, to], apart)), []);
});

check('a light that switches on over a short stride fails, and the finding says where', () => {
  const found = findings(walk([0.3, 0.31, 0.31, 0.52, 0.53, 0.53], 0.03));
  assert.equal(found.length, 1);
  assert.match(found[0], /from 0\.310 to 0\.520 between \(0\.06, 2\.00\) and \(0\.09, 2\.00\)/);
  assert.match(found[0], /0\.030 m apart: a change of 0\.210, more than 0\.050/);
});

check('it fails when it switches off again on the way back, too', () => {
  assert.equal(findings(walk([0.3, 0.52, 0.53, 0.52, 0.3], 0.03)).length, 2);
});

check('the same switch does not shrink with the step: the shorter the stride, the less is allowed', () => {
  assert.equal(findings(walk([0.3, 0.45], 0.1)).length, 1);
  assert.equal(findings(walk([0.3, 0.45], 0.04)).length, 1);
  assert.equal(findings(walk([0.3, 0.45], 0.01)).length, 1);
  assert.deepEqual(findings(walk([0.3, 0.45], 0.2)), []);
});

check('a change just inside what the step allows passes, one just outside fails', () => {
  assert.deepEqual(findings(walk([0.3, 0.3 + allowed(0.05) - 0.001], 0.05)), []);
  assert.equal(findings(walk([0.3, 0.3 + allowed(0.05) + 0.001], 0.05)).length, 1);
});

check('stops too far apart fail: a slow change must not hide in a long step', () => {
  const found = findings(walk([0.3, 0.31, 0.32], 0.4));
  assert.equal(found.length, 2);
  assert.match(found[0], /0\.40 m apart, more than 0\.25 m/);
});

check('a sun, an environment or an exposure that changes on the way fails', () => {
  for (const name of ['sunLight', 'environmentLight', 'exposure']) {
    const stops = walk([0.3, 0.3, 0.3]);
    stops[2] = { ...stops[2], light: { ...light, [name]: light[name] * 2 } };
    const found = findings(stops);
    assert.equal(found.length, 1, name);
    assert.match(found[0], new RegExp(`^${name} is `));
  }
});

check('a light at the eye fails', () => {
  const stops = walk([0.3, 0.3]);
  stops[1] = { ...stops[1], light: { ...light, lightsAtEye: 1 } };
  assert.match(findings(stops)[0], /^a light is at the eye at \(0\.15, 2\.00\)/);
});

check('a build that reports no light state is checked for the brightness only', () => {
  const stops = walk([0.3, 0.9], 0.15, null);
  assert.equal(daylightKnown(stops), false);
  assert.equal(findings(stops).length, 1);
  assert.equal(daylightKnown(walk([0.3])), true);
});

check('a stop is a doubling of the light, measured either way, and black counts as very dark', () => {
  assert.ok(Math.abs(stopsBetween(0.1, 0.2) - 1) < 1e-12);
  assert.ok(Math.abs(stopsBetween(0.2, 0.1) - 1) < 1e-12);
  assert.equal(stopsBetween(0.3, 0.3), 0);
  assert.ok(Number.isFinite(stopsBetween(0, 0.1)));
});

check('between two stops the light may change by 0.05 stops plus 0.5 a metre', () => {
  assert.equal(STOP_NOISE, 0.05);
  assert.equal(STOPS_PER_METRE, 0.5);
  assert.ok(Math.abs(stopsAllowed(0.2) - 0.15) < 1e-12);
});

const lit = (lights, each = 0.12) => lights.map((linear, i) => ({ x: i * each, z: 2, linear }));

check("a walk whose light changes by half a stop a metre passes, and names its steepest pair", () => {
  const { found, steepest } = stopFindings(lit([0.1, 0.1 * 2 ** 0.06, 0.1 * 2 ** 0.12, 0.1 * 2 ** 0.18]));
  assert.deepEqual(found, []);
  assert.ok(steepest.share > 0 && steepest.share < 1);
});

check("develop's phone walk into the corridor fails it: a stop's worth in 0.76 m", () => {
  const { found, steepest } = stopFindings(lit([0.04, 0.05, 0.06, 0.07, 0.08], 0.19));
  assert.ok(found.length > 0);
  assert.match(found[0], /stops, more than/);
  assert.ok(steepest.share > 1);
  assert.ok(found.some((f) => f.includes('1.00 stops')));
});

check('noise counts once over any span, so a slow climb cannot hide in short strides', () => {
  const climb = lit(Array.from({ length: 11 }, (_, i) => 0.1 * 2 ** (0.04 * i)), 0.04);
  for (let i = 1; i < climb.length; i++)
    assert.ok(stopsBetween(climb[i - 1].linear, climb[i].linear) < stopsAllowed(0.04));
  assert.ok(stopFindings(climb).found.length > 0);
});

check('coming back to the same place with another light fails, however short the walk', () => {
  const back = [...lit([0.1, 0.1]), { x: 0, z: 2, linear: 0.13 }];
  assert.equal(stopFindings(back).found.length, 2);
});

const frame = (luma, x = 0, moving = false) => ({ luma, x, z: 2, moving });
const strode = (moving, settled) => ({ x: settled.x, z: 2, strode: true, moving, settled });

check('moving against settled: within 3 % at the same pose passes, more fails and says where', () => {
  assert.equal(MOVING_SETTLED, 0.03);
  const fine = settledFindings([strode(frame(0.3, 0, true), frame(0.305))]);
  assert.deepEqual(fine.found, []);
  assert.ok(Math.abs(fine.largest - 0.005 / 0.305) < 1e-12);
  const pop = settledFindings([strode(frame(0.3, 0, true), frame(0.33))]);
  assert.equal(pop.found.length, 1);
  assert.match(pop.found[0], /while moving had brightness 0\.300 and the settled one 0\.330: 9\.1 %/);
});

check('moving against settled is not compared when no frame was drawn while moving, or at another pose', () => {
  assert.ok(SAME_POSE <= 0.02);
  const { found, unmeasured } = settledFindings([
    { x: 0, z: 2, strode: false, settled: frame(0.3) },
    strode(undefined, frame(0.3)),
    strode(frame(0.1, 0, true), frame(0.3, 0.05)),
  ]);
  assert.deepEqual(found, []);
  assert.equal(unmeasured.length, 2);
  assert.match(unmeasured[0], /no frame was drawn while moving/);
  assert.match(unmeasured[1], /0\.050 m from the settled one/);
});

check('only the old brightness step at noon blocks; the new limits and the dusk run report', () => {
  assert.deepEqual(BLOCKING, {
    step: { noon: true, dusk: false },
    stops: { noon: false, dusk: false },
    settled: { noon: false, dusk: false },
  });
  assert.deepEqual(Object.keys(TIMES), ['noon', 'dusk']);
});

check("noon is minute 780 of a June day and dusk minute 1170 of an equinox day, in the home's time", () => {
  const minute = (iso) => {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'CET', hourCycle: 'h23', hour: 'numeric', minute: 'numeric' })
      .formatToParts(new Date(iso));
    const read = (type) => Number(parts.find((p) => p.type === type).value);
    return read('hour') * 60 + read('minute');
  };
  assert.equal(minute(TIMES.noon), 780);
  assert.equal(minute(TIMES.dusk), 1170);
  assert.equal(new Date(TIMES.dusk).getUTCMonth(), 2);
});

const home = JSON.parse(readFileSync(path.join(process.env.HOMES_DIR, 'home.json'), 'utf8'));
const routes = doorRoutes(home);

check('the home gives two routes: through an inner door, and out through the apartment door', () => {
  assert.equal(routes.length, 2);
  assert.match(routes[0].name, /^from ".+" into ".+"$/);
  assert.match(routes[1].name, /^from ".+" out through ".+"$/);
});

check('a route starts in a room, ends past the door, and looks the way it goes', () => {
  const level = home.levels.find((l) => l.id === routes[0].levelId);
  for (const route of routes) {
    const [dx, dz] = [route.to[0] - route.from[0], route.to[1] - route.from[1]];
    const length = Math.hypot(dx, dz);
    assert.ok(length > 1.5 && length < 2.5, `${route.name}: ${length}`);
    assert.ok(Math.abs(-Math.sin(route.yaw) - dx / length) < 1e-9, route.name);
    assert.ok(Math.abs(-Math.cos(route.yaw) - dz / length) < 1e-9, route.name);
    assert.equal(route.y, level.elevation.value);
    const along = (p) => (p[0] - route.from[0]) * dx + (p[1] - route.from[1]) * dz;
    assert.ok(along(route.threshold) > 0 && along(route.threshold) < along(route.to), route.name);
  }
});

check('a walk there and back crosses the door twice', () => {
  const [route] = routes;
  const at = (t) => ({
    x: route.from[0] + (route.to[0] - route.from[0]) * t,
    z: route.from[1] + (route.to[1] - route.from[1]) * t,
  });
  assert.equal(crossed(route, [0, 0.3, 0.6, 1, 0.6, 0.3, 0].map(at)), 2);
  assert.equal(crossed(route, [0, 0.2, 0.3, 0.2, 0].map(at)), 0);
});

check('a point is measured from the door along the route, and found again from that measure', () => {
  for (const route of routes) {
    assert.ok(Math.abs(pastDoor(route, route.threshold)) < 1e-12);
    assert.ok(pastDoor(route, route.from) < 0 && pastDoor(route, route.to) > 0);
    for (const metres of [-0.1, 0.1, 0.5]) {
      assert.ok(Math.abs(pastDoor(route, atDoor(route, metres)) - metres) < 1e-9);
    }
    assert.equal(crossed(route, [-0.1, 0.1].map((m) => atDoor(route, m)).map(([x, z]) => ({ x, z }))), 1);
  }
});

check('a leg has a cap of stops that its strides cannot exceed, and a walk stays short', () => {
  assert.equal(SHORT_STRIDE, 0.04);
  assert.equal(STRIDE, 0.12);
  assert.equal(NEAR_DOOR, 0.1);
  const strides = (from, to) => {
    let [at, count] = [from, 0];
    const way = Math.sign(to - from);
    while ((to - at) * way > SHORT_STRIDE / 2) {
      at += way * (Math.abs(at) < NEAR_DOOR ? SHORT_STRIDE : STRIDE);
      count += 1;
    }
    return count;
  };
  for (const [from, to] of [[-0.35, 0.3], [0.3, -0.1], [-0.06, 0.06], [-0.9, 1.2], [0.05, 0.06]]) {
    assert.ok(strides(from, to) <= mostStops(from, to), `${from} to ${to}`);
    assert.equal(mostStops(from, to), mostStops(to, from));
  }
  assert.equal(mostStops(-0.35, 0.3), 11);
  assert.equal(mostStops(0.3, -0.1), 9);
  assert.ok(1 + mostStops(-0.35, 0.3) + mostStops(0.3, -0.1) <= 21);
});

check('a home without an apartment door has no route', () => {
  assert.deepEqual(doorRoutes({ ...home, apartments: [] }), []);
  assert.deepEqual(doorRoutes({ ...home, openings: [] }), []);
});

check('the calibration pose stands in the living room, at minutes 720 and 1170', () => {
  const room = home.rooms.find((r) => r.id === 'souterrain-living-room');
  assert.ok(room, 'the living room');
  assert.equal(room.levelId, POSE.levelId);
  const num = (v) => (typeof v === 'object' && v !== null ? v.value : v);
  const outline = room.outline.map((p) => [num(p.x), num(p.z)]);
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, zi] = outline[i];
    const [xj, zj] = outline[j];
    if (zi > POSE.z !== zj > POSE.z && POSE.x < ((xj - xi) * (POSE.z - zi)) / (zj - zi) + xi)
      inside = !inside;
  }
  assert.ok(inside, 'the pose inside the living room');
  assert.deepEqual(POSE_MINUTES, { noon: 720, dusk: 1170 });
});

check('the calibration pose reports both frames and the stops adaptation moved it by', () => {
  const line = poseFindings(720, { luma: 0.5, linear: 0.2 }, { luma: 0.4, linear: 0.1 });
  assert.match(line, /minute 720: mean grey 127\.5, light 0\.2000 with eye adaptation/);
  assert.match(line, /mean grey 102\.0, light 0\.1000 without \(\?adapt=off\): \+1\.00 stops$/);
  assert.match(poseFindings(1170, { luma: 0.2, linear: 0.05 }, { luma: 0.3, linear: 0.1 }), /-1\.00 stops$/);
});

console.log(`${passed} checks passed`);
JS
