import { doorSwings, type HomeModel, type ParamValues } from '@my-home/shared';
import { median, p95 } from '../../hands/stats';
import type { PlanTransform } from '../frame';
import { depthOf, depthSampler } from '../xr-scan';
import { fitDoors, type DoorFit } from './fit';
import { raysOf } from './rays';
import { doorSender, type Observe } from './send';
import { DoorWatch } from './watch';

export const DOORS_EVERY = 6;

export interface DoorsOptions {
  home: HomeModel;
  overrides: ReadonlyMap<string, ParamValues>;
  levelId: string | undefined;
  observe?: Observe;
}

export interface DoorsWhere {
  frame: XRFrame | null;
  plan: PlanTransform | null;
  floorY: number;
  checked: boolean;
}

const ms = (value: number | null) => (value === null ? 'not measured' : `${value.toFixed(1)} ms`);

export function startDoors({ home, overrides, levelId, observe }: DoorsOptions) {
  const list = [...overrides].map(([useId, params]) => ({ useId, params }));
  const swings = doorSwings(home, list).filter((swing) => swing.levelId === levelId);
  const watch = new DoorWatch();
  const sender = doorSender(home.id, (openingId) => watch.failed(openingId), observe);
  const took: number[] = [];
  const last = new Map<string, DoorFit & { checks: number }>();
  let sendings = 0;
  let angles: ReadonlyMap<string, number> = new Map();

  return {
    frame(xrView: XRView, frames: number, { frame, plan, floorY, checked }: DoorsWhere) {
      if (!swings.length || !frame || !plan || !checked || frames % DOORS_EVERY !== 0) return;
      const info = depthOf(frame, xrView);
      if (!info) return;
      const from = performance.now();
      const fits = fitDoors(
        swings,
        raysOf({
          projection: xrView.projectionMatrix,
          transform: xrView.transform.matrix,
          floorY,
          plan,
          depth: depthSampler(info),
        }),
      );
      took.push(performance.now() - from);
      const now = Date.now();
      for (const fit of fits) {
        last.set(fit.openingId, { ...fit, checks: (last.get(fit.openingId)?.checks ?? 0) + 1 });
        const door = watch.see(fit, now);
        if (!door) continue;
        sendings++;
        angles = new Map(angles).set(door.openingId, door.angle);
        sender.send(door);
      }
    },
    get angles(): ReadonlyMap<string, number> {
      return angles;
    },
    get text(): string {
      return swings.length ? `Doors: ${sendings} sent` : '';
    },
    finish(): string[] {
      sender.stop();
      return [
        `- doors in AR: ${swings.length} on this level; ${took.length} checks, ${ms(median(took))} median, ${ms(p95(took))} p95 each; ${sendings} to send, ${sender.sent} sent, ${sender.failed} failed`,
        ...[...last.values()].map(
          (fit) =>
            `- door ${fit.openingId}: last ${fit.angle.toFixed(1)}° at confidence ${fit.confidence.toFixed(2)}, seen in ${fit.checks} checks`,
        ),
      ];
    },
  };
}
