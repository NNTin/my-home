import { HomeModel } from '@my-home/shared';
import type { LiveEntity } from '@my-home/shared/live';
import { render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import { buildHome } from '../builder/buildHome';
import { furniture } from '../catalog/furniture';
import { createContext } from '../editor/operations';
import { applyLiveMessage } from '../live-feed/feed';
import { LiveAgentsSlot } from '../live/agents-slot';
import { beginLoading, resetLoadingForTests, stopLoading } from '../loading/loading';
import { AgentsInScene } from './AgentSlots';

const layer = vi.hoisted(() => ({ requested: 0 }));
vi.mock('../agents/agent-layer', () => {
  layer.requested += 1;
  return {
    default: () => <span data-testid="staff" />,
    LiveAgents: () => <span data-testid="live-agents" />,
  };
});

const agent: LiveEntity = {
  entityId: 'agent-00001',
  category: 'agent',
  source: 'synthetic',
  pose: { position: { x: 3.6, y: 0, z: -9.53 }, yaw: 0, levelId: 'ground-floor' },
  agent: { slot: 1, role: 'worker', activity: 'code', spotId: 'ground-floor-desk-1:1' },
  updatedAt: '2026-12-28T10:00:00.000Z',
};

const home = HomeModel.parse(structuredClone(realHomeJson));
const scene = buildHome(home);
const inputs = { model: home, ctx: createContext(home, furniture), items: [] };

afterEach(() => {
  act(() => applyLiveMessage({ type: 'snapshot', entities: [] }));
  resetLoadingForTests();
});

describe('the agent layer', () => {
  it('is fetched only once the loading screen has gone, though the feed has an agent and the home its staff', async () => {
    beginLoading('viewer');
    act(() => applyLiveMessage({ type: 'snapshot', entities: [agent] }));
    render(
      <>
        <LiveAgentsSlot inputs={inputs} scene={scene} />
        <AgentsInScene staff={{ model: home, placements: [] }} levels={scene.levels} />
      </>,
    );
    for (let round = 0; round < 10; round += 1) await act(async () => undefined);
    expect(layer.requested).toBe(0);
    expect(screen.queryByTestId('live-agents')).toBeNull();

    act(() => stopLoading());
    expect(await screen.findByTestId('live-agents')).toBeInTheDocument();
    expect(await screen.findByTestId('staff')).toBeInTheDocument();
    expect(layer.requested).toBe(1);
  });
});
