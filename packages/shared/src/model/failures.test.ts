import { describe, expect, it } from 'vitest';
import {
  Conflict,
  CONFLICT_STATUS,
  FailureBody,
  Gone,
  GONE_STATUS,
  meaningOfStatus,
  Refused,
  REFUSED_STATUS,
  RefusedReason,
} from './failures';
import { ApiError } from './homes';
import { UseConflict } from './userdata';

describe('typed failures', () => {
  it('gives every status one meaning', () => {
    expect(meaningOfStatus(CONFLICT_STATUS)).toEqual({ kind: 'conflict' });
    expect(meaningOfStatus(GONE_STATUS)).toEqual({ kind: 'gone' });
    for (const reason of RefusedReason.options) {
      expect(meaningOfStatus(REFUSED_STATUS[reason])).toEqual({ kind: 'refused', reason });
    }
    expect(meaningOfStatus(401)).toEqual({ kind: 'refused', reason: 'invalid' });
    for (const status of [0, 200, 302, 500, 502, 503]) {
      expect(meaningOfStatus(status)).toEqual({ kind: 'offline' });
    }
  });

  it('keeps the fields the previous web bundle reads', () => {
    const conflict: Conflict = {
      statusCode: 409,
      error: 'Conflict',
      message: 'Version 0 is stale',
      kind: 'conflict',
      currentVersion: 1,
      conflicts: ['version'],
    };
    expect(UseConflict.parse(conflict)).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: 'Version 0 is stale',
      currentVersion: 1,
      conflicts: ['version'],
    });
    const refused: Refused = {
      statusCode: 422,
      error: 'Unprocessable Entity',
      message: 'Too wide',
      issues: [{ path: 'params', message: 'Too wide' }],
      kind: 'refused',
      reason: 'unfit',
    };
    expect(ApiError.parse(refused).issues).toEqual(refused.issues);
    const gone: Gone = { statusCode: 404, error: 'Not Found', message: 'No', kind: 'gone' };
    expect(ApiError.parse(gone).message).toBe('No');
  });

  it('reads a body by its kind and refuses one without', () => {
    expect(
      FailureBody.parse({
        statusCode: 409,
        error: 'Conflict',
        message: 'Already exists',
        kind: 'conflict',
        conflicts: [],
      }),
    ).toMatchObject({ kind: 'conflict', conflicts: [] });
    expect(
      FailureBody.safeParse({ statusCode: 409, error: 'Conflict', message: 'Old api' }).success,
    ).toBe(false);
    expect(
      FailureBody.safeParse({
        statusCode: 400,
        error: 'Bad Request',
        message: 'A reason of a later version',
        kind: 'refused',
        reason: 'later',
      }).success,
    ).toBe(false);
  });
});
