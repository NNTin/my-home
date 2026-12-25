import { KEY_LIFETIMES, type Grant, type ScopeName } from '@my-home/shared/access';
import { useCallback, useEffect, useState } from 'react';
import { SkButton } from '../hud/SkButton';
import { SkInput } from '../hud/SkInput';
import { inScope } from '../scope/scope';
import { accessApi, type AccessApi } from '../api/access';
import { attempt } from '../save';
import { CopyLine } from './Copy';
import { expiryOf, LifetimeField, type Lifetime } from './lifetime';
import { readScopes, ScopeChoice, scopeTitles } from './Scopes';
import { failed, type Problem } from '../problem/problem';
import { ProblemNote } from '../problem/ProblemNote';

const NOT_DONE = {
  revoke: 'The access was not revoked.',
  remove: 'The entry was not deleted.',
} as const;

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });

export function ago(iso: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

const REVOKE_WARNING =
  'The AI can no longer reach this environment. To reconnect, connect again with sign-in and permission.';

function GrantRow({
  grant,
  now,
  busy,
  onRevoke,
  onDelete,
}: {
  grant: Grant;
  now: number;
  busy: boolean;
  onRevoke(): void;
  onDelete(): void;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <tr className={`connect-grant ${grant.state}`} data-grant={grant.id}>
      <td data-label="Kind">{grant.kind === 'key' ? 'Access key' : 'Connection'}</td>
      <td data-label="Name">
        <span className="connect-grant-name">{grant.name}</span>
        {grant.kind === 'connection' ? (
          <span className="connect-unverified">Stated by the program, not verified</span>
        ) : (
          grant.keyPrefix && <code className="connect-prefix">{grant.keyPrefix}…</code>
        )}
      </td>
      <td data-label="Granted by">
        {grant.grantedBy.username ?? 'unknown'} ({grant.grantedBy.actor})
        {grant.mine && <span className="connect-mine"> · you</span>}
      </td>
      <td data-label="Scopes">{scopeTitles(grant.scopes)}</td>
      <td data-label="Created">{when(grant.createdAt)}</td>
      <td data-label="Expires">{grant.expiresAt ? day(grant.expiresAt) : 'never'}</td>
      <td data-label="Last access">
        {grant.lastAccessAt
          ? `${ago(grant.lastAccessAt, now)}${grant.lastTool ? ` · ${grant.lastTool}` : ''}`
          : 'not yet'}
      </td>
      <td data-label="State">{grant.state}</td>
      <td data-label="Actions" className="connect-actions">
        {grant.state === 'active' && !asking && (
          <SkButton
            size="compact"
            variant="secondary"
            aria-label={`Revoke ${grant.name}`}
            onClick={() => setAsking(true)}
          >
            Revoke
          </SkButton>
        )}
        {grant.state === 'active' && asking && (
          <div className="connect-confirm" role="group" aria-label={`Revoke ${grant.name}?`}>
            <p>{REVOKE_WARNING}</p>
            <SkButton size="compact" disabled={busy} onClick={onRevoke}>
              Revoke
            </SkButton>
            <SkButton size="compact" variant="secondary" onClick={() => setAsking(false)}>
              Keep
            </SkButton>
          </div>
        )}
        {grant.state !== 'active' && (
          <SkButton
            size="compact"
            variant="secondary"
            aria-label={`Delete ${grant.name}`}
            disabled={busy}
            onClick={onDelete}
          >
            Delete
          </SkButton>
        )}
      </td>
    </tr>
  );
}

function CreateKey({ api, onCreated }: { api: AccessApi; onCreated(): void }) {
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<ScopeName[]>(readScopes);
  const [lifetime, setLifetime] = useState<Lifetime<(typeof KEY_LIFETIMES)[number]>>({
    choice: '30d',
    date: '',
  });
  const [made, setMade] = useState<{ key: string; name: string }>();
  const [error, setError] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const expiry = expiryOf(lifetime);
  const ready = name.trim() !== '' && scopes.length > 0 && expiry !== undefined && !busy;

  const create = async () => {
    if (!expiry) return;
    setBusy(true);
    setError(undefined);
    const outcome = await attempt(() => api.createKey({ name: name.trim(), scopes, ...expiry }));
    setBusy(false);
    if (outcome.failure) return setError(failed('The key was not created.', outcome.failure));
    setMade({ key: outcome.saved.key, name: outcome.saved.grant.name });
    setName('');
    onCreated();
  };

  return (
    <section className="connect-key" aria-labelledby="connect-key-title">
      <h2 id="connect-key-title">Create access key</h2>
      <p>For a program without OAuth. It sends the key as the header Authorization: Bearer.</p>
      <SkInput label="Name of the key" placeholder="Name" value={name} onInput={setName} />
      <ScopeChoice value={scopes} onChange={setScopes} />
      {scopes.length === 0 && <p className="connect-warning">Choose at least one.</p>}
      <LifetimeField
        label="Expires"
        choices={KEY_LIFETIMES}
        never="Never"
        value={lifetime}
        onChange={setLifetime}
      />
      <p>
        <SkButton disabled={!ready} onClick={() => void create()}>
          Create key
        </SkButton>
      </p>
      {error && <ProblemNote problem={error} className="connect-warning" />}
      {made && (
        <div className="connect-made" role="status">
          <p>
            <strong>{made.name}</strong>: store it now: it will not be shown again.
          </p>
          <CopyLine label="Access key" value={made.key} />
        </div>
      )}
    </section>
  );
}

type Listed =
  | { status: 'loading' }
  | { status: 'ready'; grants: Grant[]; at: number }
  | { status: 'error'; problem: Problem };

export function AccessTab({ api = accessApi }: { api?: AccessApi }) {
  const [listed, setListed] = useState<Listed>({ status: 'loading' });
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<Problem>();
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);

  useEffect(
    () =>
      inScope(async (scope) => {
        try {
          const { items } = await api.list(scope.signal);
          if (!scope.ended) setListed({ status: 'ready', grants: items, at: Date.now() });
        } catch (err) {
          if (!scope.ended)
            setListed({ status: 'error', problem: failed('The list is not available.', err) });
        }
      }),
    [api, round],
  );

  const act = async (id: string, action: 'revoke' | 'remove') => {
    setBusy(id);
    setError(undefined);
    const { failure } = await attempt(async () => {
      await api[action](id);
    });
    if (failure) setError(failed(NOT_DONE[action], failure));
    setBusy(undefined);
    reload();
  };

  return (
    <div className="connect-access">
      <section aria-labelledby="connect-access-title">
        <h2 id="connect-access-title">AI access to this environment</h2>
        <p>
          Every connection and key of this environment. Anyone who can sign in here may revoke or
          delete any of them.
        </p>
        {error && <ProblemNote problem={error} className="connect-warning" />}
        {listed.status === 'loading' && <p role="status">Loading…</p>}
        {listed.status === 'error' && (
          <ProblemNote problem={listed.problem} className="connect-warning" />
        )}
        {listed.status === 'ready' && listed.grants.length === 0 && (
          <p role="status">Nothing is connected, and there is no key.</p>
        )}
        {listed.status === 'ready' && listed.grants.length > 0 && (
          <div className="connect-table">
            <table>
              <thead>
                <tr>
                  {[
                    'Kind',
                    'Name',
                    'Granted by',
                    'Scopes',
                    'Created',
                    'Expires',
                    'Last access',
                    'State',
                    'Actions',
                  ].map((heading) => (
                    <th key={heading} scope="col">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {listed.grants.map((grant) => (
                  <GrantRow
                    key={grant.id}
                    grant={grant}
                    now={listed.at}
                    busy={busy === grant.id}
                    onRevoke={() => void act(grant.id, 'revoke')}
                    onDelete={() => void act(grant.id, 'remove')}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <CreateKey api={api} onCreated={reload} />
    </div>
  );
}
