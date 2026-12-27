import { cornerSide } from '@my-home/shared';
import { GLASS, LACQUER } from '../../cabinet';
import { box, colorParam, cylinder, dimension, numberParam, rod, slab } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { sizeOf } from '../../furniture/size';

const PROFILE = 0.03;
const PANE = 0.008;
const RAIL = { bottom: 1.0, under: 0.05, off: 0.05, room: 0.15, near: 0.15 };
const SLIDER = { across: 0.04, high: 0.06, up: 0.35 };
const HANDLE = { height: 1.05, off: 0.045, fromEdge: 0.08 };
const BORDER = 0.08;
const TRIM = 0.012;
const DOOR = 0.5;
const BRACE = { reach: 0.3, gauge: 0.014, under: 0.02 };
const DRAIN = { gauge: 0.07, off: 0.07, share: 0.7, fromBack: 0.02, fromGlass: 0.13 };
const MIXER = { out: 0.14, plate: 0.03, length: 0.32, valve: 0.045, under: 0.1 };
const HAND = { gauge: 0.03, length: 0.2, at: 0.09, hose: 0.012, drop: 0.5, hoseAt: -0.13 };

interface Run {
  length: number;
  at: (along: number, out: number) => [number, number];
  size: (along: number, across: number, height: number) => Part['size'];
  overlap: number;
}

function layout(values: Parameters<typeof sizeOf>[0]) {
  const { width: w, depth: d, height: h } = sizeOf(values);
  const open = -cornerSide(values);
  const step = numberParam(values, 'step');
  const border = step > 0 ? BORDER : 0;
  const gx = open * (w / 2 - border - PROFILE / 2);
  const gz = d / 2 - border - PROFILE / 2;
  const front: Run = {
    length: w - border,
    at: (along, out) => [open * (along - w / 2), gz + out],
    size: (along, across, height) => [along, height, across],
    overlap: PANE / 2,
  };
  const side: Run = {
    length: d - border,
    at: (along, out) => [gx + open * out, along - d / 2],
    size: (along, across, height) => [across, height, along],
    overlap: -PANE / 2,
  };
  return { w, d, h, open, step, border, front, side };
}

export default definePiece({
  id: 'bath.shower',
  parts: (values) => {
    const { w, d, h, open, step, border, front, side } = layout(values);
    const metal = colorParam(values, 'metalColor');
    const glass = colorParam(values, 'glassColor');
    const tile = colorParam(values, 'stepColor');
    const corner = String(values.entry) === 'corner';
    const pane: Part['material'] = {
      ...GLASS,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      castShadow: false,
    };
    const chrome = (center: Part['center'], size: Part['size']) =>
      box(center, size, metal, 'frame', LACQUER);
    const tall = h - step;
    const middle = step + tall / 2;
    const wall = -d / 2 + RAIL.off;
    const rail = { bottom: step + RAIL.bottom, top: h - RAIL.under };

    const post = (run: Run, along: number) => {
      const [x, z] = run.at(along, 0);
      return chrome([x, middle, z], [PROFILE, tall, PROFILE]);
    };
    const sheet = (run: Run, from: number, to: number) => {
      const [x, z] = run.at((from + to) / 2, 0);
      return box([x, middle, z], run.size(to - from, PANE, tall), glass, 'glass', pane);
    };
    const handle = (run: Run, along: number) => {
      const y = step + HANDLE.height;
      const [x, z] = run.at(along, HANDLE.off);
      const [sx, sz] = run.at(along, HANDLE.off / 2 + 0.0005);
      return [
        chrome([x, y, z], [0.014, 0.26, 0.014]),
        ...[-0.1, 0.1].map((dy) => chrome([sx, y + dy, sz], run.size(0.014, 0.038, 0.014))),
      ];
    };
    const brace = (run: Run, hinge: number) => {
      const reach = Math.min(BRACE.reach, hinge - PROFILE);
      const [x1, z1] = run.at(reach, 0);
      const [x2, z2] = run.at(BRACE.gauge, -reach + BRACE.gauge);
      return {
        ...chrome(
          [(x1 + x2) / 2, h - BRACE.under, (z1 + z2) / 2],
          [Math.hypot(x2 - x1, z2 - z1), BRACE.gauge, BRACE.gauge],
        ),
        rotationY: Math.atan2(z1 - z2, x2 - x1),
      };
    };
    const sideWall = -open * (w / 2);
    const channel = d - border - DRAIN.fromBack - DRAIN.fromGlass;
    const drain =
      String(values.drain) === 'side'
        ? chrome(
            [sideWall + open * DRAIN.off, step + 0.003, -d / 2 + DRAIN.fromBack + channel / 2],
            [DRAIN.gauge, 0.006, channel],
          )
        : chrome([0, step + 0.003, -d / 2 + DRAIN.off], [w * DRAIN.share, 0.006, DRAIN.gauge]);
    const onSide = String(values.mixer) === 'side';
    const mixerAt = Math.min(step + numberParam(values, 'mixerHeight'), h - MIXER.under);
    const valve = mixerAt - MIXER.plate / 2 - MIXER.valve / 2;
    const hung = valve - MIXER.valve / 2;
    const out = sideWall + open * (MIXER.out - MIXER.valve / 2 - 0.02);
    const fitting = (part: Part): Part => ({ ...part, material: LACQUER });
    const mixer: Part[] = onSide
      ? [
          box(
            [sideWall + (open * MIXER.out) / 2, mixerAt, 0],
            [MIXER.out, MIXER.plate, MIXER.length],
            metal,
            'detail',
            LACQUER,
          ),
          rod([out, valve, 0], MIXER.valve, MIXER.length - 0.02, metal, 'detail', 'z', LACQUER),
          fitting(
            cylinder(
              [out, hung - HAND.length / 2, HAND.at],
              HAND.gauge,
              HAND.length,
              metal,
              'detail',
            ),
          ),
          fitting(
            cylinder(
              [out, hung - HAND.drop / 2, HAND.hoseAt],
              HAND.hose,
              HAND.drop,
              metal,
              'detail',
            ),
          ),
        ]
      : [];
    const half = PROFILE / 2;
    const hingeOf = (run: Run) => run.length - half - Math.min(DOOR, 0.6 * run.length);

    const trim = Math.min(TRIM, step / 2);
    const raised: Part[] =
      step > 0
        ? [
            box([0, (step - trim) / 2, 0], [w, step - trim, d], tile, 'body', LACQUER),
            box(
              [(-open * trim) / 2, step - trim / 2, -trim / 2],
              [w - trim, trim, d - trim],
              tile,
              'body',
              LACQUER,
            ),
            box([0, step - trim / 2, d / 2 - trim / 2], [w, trim, trim], metal, 'detail', LACQUER),
            box(
              [open * (w / 2 - trim / 2), step - trim / 2, -trim / 2],
              [trim, trim, d - trim],
              metal,
              'detail',
              LACQUER,
            ),
          ]
        : [];

    const frame: Part[] = corner
      ? [
          post(front, half),
          post(front, hingeOf(front)),
          post(side, hingeOf(side)),
          post(side, half),
          ...[front, side].flatMap((run) => [
            ...handle(run, run.length - half - HANDLE.fromEdge),
            brace(run, hingeOf(run)),
          ]),
        ]
      : [
          post(front, half),
          post(front, front.length - half),
          post(side, half),
          ...handle(side, side.length / 2),
        ];
    const panes: Part[] = corner
      ? [front, side].flatMap((run) => [
          sheet(run, PROFILE, hingeOf(run) - half),
          sheet(run, hingeOf(run) + half, run.length - half + run.overlap),
        ])
      : [
          sheet(front, PROFILE, front.length - PROFILE),
          sheet(side, PROFILE, side.length - PROFILE),
        ];

    const riser = String(values.rail) === 'side';
    const from = Math.max(
      RAIL.near,
      Math.min(numberParam(values, 'railFrom'), w - border - RAIL.room),
    );
    const railX = riser ? sideWall + open * from : 0;
    const carried: Part[] = riser
      ? [
          box(
            [railX, rail.bottom + SLIDER.up, wall],
            [SLIDER.across, SLIDER.high, SLIDER.across],
            metal,
            'detail',
            LACQUER,
          ),
        ]
      : [
          rod([0, rail.top - 0.011, wall + 0.15], 0.022, 0.3, metal, 'detail', 'z', LACQUER),
          slab(
            [0, rail.top - 0.03, wall + 0.3],
            [0.22, 0.016, 0.22],
            0.03,
            metal,
            'detail',
            LACQUER,
          ),
        ];

    return [
      drain,
      {
        ...cylinder(
          [railX, (rail.bottom + rail.top) / 2, wall],
          0.022,
          rail.top - rail.bottom,
          metal,
          'detail',
        ),
        material: LACQUER,
      },
      ...(onSide
        ? []
        : [rod([railX, rail.bottom + 0.1, wall], 0.045, 0.28, metal, 'detail', 'x', LACQUER)]),
      ...carried,
      ...[rail.bottom + 0.03, rail.top - 0.08].map((y) =>
        rod([railX, y, -d / 2 + RAIL.off / 2], 0.018, RAIL.off, metal, 'detail', 'z', LACQUER),
      ),
      ...mixer,
      ...raised,
      ...frame,
      ...panes,
    ];
  },
  dimensions: (values) => {
    const { w, d, h, open, step, border } = layout(values);
    const glass = open * (w / 2 - border);
    return [
      dimension([-w / 2, 0, d / 2], [w / 2, 0, d / 2], w, 'Width'),
      dimension([w / 2, 0, d / 2], [w / 2, 0, -d / 2], d, 'Depth'),
      dimension([glass, 0, -d / 2], [glass, h, -d / 2], h, 'Top of the glass'),
      ...(step > 0
        ? [
            dimension(
              [open * (w / 2), 0, d / 2],
              [open * (w / 2), step, d / 2],
              step,
              'Step height',
            ),
          ]
        : []),
    ];
  },
});
