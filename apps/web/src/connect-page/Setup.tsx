import { useEffect, useState } from 'react';
import { accessStatusApi } from '../api';
import { inScope } from '../scope/scope';
import { SkButton } from '../hud/SkButton';
import { SkCard } from '../hud/SkCard';
import { SkSegmented } from '../hud/SkSegmented';
import { SkStepper } from '../hud/SkStepper';
import { CopyLine } from './Copy';
import { ProviderIcon } from './ProviderIcon';
import {
  ANSWER,
  ISSUES_URL,
  providers,
  QUESTION,
  VIEWER_REFRESH,
  type Environment,
  type Provider,
  type SetupRoute,
} from './providers';

function Conversation() {
  return (
    <div className="connect-chat" role="group" aria-label="What it looks like when it works">
      <p className="connect-bubble asks">{QUESTION}</p>
      <p className="connect-bubble answers">{ANSWER}</p>
    </div>
  );
}

function NotWorking() {
  return (
    <p className="connect-help">
      Not working? <a href={ISSUES_URL}>Open an issue in the repository</a> and say which program
      and which step.
    </p>
  );
}

function ViewerNote({ line }: { line: string }) {
  return (
    <div className="connect-viewer" role="note" aria-label="The viewer in the chat">
      <p>{line}</p>
      <p>{VIEWER_REFRESH}</p>
    </div>
  );
}

function Steps({ route, viewer, onDone }: { route: SetupRoute; viewer: boolean; onDone(): void }) {
  const [at, setAt] = useState(0);
  const step = route.steps[at]!;
  const last = at === route.steps.length - 1;
  return (
    <section className="connect-steps" aria-label={`${route.name}: steps`}>
      <SkStepper step={at + 1} total={route.steps.length} />
      <h3>{step.title}</h3>
      {step.text.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {step.copy && <CopyLine label={step.copy.label} value={step.copy.value} />}
      {step.open && (
        <p>
          <a className="connect-open" href={step.open.href} target="_blank" rel="noreferrer">
            {step.open.label} ↗
          </a>
        </p>
      )}
      {last && <Conversation />}
      {last && viewer && route.viewer && <ViewerNote line={route.viewer} />}
      <div className="connect-nav">
        <SkButton
          size="compact"
          variant="secondary"
          disabled={at === 0}
          onClick={() => setAt(at - 1)}
        >
          Back
        </SkButton>
        {last ? (
          <SkButton size="compact" onClick={onDone}>
            Done
          </SkButton>
        ) : (
          <SkButton size="compact" onClick={() => setAt(at + 1)}>
            Next
          </SkButton>
        )}
      </div>
      {last && <NotWorking />}
    </section>
  );
}

function Guide({
  provider,
  viewer,
  onDone,
}: {
  provider: Provider;
  viewer: boolean;
  onDone(): void;
}) {
  const [routeId, setRouteId] = useState(provider.routes[0]?.id);
  const route = provider.routes.find((r) => r.id === routeId);
  return (
    <section className="connect-guide" aria-labelledby="connect-provider">
      <h2 id="connect-provider">{provider.name}</h2>
      {provider.routes.length > 1 && (
        <SkSegmented
          label="How to connect"
          value={routeId ?? ''}
          options={provider.routes.map((r) => ({ value: r.id, label: r.name }))}
          onChange={setRouteId}
        />
      )}
      {route && <Steps key={route.id} route={route} viewer={viewer} onDone={onDone} />}
      {provider.note && (
        <div className="connect-note">
          <p className="connect-lead">{provider.note.lead}</p>
          {provider.note.text.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <dl className="connect-facts">
            {provider.note.facts.map((fact) => (
              <div key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>
                  {fact.copy ? <CopyLine label={fact.label} value={fact.value} /> : fact.value}
                </dd>
              </div>
            ))}
          </dl>
          <Conversation />
          {viewer && provider.note.viewer && <ViewerNote line={provider.note.viewer} />}
          <div className="connect-nav">
            <SkButton size="compact" onClick={onDone}>
              Done
            </SkButton>
          </div>
          <NotWorking />
        </div>
      )}
    </section>
  );
}

export function Setup({
  env,
  status = accessStatusApi,
}: {
  env: Environment;
  status?: Pick<typeof accessStatusApi, 'get'>;
}) {
  const all = providers(env);
  const [chosen, setChosen] = useState<Provider['id']>();
  const [viewer, setViewer] = useState(false);
  useEffect(
    () =>
      inScope(async (scope) => {
        try {
          const answered = await status.get(scope.signal);
          if (!scope.ended) setViewer(answered.viewer === true);
        } catch {
          if (!scope.ended) setViewer(false);
        }
      }),
    [status],
  );
  const provider = all.find((p) => p.id === chosen);
  if (provider) {
    return (
      <>
        <p>
          <SkButton size="compact" variant="secondary" onClick={() => setChosen(undefined)}>
            ← All providers
          </SkButton>
        </p>
        <Guide
          key={provider.id}
          provider={provider}
          viewer={viewer}
          onDone={() => setChosen(undefined)}
        />
      </>
    );
  }
  return (
    <section aria-labelledby="connect-which">
      <p className="connect-lead">{env.title} is ready to connect to your AI provider.</p>
      <h2 id="connect-which">Which provider would you like to connect?</h2>
      <ul className="connect-providers">
        {all.map((p) => (
          <li key={p.id}>
            <SkCard
              label={p.name}
              description={p.subtitle}
              data-provider={p.id}
              onClick={() => setChosen(p.id)}
            >
              <ProviderIcon id={p.id} />
              <span className="connect-provider-name">{p.name}</span>
              <span className="connect-provider-subtitle">{p.subtitle}</span>
            </SkCard>
          </li>
        ))}
      </ul>
    </section>
  );
}
