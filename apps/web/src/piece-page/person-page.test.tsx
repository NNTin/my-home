import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { modelRow } from '../models/assets';
import { loadModel } from '../models/load';
import { testModel } from '../test/models';
import { openPiece } from '../test/piecePage';
import { startPhaseOf } from './ClipPlayground';
import { animationsFor } from './petAnimations';

vi.mock('../models/load', () => ({ loadModel: vi.fn(async () => testModel()) }));
vi.mock('./PersonPreview', () => ({
  PersonPreview: ({
    choice,
    playing,
    progressRef,
  }: {
    choice: { id: string };
    playing: boolean;
    progressRef: { current: number };
  }) => (
    <div data-testid="preview">
      {choice.id} {playing ? 'playing' : 'still'} {progressRef.current.toFixed(2)}
    </div>
  ),
}));

const path = '/catalog/people/ada?home=mock-home';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

it('offers every clip of the person, in the order of the labels, and no petting', () => {
  const row = modelRow('person.ada');
  if (!row) throw new Error('Missing Ada');
  const choices = animationsFor(row);
  expect(choices.map((c) => c.label)).toEqual([
    'Idle',
    'Walk',
    'Sit down',
    'Sit',
    'Stand up',
    'Type',
    'Read',
    'Nod',
    'Meet',
    'Wave',
    'Lie down',
  ]);
});

it('reads ?frame= as seconds into the clip, held between its start and end', () => {
  const choice = { id: 'type', label: 'Type', seconds: 0.8, loop: true };
  expect(startPhaseOf(choice, '0.4')).toBeCloseTo(0.5);
  expect(startPhaseOf(choice, '9')).toBe(1);
  expect(startPhaseOf(choice, '-1')).toBe(0);
  expect(startPhaseOf(choice, 'soon')).toBe(0);
  expect(startPhaseOf(choice, '')).toBe(0);
  expect(startPhaseOf(choice, null)).toBe(0);
});

it('opens a clip at a frame, still, and keeps only the clip on the link once another is chosen', async () => {
  openPiece(`${path}&animation=wave&frame=0.8`, {}, { editing: false });
  expect(await screen.findByTestId('preview')).toHaveTextContent('wave still 0.50');
  expect(screen.getByRole('heading', { level: 1, name: 'Ada' })).toBeVisible();
  expect(screen.getByText('0.80 / 1.60 s')).toBeVisible();
  expect(vi.mocked(loadModel)).toHaveBeenCalledWith('person.ada', expect.any(String));
  const choices = within(screen.getByRole('group', { name: 'Animations' }));
  fireEvent.click(choices.getByRole('button', { name: 'Type' }));
  expect(screen.getByTestId('preview')).toHaveTextContent('type playing 0.00');
  expect(location.pathname + location.search).toBe(`${path}&animation=type`);
  expect(screen.getByText(/on a seat 52 cm high, the hands on keys 84 cm high/)).toBeVisible();
});

it('names the licence and the sources the model is made from', async () => {
  openPiece(path, {}, { editing: false });
  const sources = within(await screen.findByRole('region', { name: 'Source and licence' }));
  expect(sources.getByText(/The model is CC0 1\.0/)).toBeVisible();
  expect(
    sources.getByRole('link', { name: 'Quaternius, Universal Base Characters (Standard)' }),
  ).toHaveAttribute('href', 'https://quaternius.itch.io/universal-base-characters');
  expect(
    sources.getByRole('link', { name: 'Quaternius, Universal Animation Library (Standard)' }),
  ).toHaveAttribute('href', 'https://quaternius.itch.io/universal-animation-library');
});

it('says when the model did not load, and keeps the sources', async () => {
  vi.mocked(loadModel).mockRejectedValueOnce(new Error('offline'));
  openPiece(path, {}, { editing: false });
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load Ada’s model.');
  expect(screen.getByRole('region', { name: 'Source and licence' })).toBeVisible();
});
