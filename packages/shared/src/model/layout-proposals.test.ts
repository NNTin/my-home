import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HomeModel } from './home-model';
import {
  accept,
  decide,
  LayoutProposal,
  outcomeOf,
  type PendingProposal,
} from './layout-proposals';

const home = HomeModel.parse(
  JSON.parse(readFileSync(new URL('../../test-fixtures/mock-home.json', import.meta.url), 'utf8')),
);

const pending: PendingProposal = {
  id: 'proposal-1',
  version: 2,
  baseRevision: 'r-1',
  before: home,
  after: home,
  affected: [],
  operations: [],
  placements: [],
  consequences: [],
  source: { kind: 'manual' },
  status: 'pending',
};
const accepted = accept(pending, 'r-2', { 'draft-1': 'placement-1' });
const rejected = decide(pending, { action: 'reject', version: 2 });

describe('a layout proposal', () => {
  it('carries what its status needs, and nothing else', () => {
    expect(LayoutProposal.safeParse(pending).success).toBe(true);
    expect(LayoutProposal.safeParse(accepted).success).toBe(true);
    expect(LayoutProposal.safeParse({ ...pending, acceptedRevision: 'abc' }).success).toBe(false);
    const unrevised = Object.fromEntries(
      Object.entries(accepted).filter(([key]) => key !== 'acceptedRevision'),
    );
    expect(LayoutProposal.safeParse(unrevised).success).toBe(false);
    expect(LayoutProposal.safeParse({ ...pending, status: 'rejected' }).success).toBe(false);
    expect(
      LayoutProposal.safeParse({ ...pending, status: 'rejected', reason: 'returned-to-git' })
        .success,
    ).toBe(true);
  });
});

describe('deciding a proposal', () => {
  it('accepts a pending proposal once its revision and placements are known', () => {
    expect(decide(pending, { action: 'accept', version: 2 })).toEqual({
      kind: 'accept',
      proposal: pending,
    });
    expect(accepted).toMatchObject({
      status: 'accepted',
      acceptedRevision: 'r-2',
      createdPlacements: { 'draft-1': 'placement-1' },
      operations: pending.operations,
    });
    expect(outcomeOf(accepted)).toEqual({
      status: 'accepted',
      acceptedRevision: 'r-2',
      createdPlacements: { 'draft-1': 'placement-1' },
    });
  });

  it('rejects a pending proposal for the owner', () => {
    expect(rejected).toEqual({
      kind: 'reject',
      proposal: { ...pending, status: 'rejected', reason: 'owner' },
    });
    if (rejected.kind === 'reject')
      expect(outcomeOf(rejected.proposal)).toEqual({ status: 'rejected', reason: 'owner' });
    expect(outcomeOf(pending)).toEqual({ status: 'pending' });
  });

  it('answers the same decision again with the proposal as it is', () => {
    expect(decide(accepted, { action: 'accept', version: 2 })).toEqual({
      kind: 'repeated',
      proposal: accepted,
    });
    if (rejected.kind !== 'reject') throw new Error('expected a rejection');
    const returned = { ...rejected.proposal, reason: 'returned-to-git' as const };
    expect(decide(returned, { action: 'reject', version: 2 })).toEqual({
      kind: 'repeated',
      proposal: returned,
    });
  });

  it('refuses the other decision on a decided proposal', () => {
    expect(decide(accepted, { action: 'reject', version: 2 })).toEqual({
      kind: 'conflict',
      message: 'This proposal has already been accepted',
    });
    if (rejected.kind !== 'reject') throw new Error('expected a rejection');
    expect(decide(rejected.proposal, { action: 'accept', version: 2 })).toEqual({
      kind: 'conflict',
      message: 'This proposal has already been rejected',
    });
  });
});
