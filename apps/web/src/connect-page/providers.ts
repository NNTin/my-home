import { MCP_PATH } from '@my-home/shared/access';

export type EnvironmentName = 'production' | 'staging' | 'local';

export interface Environment {
  name: EnvironmentName;
  origin: string;
  address: string;
  serverName: string;
  title: string;
}

export function environmentOf(location: Pick<Location, 'origin' | 'hostname'>): Environment {
  const host = location.hostname;
  const name: EnvironmentName =
    host === 'localhost' || host === '127.0.0.1'
      ? 'local'
      : host.split('.')[0]!.endsWith('-staging')
        ? 'staging'
        : 'production';
  return {
    name,
    origin: location.origin,
    address: `${location.origin}${MCP_PATH}`,
    serverName: name === 'production' ? 'my-home' : `my-home-${name}`,
    title: name === 'production' ? 'my-home' : `my-home (${name})`,
  };
}

export interface SetupStep {
  title: string;
  text: string[];
  copy?: { label: string; value: string };
  open?: { label: string; href: string };
}

export interface SetupRoute {
  id: string;
  name: string;
  steps: SetupStep[];
  viewer?: string;
}

export interface Fact {
  label: string;
  value: string;
  copy?: boolean;
}

export interface Provider {
  id: 'claude' | 'chatgpt' | 'gemini' | 'copilot' | 'other';
  name: string;
  subtitle: string;
  routes: SetupRoute[];
  note?: { lead: string; text: string[]; facts: Fact[]; viewer?: string };
}

export const QUESTION = 'Is my-home connected?';
export const ANSWER =
  'Yes. I can see the home with its levels, rooms and furniture. What would you like to know?';
export const ISSUES_URL = 'https://github.com/NNTin/my-home/issues';
export const SHOW_QUESTION = 'Show me the kitchen';
export const VIEWER_REFRESH =
  'Connected before the viewer existed? Refresh the server in the program (in ChatGPT: "Refresh" on the custom MCP server) to get it.';
const shows = (who: string) =>
  `${who} can also show the apartment in 3D inside the chat. Ask: "${SHOW_QUESTION}"`;

const ask = (how: string): SetupStep => ({
  title: 'Ask whether it is connected',
  text: [how],
});

export function providers(env: Environment): Provider[] {
  const { address, serverName } = env;
  const copyAddress = (text: string[]): SetupStep => ({
    title: 'Copy the address',
    text,
    copy: { label: 'Address', value: address },
  });
  const allow =
    'my-home opens in the browser, behind its sign-in if needed. Choose what the AI may do and for how long, then Allow.';
  const command = `claude mcp add --transport http --scope user ${serverName} ${address}`;
  const entry = JSON.stringify({ mcpServers: { [serverName]: { serverUrl: address } } });

  return [
    {
      id: 'claude',
      name: 'Claude',
      subtitle: 'Connector or Claude Code',
      routes: [
        {
          id: 'connector',
          name: 'Connector',
          steps: [
            copyAddress(['For claude.ai and the desktop app.']),
            {
              title: 'Add the connector',
              text: [
                `In Claude's connector settings choose "Add custom connector". Name it ${serverName}, paste the address as the server URL, then "Add".`,
                'Leave the advanced settings empty: Claude registers itself.',
                'In a Team or Enterprise organisation an owner adds the connector for the organisation.',
              ],
              open: {
                label: 'Open connector settings',
                href: 'https://claude.ai/settings/connectors',
              },
            },
            {
              title: 'Connect and allow',
              text: [`Press "Connect" next to ${serverName}.`, allow],
            },
            ask(`In a new chat, ask: "${QUESTION}"`),
          ],
          viewer: shows('Claude on the web and in the desktop app'),
        },
        {
          id: 'terminal',
          name: 'Terminal',
          steps: [
            {
              title: 'Copy the command',
              text: ['For Claude Code. It adds my-home for all your projects.'],
              copy: { label: 'Command', value: command },
            },
            {
              title: 'Run it in the terminal',
              text: [
                `Then start Claude Code. It confirms that the MCP server ${serverName} was added.`,
              ],
            },
            {
              title: 'Sign in',
              text: [
                `In Claude Code type /mcp, choose ${serverName}, then "Authenticate".`,
                'The browser opens my-home: choose what the AI may do, then Allow.',
              ],
            },
            ask(`Ask: "${QUESTION}"`),
          ],
        },
      ],
    },
    {
      id: 'chatgpt',
      name: 'ChatGPT',
      subtitle: 'Custom MCP server',
      routes: [
        {
          id: 'chatgpt',
          name: 'ChatGPT',
          steps: [
            copyAddress(['It works on chatgpt.com.']),
            {
              title: 'Add the MCP server',
              text: [
                `In ChatGPT's plugins choose "Add", then "Add custom MCP server". Name it ${serverName} and paste the address as "Server URL".`,
                'Leave authentication on "OAuth", confirm the notice, then "Create as plugin".',
              ],
              open: { label: 'Open ChatGPT', href: 'https://chatgpt.com/' },
            },
            {
              title: 'Connect and allow',
              text: [`Press "Connect ${serverName}".`, allow],
            },
            ask(`In a new chat select ${serverName} under "+", then ask: "${QUESTION}"`),
          ],
          viewer: shows('ChatGPT'),
        },
      ],
    },
    {
      id: 'gemini',
      name: 'Gemini',
      subtitle: 'Custom app or Antigravity',
      routes: [
        {
          id: 'app',
          name: 'App',
          steps: [
            copyAddress([
              'Google offers custom apps only on gemini.google.com, with a personal account and the conditions Google states.',
              'With a work or school account, take the Antigravity route.',
            ]),
            {
              title: 'Add the custom app',
              text: [
                'In Gemini open "Settings", "Connected Apps", and under "Custom apps" choose "Add a custom app".',
                'Paste the address as "MCP server URL", then "Next". Leave the advanced features empty.',
              ],
              open: { label: 'Open Gemini', href: 'https://gemini.google.com/' },
            },
            { title: 'Connect and allow', text: [allow] },
            ask(`In a new chat, ask: "${QUESTION}"`),
          ],
        },
        {
          id: 'antigravity',
          name: 'Antigravity',
          steps: [
            {
              title: 'Copy the entry',
              text: [
                'For one project only, it belongs in .agents/mcp_config.json in the project folder.',
              ],
              copy: { label: 'Entry', value: entry },
            },
            {
              title: 'Add it to the configuration',
              text: [
                'The file is ~/.gemini/config/mcp_config.json.',
                `If it has an "mcpServers" block already, add only "${serverName}" to it. Then restart Antigravity.`,
              ],
            },
            {
              title: 'Sign in',
              text: [
                `Type /mcp and choose "Authenticate" next to ${serverName}. In the browser: Allow.`,
                'If Antigravity then asks for a code, paste the one the page shows.',
              ],
            },
            ask(`Ask: "${QUESTION}"`),
          ],
        },
      ],
    },
    {
      id: 'copilot',
      name: 'Microsoft 365 Copilot',
      subtitle: 'Organisations only',
      routes: [],
      note: {
        lead: 'Only through your IT administration.',
        text: [
          "Copilot takes custom MCP servers only when the organisation's administration sets them up, for example in Copilot Studio.",
          'For the administration:',
        ],
        facts: [
          { label: 'Address', value: address, copy: true },
          { label: 'Transport', value: 'Streamable HTTP' },
          {
            label: 'Authentication',
            value: 'OAuth with Dynamic Client Registration, no client secret',
          },
          { label: 'Scope', value: 'home:read' },
        ],
        viewer: shows('Once the server is set up, Microsoft 365 Copilot'),
      },
    },
    {
      id: 'other',
      name: 'Other providers',
      subtitle: 'Any program with MCP',
      routes: [],
      note: {
        lead: 'my-home speaks MCP, an open standard.',
        text: [
          'Look in the program\'s settings for "MCP server", "connector", "plugin", "integration" or "custom app".',
          'If the program knows only API keys, create an access key on the AI access tab and send it as the header Authorization: Bearer <key>.',
          'If the program insists on a client ID or a client secret, it cannot connect yet.',
        ],
        facts: [
          { label: 'Address', value: address, copy: true },
          { label: 'Transport', value: 'Streamable HTTP' },
          { label: 'Authentication', value: 'OAuth, leave client ID and client secret empty' },
        ],
        viewer: shows(
          'A program with MCP Apps (VS Code with GitHub Copilot, Cursor, Goose and others)',
        ),
      },
    },
  ];
}

const KNOWN_REDIRECT_HOSTS = ['claude.ai', 'claude.com', 'chatgpt.com'];

export type RedirectKind = 'known' | 'local' | 'unknown';

export function redirectKind(host: string): RedirectKind {
  const name = host.replace(/:\d+$/, '').toLowerCase();
  if (name === 'localhost' || name === '127.0.0.1') return 'local';
  return KNOWN_REDIRECT_HOSTS.some((known) => name === known || name.endsWith(`.${known}`))
    ? 'known'
    : 'unknown';
}
