import {
  AUTHORIZE_ERRORS,
  AuthorizeError,
  CONNECTION_LIFETIMES,
  DEFAULT_CONNECTION_LIFETIME,
  NOTHING_GRANTED,
  type PendingRequest,
  type ScopeName,
} from '@my-home/shared/access';
import { useEffect, useState } from 'react';
import { failureOf } from '../api';
import { SkButton } from '../hud/SkButton';
import { inScope } from '../scope/scope';
import { consentApi, type ConsentApi } from '../api/access';
import { attempt } from '../save';
import { expiryOf, LifetimeField, type Lifetime } from './lifetime';
import { redirectKind, type Environment } from './providers';
import { readScopes, ScopeChoice } from './Scopes';

type Asked =
  | { status: 'loading' }
  | { status: 'refused'; reason: string }
  | { status: 'ready'; request: PendingRequest };

function Refused({ reason }: { reason: string }) {
  return (
    <div className="connect-refused" role="alert">
      <p>{reason}</p>
      <p>
        <strong>{NOTHING_GRANTED}</strong>
      </p>
    </div>
  );
}

function reasonOf(code: string | null): string | undefined {
  if (code === null) return undefined;
  const known = AuthorizeError.safeParse(code);
  return known.success ? AUTHORIZE_ERRORS[known.data] : 'The request is not valid.';
}

export interface ConsentProps {
  env: Environment;
  search?: string;
  api?: ConsentApi;
  leave?: (url: string) => void;
}

export function Consent({
  env,
  search = window.location.search,
  api = consentApi,
  leave = (url) => window.location.assign(url),
}: ConsentProps) {
  const params = new URLSearchParams(search);
  const id = params.get('request');
  const refusal = reasonOf(params.get('error'));
  const [asked, setAsked] = useState<Asked>({ status: 'loading' });
  const [scopes, setScopes] = useState<ScopeName[]>([]);
  const [lifetime, setLifetime] = useState<Lifetime<(typeof CONNECTION_LIFETIMES)[number]>>({
    choice: DEFAULT_CONNECTION_LIFETIME,
    date: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (refusal !== undefined || id === null) return;
    return inScope(async (scope) => {
      try {
        const request = await api.get(id, scope.signal);
        if (scope.ended) return;
        setScopes(readScopes().filter((name) => request.scopes.includes(name)));
        setAsked({ status: 'ready', request });
      } catch (err) {
        if (scope.ended) return;
        const failure = failureOf(err);
        setAsked({
          status: 'refused',
          reason: failure.kind === 'gone' ? AUTHORIZE_ERRORS.expired : failure.message,
        });
      }
    });
  }, [api, id, refusal]);

  const title = `Grant access to ${env.title}`;
  if (refusal !== undefined || id === null) {
    return (
      <section aria-labelledby="consent-title">
        <h2 id="consent-title">{title}</h2>
        <Refused reason={refusal ?? 'There is no request to answer.'} />
      </section>
    );
  }
  if (asked.status === 'loading') return <p role="status">Loading…</p>;
  if (asked.status === 'refused') {
    return (
      <section aria-labelledby="consent-title">
        <h2 id="consent-title">{title}</h2>
        <Refused reason={asked.reason} />
      </section>
    );
  }

  const { request } = asked;
  const expiry = expiryOf(lifetime);
  const kind = redirectKind(request.redirectHost);
  const answer = async (decision: 'allow' | 'deny') => {
    setBusy(true);
    setError(undefined);
    const outcome = await attempt(() =>
      api.answer(
        decision === 'deny' || !expiry
          ? { requestId: request.id, decision: 'deny' }
          : { requestId: request.id, decision: 'allow', scopes, ...expiry },
      ),
    );
    if (outcome.failure) {
      setBusy(false);
      return setError(
        outcome.failure.kind === 'offline'
          ? 'The answer did not arrive. Look under AI access whether the connection exists before you try again.'
          : `${outcome.failure.message} ${NOTHING_GRANTED}`,
      );
    }
    leave(outcome.saved.redirectTo);
  };

  return (
    <section className="connect-consent" aria-labelledby="consent-title">
      <h2 id="consent-title">{title}</h2>
      <dl className="connect-facts">
        <div>
          <dt>Program</dt>
          <dd>
            <span className="connect-grant-name">{request.client.name}</span>
            <span className="connect-unverified">Stated by the program, not verified</span>
          </dd>
        </div>
        <div>
          <dt>Returns to</dt>
          <dd>
            <code>{request.redirectHost}</code>
          </dd>
        </div>
      </dl>
      {kind === 'unknown' && (
        <p className="connect-warning" role="note">
          A program can call itself anything. Allow access only if you started this connection
          yourself, just now.
        </p>
      )}
      {kind === 'local' && (
        <p className="connect-note-line" role="note">
          A program on this computer asks. Allow access only if you started it yourself, just now.
        </p>
      )}
      <ScopeChoice value={scopes} onChange={setScopes} />
      <LifetimeField
        label="For how long"
        choices={CONNECTION_LIFETIMES}
        never="Until revoked"
        value={lifetime}
        onChange={setLifetime}
      />
      <p>Answers from the home go to the AI provider you use.</p>
      {error && (
        <p className="connect-warning" role="alert">
          {error}
        </p>
      )}
      <div className="connect-nav">
        <SkButton variant="secondary" disabled={busy} onClick={() => void answer('deny')}>
          Deny
        </SkButton>
        <SkButton
          disabled={busy || scopes.length === 0 || expiry === undefined}
          onClick={() => void answer('allow')}
        >
          Allow
        </SkButton>
      </div>
    </section>
  );
}
