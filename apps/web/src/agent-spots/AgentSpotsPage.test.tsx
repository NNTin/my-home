import { HomeId, HomeModel, HomeSeed, LevelId } from '@my-home/shared';
import { agentSpots } from '@my-home/shared/activity-spots';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import realSeedJson from '../../../../data/homes/home.seed.json';
import { fetchBootstrap } from '../api';
import { testPlacement } from '../test/fixtures';
import AgentSpotsPage from './AgentSpotsPage';
import { agentSpotsApi } from '../api/agent-spots';
import type { SpotsInput } from './spots-check';

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  fetchBootstrap: vi.fn(),
}));
vi.mock('../api/agent-spots', () => ({ agentSpotsApi: { get: vi.fn() } }));
vi.mock('./spots-client', async () => {
  const { checkSpots } = await import('./spots-check');
  return {
    spotsClient: (input: SpotsInput) => {
      const checker = checkSpots(input);
      return {
        checked: Promise.resolve(checker.checked),
        path: (from: string, to: string) => Promise.resolve(checker.path(from, to)),
        close: () => {},
      };
    },
  };
});

const model = HomeModel.parse({
  ...structuredClone(realHomeJson),
  agents: [{ id: 'ada', name: 'Ada', spot: 'first-floor-hallway-wait' }],
});
const placements = HomeSeed.parse(realSeedJson).placements.map((p) =>
  testPlacement({
    id: p.id,
    homeId: HomeId.parse('home'),
    typeId: p.typeId,
    name: p.name ?? p.id,
    levelId: LevelId.parse(p.levelId),
    roomId: null,
    position: p.position,
    rotationY: p.rotationY,
    mounting: p.mounting ?? 'floor',
    elevation: p.elevation ?? 0,
    params: { ...p.params },
  }),
);
const answer = agentSpots(model, placements);

const serve = () => {
  vi.mocked(fetchBootstrap).mockResolvedValue({ homes: [], home: { model, placements } });
  vi.mocked(agentSpotsApi.get).mockResolvedValue(answer);
};

afterEach(() => vi.clearAllMocks());

const plan = (level: string) => {
  const figure = document.querySelector(`[data-level="${level}"]`);
  if (!(figure instanceof HTMLElement)) throw new Error(`no plan of ${level}`);
  return figure;
};

describe('the agent spots page', () => {
  it('draws every spot of both floors with its activity and facing, and the agents', async () => {
    serve();
    render(<AgentSpotsPage />);
    await screen.findByText(
      'Every spot is valid and reachable from the entrance.',
      {},
      { timeout: 20000 },
    );
    expect(screen.getByRole('heading', { name: 'Agent spots' })).toBeDefined();
    expect(screen.getByText(`${answer.spots.length} spots, 1 agents`)).toBeDefined();
    for (const level of ['ground-floor', 'first-floor'])
      expect(plan(level).querySelectorAll('[data-spot]').length).toBe(
        answer.spots.filter((s) => s.levelId === level).length,
      );
    expect(document.querySelectorAll('[data-level="souterrain"]').length).toBe(0);
    const wait = plan('first-floor').querySelector('[data-spot="first-floor-hallway-wait"]');
    expect(wait?.querySelector('line')).not.toBeNull();
    expect(wait?.textContent).toBe('⏳');
    expect(plan('first-floor').querySelector('[data-agent="ada"]')).not.toBeNull();
    expect(agentSpotsApi.get).toHaveBeenCalledWith('home', expect.any(AbortSignal));
  }, 30000);

  it('draws a path between two chosen spots over both floors', async () => {
    serve();
    render(<AgentSpotsPage />);
    const to = await screen.findByLabelText('To', {}, { timeout: 20000 });
    const control = answer.spots.find((s) => s.roomId === 'first-floor-control-room');
    if (!control) throw new Error('no control room spot');
    fireEvent.change(to, { target: { value: control.id } });
    expect(await screen.findByText(/ m over ground-floor, first-floor$/)).toBeDefined();
    expect(plan('ground-floor').querySelector('.agent-path')).not.toBeNull();
    expect(plan('first-floor').querySelector('.agent-path')).not.toBeNull();
    const wait = within(plan('first-floor')).getByRole('button', {
      name: 'first-floor-hallway-wait: wait, stand',
    });
    fireEvent.click(wait);
    expect(screen.getByText('Choose two spots, or click them on the plans.')).toBeDefined();
    fireEvent.click(
      within(plan('first-floor')).getByRole('button', { name: /^first-floor-stair-arrival/ }),
    );
    expect(await screen.findByText(/ m over first-floor$/)).toBeDefined();
  }, 30000);

  it('says why when the spots cannot be loaded', async () => {
    vi.mocked(fetchBootstrap).mockRejectedValue(new Error('The api is not reachable'));
    render(<AgentSpotsPage />);
    expect((await screen.findByRole('alert')).textContent).toBe('The api is not reachable');
  });
});
