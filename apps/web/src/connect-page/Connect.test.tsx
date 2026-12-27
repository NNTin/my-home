import type { Grant, PendingRequest } from '@my-home/shared/access';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../api';
import { answer, asked } from '../test/ask';
import { accessLabel, ConnectAiButton } from '../overlay/ConnectAi';
import { parseRoute, pathOf } from '../routing';
import type { AccessApi, ConsentApi } from '../api/access';
import { AccessTab, ago } from './AccessTab';
import ConnectPage from './ConnectPage';
import { Consent } from './Consent';
import { environmentOf, providers, redirectKind } from './providers';
import { Setup } from './Setup';

const STAGING = environmentOf({
  origin: 'https://home-staging.example.test',
  hostname: 'home-staging.example.test',
});
const PRODUCTION = environmentOf({
  origin: 'https://home.example.test',
  hostname: 'home.example.test',
});

type GrantFields = Omit<Extract<Grant, { kind: 'key' }>, 'kind' | 'keyPrefix'>;
const grantFields = (overrides: Partial<GrantFields>): GrantFields => {
  const fields: GrantFields = {
    id: '10000000-0000-4000-8000-000000000001',
    name: 'Claude',
    grantedBy: { username: 'the-owner', actor: 'owner' },
    mine: true,
    scopes: ['home:read'],
    createdAt: '2026-12-01T10:00:00.000Z',
    expiresAt: '2026-12-31T10:00:00.000Z',
    lastAccessAt: null,
    lastTool: null,
    state: 'active',
    revoked: null,
    ...overrides,
  };
  const revoked = fields.state === 'revoked' ? { at: fields.createdAt, by: 'the-owner' } : null;
  return { ...fields, revoked: fields.revoked ?? revoked };
};
const grant = (overrides: Partial<GrantFields> = {}): Grant => ({
  kind: 'connection',
  client: { id: 'mhc_1', name: 'Claude', uri: null, registration: 'dynamic' },
  ...grantFields(overrides),
});
const keyGrant = (keyPrefix: string, overrides: Partial<GrantFields> = {}): Grant => ({
  kind: 'key',
  keyPrefix,
  ...grantFields(overrides),
});

const pending = (overrides: Partial<PendingRequest> = {}): PendingRequest => ({
  id: 'request-1',
  client: { name: 'Fixture client', uri: null, registration: 'dynamic' },
  redirectUri: 'https://client.test/callback',
  redirectHost: 'client.test',
  scopes: ['home:read'],
  expiresAt: '2026-12-01T10:05:00.000Z',
  ...overrides,
});

function stubApi(overrides: Partial<AccessApi> = {}): AccessApi {
  return {
    list: vi.fn(async () => ({ items: [] })),
    createKey: vi.fn(async (body) => ({
      key: 'mhk_the-key-shown-once',
      grant: keyGrant('mhk_the-', { name: body.name }),
    })),
    revoke: vi.fn(async () => grant({ state: 'revoked' })),
    remove: vi.fn(async () => undefined),
    ...overrides,
  };
}

function stubConsent(overrides: Partial<ConsentApi> = {}): ConsentApi {
  return {
    get: vi.fn(async () => pending()),
    answer: vi.fn(async () => ({ redirectTo: 'https://client.test/callback?code=abc' })),
    ...overrides,
  };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });

describe('the routes of the connect page', () => {
  it('are /connect and /connect/allow', () => {
    expect(parseRoute('/connect')).toEqual({ page: 'connect' });
    expect(parseRoute('/connect/')).toEqual({ page: 'connect' });
    expect(parseRoute('/connect/allow')).toEqual({ page: 'connect-allow' });
    expect(parseRoute('/connect/other')).toEqual({ page: 'not-found' });
    expect(parseRoute('/connect/allow/more')).toEqual({ page: 'not-found' });
    expect(pathOf({ page: 'connect' })).toBe('/connect');
    expect(pathOf({ page: 'connect-allow' })).toBe('/connect/allow');
  });
});

describe('what the page shows is built from its own origin', () => {
  it('names the environment and its server from the host', () => {
    expect(STAGING).toEqual({
      name: 'staging',
      origin: 'https://home-staging.example.test',
      address: 'https://home-staging.example.test/api/mcp',
      serverName: 'my-home-staging',
      title: 'my-home (staging)',
    });
    expect(PRODUCTION).toMatchObject({
      name: 'production',
      address: 'https://home.example.test/api/mcp',
      serverName: 'my-home',
      title: 'my-home',
    });
    expect(environmentOf({ origin: 'http://localhost:5173', hostname: 'localhost' })).toMatchObject(
      { name: 'local', serverName: 'my-home-local', title: 'my-home (local)' },
    );
  });

  it('has the five providers with their subtitles and routes', () => {
    expect(
      providers(STAGING).map((p) => [p.name, p.subtitle, p.routes.map((r) => r.name)]),
    ).toEqual([
      ['Claude', 'Connector or Claude Code', ['Connector', 'Terminal']],
      ['ChatGPT', 'Custom MCP server', ['ChatGPT']],
      ['Gemini', 'Custom app or Antigravity', ['App', 'Antigravity']],
      ['Microsoft 365 Copilot', 'Organisations only', []],
      ['Other providers', 'Any program with MCP', []],
    ]);
  });

  it.each([STAGING, PRODUCTION])('gives $name the exact address, command and entry', (env) => {
    const all = providers(env);
    const copies = all.flatMap((p) =>
      p.routes.flatMap((r) => r.steps.flatMap((s) => (s.copy ? [[r.id, s.copy.value]] : []))),
    );
    expect(copies).toEqual([
      ['connector', env.address],
      ['terminal', `claude mcp add --transport http --scope user ${env.serverName} ${env.address}`],
      ['chatgpt', env.address],
      ['app', env.address],
      ['antigravity', `{"mcpServers":{"${env.serverName}":{"serverUrl":"${env.address}"}}}`],
    ]);
    for (const provider of all) {
      for (const route of provider.routes) {
        expect(route.steps, route.id).toHaveLength(4);
        expect(route.steps.at(-1)!.text.join(' ')).toContain('Is my-home connected?');
      }
      for (const fact of provider.note?.facts ?? []) {
        if (fact.label === 'Address') expect(fact.value).toBe(env.address);
      }
    }
    const everything = JSON.stringify(all);
    const other = env === STAGING ? PRODUCTION : STAGING;
    expect(everything).not.toContain(other.origin);
  });

  it('tells a known return address from a local and an unknown one', () => {
    expect(redirectKind('claude.ai')).toBe('known');
    expect(redirectKind('chatgpt.com')).toBe('known');
    expect(redirectKind('localhost:53124')).toBe('local');
    expect(redirectKind('127.0.0.1:8976')).toBe('local');
    expect(redirectKind('client.test')).toBe('unknown');
    expect(redirectKind('claude.ai.evil.test')).toBe('unknown');
    expect(redirectKind('notclaude.ai')).toBe('unknown');
  });
});

describe('the Connect tab', () => {
  const writeText = vi.fn(async (_: string) => undefined);
  beforeEach(() => {
    writeText.mockClear();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  });

  it('shows a decorative icon of its own on each of the five provider cards', () => {
    const { container } = render(<Setup env={STAGING} />);
    const cards = [...container.querySelectorAll<HTMLElement>('[data-provider]')];
    expect(cards.map((c) => c.dataset.provider)).toEqual([
      'claude',
      'chatgpt',
      'gemini',
      'copilot',
      'other',
    ]);
    const icons = cards.map((card) => {
      const svgs = card.querySelectorAll('svg');
      expect(svgs).toHaveLength(1);
      expect(svgs[0]).toHaveAttribute('aria-hidden', 'true');
      expect(svgs[0]).toHaveAttribute('focusable', 'false');
      return svgs[0]!.innerHTML;
    });
    expect(new Set(icons).size).toBe(5);
    for (const name of ['Claude', 'ChatGPT', 'Gemini', 'Microsoft 365 Copilot', 'Other providers'])
      expect(button(new RegExp(`^${name}`))).toBeInTheDocument();
  });

  it('asks which provider, then walks through its numbered steps', () => {
    render(<Setup env={STAGING} />);
    expect(
      screen.getByText('my-home (staging) is ready to connect to your AI provider.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Which provider would you like to connect?' }),
    ).toBeInTheDocument();
    fireEvent.click(button('Claude'));
    expect(screen.getByRole('heading', { name: 'Claude' })).toBeInTheDocument();
    const steps = within(screen.getByRole('region', { name: 'Connector: steps' }));
    expect(steps.getByRole('status')).toHaveTextContent('Step 1 of 4');
    expect(steps.getByRole('heading', { name: 'Copy the address' })).toBeInTheDocument();
    expect(steps.getByLabelText('Address')).toHaveTextContent(STAGING.address);
    expect(button('Back')).toHaveAttribute('aria-disabled', 'true');

    fireEvent.click(button('Next'));
    expect(steps.getByRole('status')).toHaveTextContent('Step 2 of 4');
    expect(steps.getByRole('link', { name: /Open connector settings/ })).toHaveAttribute(
      'href',
      'https://claude.ai/settings/connectors',
    );
    fireEvent.click(button('Back'));
    expect(steps.getByRole('status')).toHaveTextContent('Step 1 of 4');
    fireEvent.click(button('Next'));
    fireEvent.click(button('Next'));
    fireEvent.click(button('Next'));
    expect(steps.getByRole('status')).toHaveTextContent('Step 4 of 4');
    const chat = within(screen.getByRole('group', { name: 'What it looks like when it works' }));
    expect(chat.getByText('Is my-home connected?')).toBeInTheDocument();
    expect(chat.getByText(/^Yes\. I can see the home/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open an issue in the repository' })).toHaveAttribute(
      'href',
      'https://github.com/NNTin/my-home/issues',
    );
    fireEvent.click(button('Done'));
    expect(
      screen.getByRole('heading', { name: 'Which provider would you like to connect?' }),
    ).toBeInTheDocument();
  });

  const statusOf = (viewer: boolean | undefined) => ({
    get: vi.fn(async () => ({
      enabled: true,
      connections: 0,
      lastAccessAt: null,
      recent: false,
      ...(viewer === undefined ? {} : { viewer }),
    })),
  });
  const lastStep = () => {
    while (screen.queryByRole('button', { name: 'Next' })) fireEvent.click(button('Next'));
  };
  const viewerNote = () => screen.queryByRole('note', { name: 'The viewer in the chat' });

  it('says which providers show the apartment in 3D, and how an older connection gets the viewer', async () => {
    render(<Setup env={STAGING} status={statusOf(true)} />);
    fireEvent.click(button('ChatGPT'));
    expect(viewerNote()).toBeNull();
    lastStep();
    const note = await screen.findByRole('note', { name: 'The viewer in the chat' });
    expect(note).toHaveTextContent(
      'ChatGPT can also show the apartment in 3D inside the chat. Ask: "Show me the kitchen"',
    );
    expect(note).toHaveTextContent('Connected before the viewer existed? Refresh the server');

    fireEvent.click(button('Done'));
    fireEvent.click(button('Claude'));
    lastStep();
    expect(viewerNote()).toHaveTextContent(
      'Claude on the web and in the desktop app can also show',
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Terminal' }));
    lastStep();
    expect(viewerNote()).toBeNull();

    fireEvent.click(button('← All providers'));
    fireEvent.click(button('Gemini'));
    lastStep();
    expect(viewerNote()).toBeNull();

    fireEvent.click(button('← All providers'));
    fireEvent.click(button('Microsoft 365 Copilot'));
    expect(viewerNote()).toHaveTextContent('Microsoft 365 Copilot can also show the apartment');
    fireEvent.click(button('Done'));
    fireEvent.click(button('Other providers'));
    expect(viewerNote()).toHaveTextContent('A program with MCP Apps');
  });

  it.each([
    ['is off', statusOf(false)],
    ['is not stated by an older api', statusOf(undefined)],
    ['cannot be read', { get: vi.fn(async () => Promise.reject(new Error('offline'))) }],
  ])('says nothing of the viewer where it %s', async (_what, status) => {
    render(<Setup env={PRODUCTION} status={status} />);
    await waitFor(() => expect(status.get).toHaveBeenCalled());
    fireEvent.click(button('ChatGPT'));
    lastStep();
    expect(
      screen.getByRole('group', { name: 'What it looks like when it works' }),
    ).toBeInTheDocument();
    expect(viewerNote()).toBeNull();
    fireEvent.click(button('Done'));
    fireEvent.click(button('Other providers'));
    expect(viewerNote()).toBeNull();
  });

  it('copies exactly the command of the Terminal route', async () => {
    render(<Setup env={PRODUCTION} />);
    fireEvent.click(button('Claude'));
    fireEvent.click(screen.getByRole('radio', { name: 'Terminal' }));
    const command = `claude mcp add --transport http --scope user my-home ${PRODUCTION.address}`;
    expect(await screen.findByLabelText('Command')).toHaveTextContent(command);
    fireEvent.click(button('Copy: Command'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(command));
  });

  it('copies exactly the entry of the Antigravity route', async () => {
    render(<Setup env={STAGING} />);
    fireEvent.click(button('Gemini'));
    fireEvent.click(screen.getByRole('radio', { name: 'Antigravity' }));
    await screen.findByLabelText('Entry');
    fireEvent.click(button('Copy: Entry'));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(JSON.parse(writeText.mock.calls[0]![0])).toEqual({
      mcpServers: { 'my-home-staging': { serverUrl: STAGING.address } },
    });
  });

  it('tells Copilot users to ask their administration, and others what to look for', () => {
    render(<Setup env={STAGING} />);
    fireEvent.click(button('Microsoft 365 Copilot'));
    expect(screen.getByText('Only through your IT administration.')).toBeInTheDocument();
    expect(screen.getByText('Streamable HTTP')).toBeInTheDocument();
    expect(
      screen.getByText('OAuth with Dynamic Client Registration, no client secret'),
    ).toBeInTheDocument();
    expect(screen.getByText('home:read')).toBeInTheDocument();
    expect(screen.getByLabelText('Address')).toHaveTextContent(STAGING.address);
    fireEvent.click(button('← All providers'));
    fireEvent.click(button('Other providers'));
    expect(screen.getByText('my-home speaks MCP, an open standard.')).toBeInTheDocument();
    expect(screen.getByText(/Authorization: Bearer <key>/)).toBeInTheDocument();
    expect(screen.getByText(/it cannot connect yet/)).toBeInTheDocument();
  });
});

describe('the consent page', () => {
  it('shows who asks, warns about an unknown host, and allows with the chosen scopes and lifetime', async () => {
    const api = stubConsent();
    const leave = vi.fn();
    render(<Consent env={STAGING} search="?request=request-1" api={api} leave={leave} />);
    expect(
      await screen.findByRole('heading', { name: 'Grant access to my-home (staging)' }),
    ).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('request-1', expect.anything());
    expect(screen.getByText('Fixture client')).toBeInTheDocument();
    expect(screen.getByText('Stated by the program, not verified')).toBeInTheDocument();
    expect(screen.getByText('client.test')).toBeInTheDocument();
    expect(screen.getByText(/A program can call itself anything/)).toBeInTheDocument();
    expect(
      screen.getByText('Answers from the home go to the AI provider you use.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Read the home' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('combobox', { name: 'For how long' })).toHaveValue('30d');

    fireEvent.change(screen.getByRole('combobox', { name: 'For how long' }), {
      target: { value: '7d' },
    });
    fireEvent.click(button('Allow'));
    await waitFor(() =>
      expect(leave).toHaveBeenCalledWith('https://client.test/callback?code=abc'),
    );
    expect(api.answer).toHaveBeenCalledWith({
      requestId: 'request-1',
      decision: 'allow',
      scopes: ['home:read'],
      expiresIn: '7d',
    });
  });

  it('cannot allow while no scope is ticked, or a date is asked for and not given', async () => {
    const api = stubConsent();
    render(<Consent env={PRODUCTION} search="?request=request-1" api={api} leave={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Grant access to my-home' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Read the home' }));
    expect(button('Allow')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button('Allow'));
    expect(api.answer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Read the home' }));
    expect(button('Allow')).toHaveAttribute('aria-disabled', 'false');
    fireEvent.change(screen.getByRole('combobox', { name: 'For how long' }), {
      target: { value: 'date' },
    });
    expect(button('Allow')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.change(screen.getByLabelText('Last day'), { target: { value: '2027-03-01' } });
    fireEvent.click(button('Allow'));
    await waitFor(() => expect(api.answer).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.answer).mock.calls[0]![0]).toMatchObject({
      decision: 'allow',
      expiresAt: new Date('2027-03-01T23:59:59').toISOString(),
    });
  });

  it('says to look under AI access when the answer to Allow is lost on the way', async () => {
    const leave = vi.fn();
    render(
      <Consent
        env={STAGING}
        search="?request=request-1"
        api={stubConsent({
          answer: vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
        })}
        leave={leave}
      />,
    );
    await screen.findByText('Fixture client');
    fireEvent.click(button('Allow'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/The answer did not arrive\. Look under AI access/);
    expect(alert).not.toHaveTextContent('Nothing was granted');
    expect(leave).not.toHaveBeenCalled();
  });

  it('denies, and does not warn about a known host', async () => {
    const api = stubConsent({
      get: vi.fn(async () =>
        pending({
          redirectUri: 'https://claude.ai/api/mcp/auth_callback',
          redirectHost: 'claude.ai',
        }),
      ),
      answer: vi.fn(async () => ({ redirectTo: 'https://claude.ai/cb?error=access_denied' })),
    });
    const leave = vi.fn();
    render(<Consent env={STAGING} search="?request=request-1" api={api} leave={leave} />);
    await screen.findByText('claude.ai');
    expect(screen.queryByText(/A program can call itself anything/)).not.toBeInTheDocument();
    fireEvent.click(button('Deny'));
    await waitFor(() =>
      expect(leave).toHaveBeenCalledWith('https://claude.ai/cb?error=access_denied'),
    );
    expect(api.answer).toHaveBeenCalledWith({ requestId: 'request-1', decision: 'deny' });
  });

  it.each([
    ['?error=redirect-uri', 'The return address is not one the program registered.'],
    ['?error=pkce', 'The program did not send a PKCE challenge with the method S256.'],
    [
      '?error=client-unreachable',
      "The client's description cannot be reached at the given address.",
    ],
    ['?error=something-new', 'The request is not valid.'],
    ['', 'There is no request to answer.'],
  ])(
    'shows the reason of a rejected request (%s) and that nothing was granted',
    (search, reason) => {
      const api = stubConsent();
      render(<Consent env={STAGING} search={search} api={api} leave={vi.fn()} />);
      const alert = within(screen.getByRole('alert'));
      expect(alert.getByText(reason)).toBeInTheDocument();
      expect(alert.getByText('Nothing was granted.')).toBeInTheDocument();
      expect(api.get).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: 'Allow' })).not.toBeInTheDocument();
    },
  );

  it('says a request has expired, and a refused answer that nothing was granted', async () => {
    const gone = new ApiRequestError('GET failed', 404, {
      statusCode: 404,
      error: 'Not Found',
      message: 'This request has expired or was answered already',
      kind: 'gone',
    });
    const first = render(
      <Consent
        env={STAGING}
        search="?request=old"
        api={stubConsent({ get: vi.fn(async () => Promise.reject(gone)) })}
        leave={vi.fn()}
      />,
    );
    expect(
      await screen.findByText('The request has expired or was answered already.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Nothing was granted.')).toBeInTheDocument();
    first.unmount();

    const leave = vi.fn();
    const refused = new ApiRequestError('POST /api/oauth/consent failed: Forbidden', 403, {});
    render(
      <Consent
        env={STAGING}
        search="?request=request-1"
        api={stubConsent({ answer: vi.fn(async () => Promise.reject(refused)) })}
        leave={leave}
      />,
    );
    await screen.findByText('Fixture client');
    fireEvent.click(button('Allow'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The answer was not taken. It is not allowed here. Nothing was granted.',
    );
    expect(screen.getByText('POST /api/oauth/consent failed: Forbidden (403)')).not.toBeVisible();
    expect(leave).not.toHaveBeenCalled();
    expect(button('Allow')).toHaveAttribute('aria-disabled', 'false');
  });
});

describe('the AI access tab', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists every grant with who granted it, its scopes, expiry, last access and state', async () => {
    const used = new Date(Date.now() - 4 * 60_000).toISOString();
    const api = stubApi({
      list: vi.fn(async () => ({
        items: [
          grant({ lastAccessAt: used, lastTool: 'get_home' }),
          keyGrant('mhk_AbCd', {
            id: '10000000-0000-4000-8000-000000000002',
            name: 'mcp.sh',
            grantedBy: { username: 'nntin-bot', actor: 'agent' },
            mine: false,
            expiresAt: null,
            state: 'revoked',
          }),
        ],
      })),
    });
    render(<AccessTab api={api} />);
    const live = within(await screen.findByRole('table', { name: 'Live access' }));
    const ended = within(screen.getByRole('table', { name: 'Revoked access' }));
    expect(live.getAllByRole('row')).toHaveLength(2);
    expect(ended.getAllByRole('row')).toHaveLength(2);
    const connection = within(live.getAllByRole('row')[1]!);
    expect(connection.getByText('Connection')).toBeInTheDocument();
    expect(connection.getByText('Claude')).toBeInTheDocument();
    expect(connection.getByText('Stated by the program, not verified')).toBeInTheDocument();
    expect(connection.getByText(/the-owner \(owner\)/)).toBeInTheDocument();
    expect(connection.getByText('· you')).toBeInTheDocument();
    expect(connection.getByText('Read the home')).toBeInTheDocument();
    expect(connection.getByText('4 min ago · get_home')).toBeInTheDocument();
    expect(connection.getByText('active')).toBeInTheDocument();
    const key = within(ended.getAllByRole('row')[1]!);
    expect(key.getByText('Access key')).toBeInTheDocument();
    expect(key.getByText('mhk_AbCd…')).toBeInTheDocument();
    expect(key.getByText(/nntin-bot \(agent\)/)).toBeInTheDocument();
    expect(key.getByText('never')).toBeInTheDocument();
    expect(key.getByText('not yet')).toBeInTheDocument();
    expect(key.getByText('revoked')).toBeInTheDocument();
    expect(key.queryByText('· you')).not.toBeInTheDocument();
  });

  it('asks before it revokes, says what that means, and reads the list again', async () => {
    const grants = vi
      .fn<AccessApi['list']>()
      .mockResolvedValueOnce({ items: [grant()] })
      .mockResolvedValue({ items: [grant({ state: 'revoked' })] });
    const api = stubApi({ list: grants });
    render(<AccessTab api={api} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke Claude' }));
    expect(api.revoke).not.toHaveBeenCalled();
    const asked = within(screen.getByRole('group', { name: 'Revoke Claude?' }));
    expect(
      asked.getByText(
        'The AI can no longer reach this environment. To reconnect, connect again with sign-in and permission.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(asked.getByRole('button', { name: 'Keep' }));
    expect(screen.queryByRole('group', { name: 'Revoke Claude?' })).not.toBeInTheDocument();
    fireEvent.click(button('Revoke Claude'));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Revoke Claude?' })).getByRole('button', {
        name: 'Revoke',
      }),
    );
    await waitFor(() => expect(api.revoke).toHaveBeenCalledWith(grant().id));
    expect(await screen.findByRole('button', { name: 'Delete Claude' })).toBeInTheDocument();
    expect(grants).toHaveBeenCalledTimes(2);
    fireEvent.click(button('Delete Claude'));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith(grant().id));
  });

  const many = (live: number, ended: number) => [
    ...Array.from({ length: live }, (_, n) =>
      grant({ id: `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`, name: `Live ${n}` }),
    ),
    ...Array.from({ length: ended }, (_, n) =>
      keyGrant('mhk_mcp_', {
        id: `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
        name: `mcp.sh ${n}`,
        state: n % 10 === 9 ? 'expired' : 'revoked',
      }),
    ),
  ];

  it('shows the live grants first and folds the revoked and expired ones away', async () => {
    const api = stubApi({ list: vi.fn(async () => ({ items: many(3, 40) })) });
    render(<AccessTab api={api} />);
    const live = await screen.findByRole('table', { name: 'Live access' });
    expect(within(live).getAllByRole('row')).toHaveLength(1 + 3);
    expect(within(live).queryByText('revoked')).not.toBeInTheDocument();
    const fold = screen.getByRole('group', { name: 'Show 40 revoked' });
    expect(fold).not.toHaveAttribute('open');
    expect(fold.compareDocumentPosition(live) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    const summary = within(fold).getByRole('button', { name: 'Show 40 revoked' });
    fireEvent.click(summary);
    expect(fold).toHaveAttribute('open');
    const ended = within(fold).getByRole('table', { name: 'Revoked access' });
    expect(within(ended).getAllByRole('row')).toHaveLength(1 + 40);
  });

  it('says when nothing is live, and has no fold without a revoked grant', async () => {
    render(<AccessTab api={stubApi({ list: vi.fn(async () => ({ items: many(0, 2) })) })} />);
    expect(await screen.findByText('No connection or key is live.')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Show 2 revoked' })).toBeInTheDocument();
    cleanup();
    render(<AccessTab api={stubApi({ list: vi.fn(async () => ({ items: many(2, 0) })) })} />);
    await screen.findByRole('table', { name: 'Live access' });
    expect(screen.queryByRole('group', { name: /revoked/ })).not.toBeInTheDocument();
  });

  it('asks before it deletes all revoked, and deletes only those', async () => {
    const items = many(3, 40);
    const grants = vi
      .fn<AccessApi['list']>()
      .mockResolvedValueOnce({ items })
      .mockResolvedValue({ items: items.slice(0, 3) });
    const api = stubApi({ list: grants });
    render(<AccessTab api={api} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete all revoked' }));
    expect(within(asked()).getByText('Delete all 40 revoked?')).toBeInTheDocument();
    answer('Cancel');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(api.remove).not.toHaveBeenCalled();

    fireEvent.click(button('Delete all revoked'));
    answer('Delete all');
    await waitFor(() => expect(api.remove).toHaveBeenCalledTimes(40));
    const removed = vi.mocked(api.remove).mock.calls.map(([id]) => id);
    expect(new Set(removed)).toEqual(new Set(items.slice(3).map((g) => g.id)));
    expect(api.revoke).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByRole('group', { name: /revoked/ })).not.toBeInTheDocument(),
    );
    expect(grants).toHaveBeenCalledTimes(2);
  });

  it('says how many were not deleted when some fail', async () => {
    const items = many(0, 3);
    const remove = vi
      .fn<AccessApi['remove']>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValue(new Error('offline'));
    render(<AccessTab api={stubApi({ list: vi.fn(async () => ({ items })), remove })} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete all revoked' }));
    answer('Delete all');
    expect(await screen.findByText(/^2 entries were not deleted\./)).toBeInTheDocument();
  });

  it('creates a key with a name, a scope and an expiry, and shows it once', async () => {
    const api = stubApi();
    render(<AccessTab api={api} />);
    expect(
      await screen.findByText('Nothing is connected, and there is no key.'),
    ).toBeInTheDocument();
    expect(button('Create key')).toHaveAttribute('aria-disabled', 'true');
    const name = screen.getByRole('textbox', { name: 'Name of the key' });
    fireEvent.input(name, { target: { value: 'Laptop' } });
    await waitFor(() => expect(button('Create key')).toHaveAttribute('aria-disabled', 'false'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Read the home' }));
    expect(screen.getByText('Choose at least one.')).toBeInTheDocument();
    expect(button('Create key')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Read the home' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Expires' }), {
      target: { value: 'never' },
    });
    fireEvent.click(button('Create key'));
    await waitFor(() =>
      expect(api.createKey).toHaveBeenCalledWith({
        name: 'Laptop',
        scopes: ['home:read'],
        expiresIn: 'never',
      }),
    );
    const stored = await screen.findByText(/store it now: it will not be shown again/);
    const made = within(stored.closest('[role=status]') as HTMLElement);
    expect(made.getByLabelText('Access key')).toHaveTextContent('mhk_the-key-shown-once');
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  });

  it('offers a key the lifetimes of the design', async () => {
    render(<AccessTab api={stubApi()} />);
    const select = await screen.findByRole('combobox', { name: 'Expires' });
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Never', '1 day', '7 days', '30 days', '90 days', 'Until a date']);
  });

  it('says how long ago an access was', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    expect(ago('2026-12-01T11:59:50Z', now)).toBe('just now');
    expect(ago('2026-12-01T11:48:00Z', now)).toBe('12 min ago');
    expect(ago('2026-12-01T07:00:00Z', now)).toBe('5 h ago');
    expect(ago('2026-11-25T12:00:00Z', now)).toBe('6 days ago');
  });
});

describe('the Connect AI button of the Tools panel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const answering = (status: number, body: unknown) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(body), { status })),
    );

  it('names the state: not connected, connected, or idle for over 10 minutes', () => {
    expect(accessLabel({ enabled: true, connections: 0, lastAccessAt: null, recent: false })).toBe(
      'Connect AI, not connected',
    );
    expect(
      accessLabel({
        enabled: true,
        connections: 2,
        lastAccessAt: '2026-12-01T10:00:00Z',
        recent: true,
      }),
    ).toBe('Connect AI, 2 connected');
    expect(accessLabel({ enabled: true, connections: 1, lastAccessAt: null, recent: false })).toBe(
      'Connect AI, 1 connected, no access for over 10 minutes',
    );
  });

  it('is a button that opens the panel, with the number of active connections', async () => {
    answering(200, { enabled: true, connections: 2, lastAccessAt: null, recent: false });
    const onOpen = vi.fn();
    render(<ConnectAiButton onOpen={onOpen} />);
    const opener = await screen.findByRole('button', {
      name: 'Connect AI, 2 connected, no access for over 10 minutes',
    });
    expect(opener).not.toHaveAttribute('href');
    expect(screen.queryByRole('link')).toBeNull();
    expect(opener.querySelector('sakuga-badge')).toHaveAttribute('count', '2');
    expect(fetch).toHaveBeenCalledWith('/api/access/status', expect.anything());
    fireEvent.click(opener);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('is not there where MCP is off, which the api says without an error', async () => {
    answering(200, { enabled: false, connections: 0, lastAccessAt: null, recent: false });
    const { container } = render(<ConnectAiButton onOpen={() => {}} />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('is not there either when the status cannot be read', async () => {
    answering(404, { statusCode: 404, error: 'Not Found', message: 'Route not found' });
    const { container } = render(<ConnectAiButton onOpen={() => {}} />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

describe('the pages /connect and /connect/allow', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 })),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('/connect shows the same content as the panel, with its way back home', () => {
    render(<ConnectPage view="setup" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Connect AI' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '← Home' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Connect' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'AI access' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Which provider would you like to connect?' }),
    ).toBeInTheDocument();
  });

  it('/connect/allow stays the consent page of its own', () => {
    render(<ConnectPage view="allow" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Grant access' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Connect' })).toBeNull();
    expect(screen.getByText('There is no request to answer.')).toBeInTheDocument();
  });
});
