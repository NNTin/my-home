import type { HistoryEntry, Placement } from '@my-home/shared';
import type { UsesApi } from '../api';
import type { Failure } from '../api/request';
import { attempt } from '../save';
import { failed, problem, type Problem } from '../problem/problem';
import { canonical } from './placementEdits';

export type HistoryClient = Pick<UsesApi, 'history' | 'undo'>;

export const SESSION_LIMIT = 200;

interface Step {
  useId: string;
  entryId?: string;
  written?: Placement;
}

const stateOf = (p: Placement): Record<string, unknown> => ({
  name: p.name,
  params: p.params,
  levelId: p.levelId,
  roomId: p.roomId,
  position: p.position,
  rotationY: p.rotationY,
  mounting: p.mounting,
  elevation: p.elevation,
  removed: p.trash !== null,
});

const wrote = (entry: HistoryEntry, p: Placement) => {
  if (entry.useKind !== 'placement' || entry.action === 'undo') return false;
  if (entry.undoneById !== null) return false;
  if (!entry.after) return false;
  const state = stateOf(p);
  return Object.entries(entry.after).every(
    ([key, value]) => canonical(value) === canonical(state[key]),
  );
};

const GONE = problem('This change can no longer be undone here: the piece’s History has it.');

function undoProblem(failure: Failure): Problem {
  if (failure.kind === 'conflict') {
    return problem(
      failure.conflicts.includes('already undone')
        ? 'Already undone.'
        : 'Changed again later, by you or elsewhere: undo the later change first.',
    );
  }
  return failed('The change could not be undone.', failure);
}

export class SessionUndo {
  private past: Step[] = [];
  private future: Step[] = [];

  constructor(
    private readonly homeId: string,
    private readonly client: HistoryClient,
    private readonly onChange: () => void,
  ) {}

  get canUndo() {
    return this.past.length > 0;
  }

  get canRedo() {
    return this.future.length > 0;
  }

  written(placement: Placement) {
    this.past = [...this.past, { useId: placement.id, written: placement }].slice(-SESSION_LIMIT);
    this.future = [];
    this.onChange();
  }

  undo(): Promise<Problem | undefined> {
    return this.step('past');
  }

  redo(): Promise<Problem | undefined> {
    return this.step('future');
  }

  private async entryOf(step: Step): Promise<string | undefined> {
    if (step.entryId) return step.entryId;
    const written = step.written;
    if (!written) return undefined;
    const { items } = await this.client.history(this.homeId, step.useId);
    return items.find((entry) => wrote(entry, written))?.id;
  }

  private async step(from: 'past' | 'future'): Promise<Problem | undefined> {
    const step = this[from].at(-1);
    if (!step) return undefined;
    this[from] = this[from].slice(0, -1);
    this.onChange();
    let entryId: string | undefined;
    try {
      entryId = await this.entryOf(step);
    } catch (err) {
      this[from] = [...this[from], step];
      this.onChange();
      return failed('The history could not be loaded.', err);
    }
    if (!entryId) return GONE;
    const found = entryId;
    const outcome = await attempt(() => this.client.undo(this.homeId, step.useId, found));
    if (outcome.failure) {
      if (outcome.failure.kind === 'gone') return GONE;
      if (outcome.failure.kind !== 'conflict') {
        this[from] = [...this[from], { ...step, entryId: found }];
        this.onChange();
      }
      return undoProblem(outcome.failure);
    }
    const to = from === 'past' ? 'future' : 'past';
    this[to] = [...this[to], { useId: step.useId, entryId: outcome.saved.entry.id }];
    this.onChange();
    return undefined;
  }
}
