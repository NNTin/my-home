import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiRequestError, failureOf } from '../api/request';
import { failed, problem, Said, technicalLine } from './problem';
import { ProblemNote } from './ProblemNote';

const SECRET = 'eyJhbGciOiJIUzI1NiJ9abcdefghijklmnopqrstuvwxyz0123456789';

describe('the technical line behind "Details"', () => {
  it('keeps the method, the path and the status of a failed request', () => {
    const error = new ApiRequestError(
      'GET /api/homes/home/photos?limit=500&offset=0 failed: Not here',
      404,
      {},
    );
    expect(problem('The photos could not be loaded.', error)).toEqual({
      sentence: 'The photos could not be loaded.',
      details: 'GET /api/homes/home/photos failed: Not here (404)',
    });
    expect(problem('x', failureOf(error)).details).toBe(
      'GET /api/homes/home/photos failed: Not here (404)',
    );
  });

  it('does not repeat a status the line already has', () => {
    const error = new ApiRequestError('GET /api/homes failed: 500', 500, undefined);
    expect(problem('x', error).details).toBe('GET /api/homes failed: 500');
  });

  it('never shows a query, a host, a token or a header', () => {
    expect(technicalLine(`GET https://example.test/api/x?token=${SECRET}#part failed`)).toBe(
      'GET /api/x failed',
    );
    expect(technicalLine(`/api/x?access_key=abc: signed out`)).toBe('/api/x signed out');
    expect(technicalLine(`Authorization: Bearer ${SECRET}`)).not.toContain(SECRET);
    expect(technicalLine(`authorization=abc123 refused`)).not.toContain('abc123');
    expect(technicalLine(`the key ${SECRET} was refused`)).toBe('the key … was refused');
    expect(technicalLine('https://example.test')).toBe('/');
  });

  it('is one line of a bounded length', () => {
    expect(technicalLine('a\n  b\tc')).toBe('a b c');
    expect(technicalLine('word '.repeat(200)).length).toBeLessThanOrEqual(241);
  });

  it('is left out when there is no cause, or the cause says only the sentence', () => {
    expect(problem('Not saved.')).toEqual({ sentence: 'Not saved.' });
    expect(problem('Not saved.', new Error('Not saved.'))).toEqual({ sentence: 'Not saved.' });
    expect(problem('Not saved.', 'the disk is full').details).toBe('the disk is full');
  });
});

describe('the sentence of a failure', () => {
  it('says what did not happen, and why when the failure has a meaning', () => {
    const gone = new ApiRequestError('GET /api/x failed: Not here', 404, {});
    expect(failed('It could not be loaded.', gone).sentence).toBe(
      'It could not be loaded. It is no longer there.',
    );
    expect(failed('It could not be loaded.', new TypeError('Failed to fetch')).sentence).toBe(
      'It could not be loaded. The server could not be reached.',
    );
    expect(failed('It could not be loaded.', new Error('boom'))).toEqual({
      sentence: 'It could not be loaded.',
      details: 'boom',
    });
  });

  it('names what the server refused, by its words or by its reason', () => {
    const large = new ApiRequestError('POST /api/x failed: 413', 413, undefined);
    expect(failed('The photo was not uploaded.', large).sentence).toBe(
      'The photo was not uploaded. It is too large.',
    );
    const unfit = new ApiRequestError('PUT /api/x failed: Too wide', 422, {
      statusCode: 422,
      error: 'Unprocessable Entity',
      message: 'Too wide',
    });
    expect(failed('Not saved.', unfit).sentence).toBe(
      'Not saved. The server refused it: Too wide.',
    );
  });

  it('is the page’s own sentence when the page said one, with nothing behind "Details"', () => {
    const own = new Said('Accept or reject your unsaved changes first.');
    expect(failed('The layout change did not go through.', own)).toEqual({
      sentence: 'Accept or reject your unsaved changes first.',
    });
  });
});

describe('an error on a page', () => {
  const failed = problem(
    'The furniture could not be loaded.',
    new ApiRequestError('GET /api/homes/home/placements failed: 500', 500, undefined),
  );

  it('says a sentence in plain words, with the technical line closed behind "Details"', () => {
    render(<ProblemNote problem={failed} className="error" />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('The furniture could not be loaded.');
    expect(alert).not.toHaveTextContent(/api|GET|500/);
    expect(alert.parentElement).toHaveClass('problem', 'error');
    expect(screen.getByText(/GET \/api\/homes\/home\/placements failed: 500/)).not.toBeVisible();
    const more = screen.getByRole('button', { name: 'Details' });
    expect(more).toHaveAttribute('expanded', 'false');

    fireEvent.click(more);
    expect(screen.getByText(/GET \/api\/homes\/home\/placements failed: 500/)).toBeVisible();
    expect(more).toHaveAttribute('expanded', 'true');

    fireEvent.click(more);
    expect(screen.getByText(/GET \/api\/homes\/home\/placements failed: 500/)).not.toBeVisible();
  });

  it('offers no "Details" when there is nothing technical to show', () => {
    render(<ProblemNote problem={problem('Not found in this home.')} role="status" />);
    expect(screen.getByRole('status')).toHaveTextContent('Not found in this home.');
    expect(screen.queryByRole('button', { name: 'Details' })).toBeNull();
  });
});

describe('the words of an error and of a notice', () => {
  const styles = readFileSync(join(process.cwd(), 'src/styles.css'), 'utf8');
  const bodyOf = (selector: string) => {
    const at = styles.indexOf(`\n${selector} {`);
    expect(at, selector).toBeGreaterThanOrEqual(0);
    return styles.slice(at, styles.indexOf('}', at));
  };

  it.each(['.problem', '.problem-details', '.signed-out', '.signed-out p'])(
    'wrap to as many lines as they need: %s',
    (selector) => {
      expect(bodyOf(selector)).not.toMatch(/nowrap|line-clamp|text-overflow|max-height/);
    },
  );

  it('break a long technical line instead of widening its panel', () => {
    expect(bodyOf('.problem-details')).toMatch(/overflow-wrap:\s*anywhere/);
  });
});
