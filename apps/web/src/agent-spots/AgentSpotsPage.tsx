import type { HomeAgent } from '@my-home/shared';
import type { ActivitySpot } from '@my-home/shared/activity-spots';
import { useEffect, useMemo, useState } from 'react';
import { chunkLoaded } from '../published/states';
import { inScope } from '../scope/scope';
import { href, keptQuery, Link, useDocumentTitle } from '../routing';
import type { AgentPath } from '../agents/nav';
import { ACTIVITY_ICONS, facingEnd, levelPlans, pathOnLevel, type LevelPlan } from './plan';
import { useAgentSpotsData, useCheckedSpots, type Checked } from './useAgentSpots';
import './agent-spots.css';

chunkLoaded('agent-spots-page');

const homeFromUrl = () => new URLSearchParams(window.location.search).get('home');

interface PlanProps {
  plan: LevelPlan;
  spots: readonly ActivitySpot[];
  agents: readonly HomeAgent[];
  path: AgentPath | undefined;
  chosen: readonly (string | undefined)[];
  onPick(id: string): void;
}

function SpotMark({
  spot,
  chosen,
  onPick,
}: {
  spot: ActivitySpot;
  chosen: boolean;
  onPick(): void;
}) {
  const end = facingEnd(spot);
  return (
    <g
      className={chosen ? 'agent-spot chosen' : 'agent-spot'}
      data-spot={spot.id}
      role="button"
      aria-label={`${spot.id}: ${spot.activity}, ${spot.posture}`}
      onClick={onPick}
    >
      <line x1={spot.at.x} y1={spot.at.z} x2={end.x} y2={end.z} />
      <circle cx={spot.at.x} cy={spot.at.z} r={0.17} />
      <text
        x={spot.at.x}
        y={spot.at.z}
        fontSize={0.2}
        textAnchor="middle"
        dominantBaseline="central"
      >
        {ACTIVITY_ICONS[spot.activity]}
      </text>
    </g>
  );
}

function AgentMark({ spot, agent }: { spot: ActivitySpot; agent: HomeAgent }) {
  return (
    <g className="agent-figure" data-agent={agent.id}>
      <circle cx={spot.at.x} cy={spot.at.z - 0.32} r={0.08} />
      <rect x={spot.at.x - 0.08} y={spot.at.z - 0.24} width={0.16} height={0.2} rx={0.05} />
      <title>{agent.name}</title>
    </g>
  );
}

function Plan({ plan, spots, agents, path, chosen, onPick }: PlanProps) {
  const here = spots.filter((s) => s.levelId === plan.levelId);
  const line = pathOnLevel(path, plan.levelId);
  return (
    <figure className="agent-spots-plan" data-level={plan.levelId}>
      <figcaption>{plan.name}</figcaption>
      <svg viewBox={plan.viewBox} role="img" aria-label={`Spots on ${plan.name}`}>
        {plan.rooms.map((room) => (
          <g key={room.id} className="agent-room">
            <polygon points={room.points} />
            <text x={room.centre.x} y={room.centre.z} fontSize={0.22} textAnchor="middle">
              {room.name}
            </text>
          </g>
        ))}
        {line && <polyline className="agent-path" points={line} />}
        {here.map((spot) => (
          <SpotMark
            key={spot.id}
            spot={spot}
            chosen={chosen.includes(spot.id)}
            onPick={() => onPick(spot.id)}
          />
        ))}
        {agents.flatMap((agent) => {
          const spot = here.find((s) => s.id === agent.spot);
          return spot ? [<AgentMark key={agent.id} spot={spot} agent={agent} />] : [];
        })}
      </svg>
    </figure>
  );
}

function SpotChoice(props: {
  label: string;
  value: string | undefined;
  spots: readonly ActivitySpot[];
  onChange(id: string): void;
}) {
  return (
    <label>
      {props.label}{' '}
      <select value={props.value ?? ''} onChange={(e) => props.onChange(e.target.value)}>
        <option value="">—</option>
        {props.spots.map((spot) => (
          <option key={spot.id} value={spot.id}>
            {ACTIVITY_ICONS[spot.activity]} {spot.id}
          </option>
        ))}
      </select>
    </label>
  );
}

function pathSummary(path: AgentPath | undefined, asked: boolean) {
  if (!asked) return 'Choose two spots, or click them on the plans.';
  if (!path) return 'No path between these spots.';
  return `${path.length.toFixed(1)} m over ${path.levels.join(', ')}`;
}

function Spots({
  spots,
  agents,
  checked,
  plans,
}: {
  spots: readonly ActivitySpot[];
  agents: readonly HomeAgent[];
  checked: Checked;
  plans: LevelPlan[];
}) {
  const [from, setFrom] = useState<string | undefined>(checked.start);
  const [to, setTo] = useState<string>();
  const byId = useMemo(() => new Map(spots.map((s) => [s.id, s])), [spots]);
  const [a, b] = [from && byId.get(from), to && byId.get(to)];
  const [found, setFound] = useState<{ key: string; path: AgentPath | undefined }>();
  const key = a && b ? `${a.id} ${b.id}` : undefined;
  useEffect(
    () =>
      inScope(async (scope) => {
        if (!a || !b) return;
        const path = await checked.checker.path(a.id, b.id);
        if (!scope.ended) setFound({ key: `${a.id} ${b.id}`, path });
      }),
    [a, b, checked.checker],
  );
  const path = key !== undefined && found?.key === key ? found.path : undefined;
  const pick = (id: string) => {
    if (!from || to) {
      setFrom(id);
      setTo(undefined);
    } else setTo(id);
  };
  return (
    <>
      <form className="agent-spots-path" onSubmit={(e) => e.preventDefault()}>
        <SpotChoice label="From" value={from} spots={spots} onChange={setFrom} />
        <SpotChoice label="To" value={to} spots={spots} onChange={setTo} />
        <output>{pathSummary(path, Boolean(a && b))}</output>
      </form>
      <div className="agent-spots-plans">
        {plans.map((plan) => (
          <Plan
            key={plan.levelId}
            plan={plan}
            spots={spots}
            agents={agents}
            path={path}
            chosen={[from, to]}
            onPick={pick}
          />
        ))}
      </div>
      <section aria-label="Issues">
        <h2>Issues</h2>
        {checked.issues.length === 0 ? (
          <p>Every spot is valid and reachable from the entrance.</p>
        ) : (
          <ul>
            {checked.issues.map((issue) => (
              <li key={`${issue.spotId} ${issue.message}`}>
                <code>{issue.spotId}</code>: {issue.message}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export default function AgentSpotsPage() {
  useDocumentTitle('Agent spots');
  const [homeId] = useState(homeFromUrl);
  const state = useAgentSpotsData(homeId);
  const checked = useCheckedSpots(state);
  const data = state.status === 'ready' ? state.data : undefined;
  const plans = useMemo(() => {
    if (!data) return [];
    return levelPlans(data.model, [...new Set(data.answer.spots.map((s) => s.levelId))]);
  }, [data]);
  return (
    <main className="page agent-spots-page">
      <header>
        <Link to={href({ page: 'viewer' }, keptQuery())}>← Home</Link>
        <h1>Agent spots</h1>
        {data && (
          <p>
            {data.answer.spots.length} spots, {data.answer.agents.length} agents
          </p>
        )}
      </header>
      {state.status === 'loading' && <p>Loading the spots…</p>}
      {state.status === 'error' && <p role="alert">{state.message}</p>}
      {data && checked && (
        <Spots
          spots={data.answer.spots}
          agents={data.answer.agents}
          checked={checked}
          plans={plans}
        />
      )}
    </main>
  );
}
