import type { DeviceClass, HomeModel, SpotPlacement } from '@my-home/shared';
import { useMemo } from 'react';
import type { LevelView } from '../actors/levels';
import { chunkLoaded } from '../published/states';
import { AgentFigures } from './AgentFigures';
import { placedAgents } from './figure';

export { LiveAgents } from './live-agents';

chunkLoaded('agent-layer');

export interface AgentStaff {
  model: Pick<HomeModel, 'apartments' | 'levels' | 'rooms' | 'spots' | 'agents'>;
  placements: readonly SpotPlacement[];
}

export default function AgentLayer({
  staff,
  levels,
  visibility,
  device,
}: {
  staff: AgentStaff;
  levels: LevelView['levels'];
  visibility?: Pick<LevelView, 'maxLevelIndex' | 'hiddenLevels'> | undefined;
  device?: DeviceClass | undefined;
}) {
  const { model, placements } = staff;
  const agents = useMemo(() => placedAgents(model, placements), [model, placements]);
  return <AgentFigures agents={agents} levels={levels} visibility={visibility} device={device} />;
}
