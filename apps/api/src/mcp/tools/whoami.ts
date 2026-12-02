import { z } from 'zod';
import { defineTool } from '../registry';

export const WhoAmI = z.strictObject({
  username: z.string().nullable(),
  actor: z.enum(['owner', 'agent']),
  access: z.strictObject({ kind: z.enum(['connection', 'key']), name: z.string() }),
  scopes: z.array(z.string()),
  environment: z.enum(['development', 'staging', 'production']),
  commit: z.string().nullable(),
  expiresAt: z.string().nullable(),
});

export const whoami = defineTool({
  name: 'whoami',
  title: 'Who am I',
  description:
    'Who granted this access to my-home, what it may do, which environment answers and until when. Use it to check that my-home is connected.',
  scope: null,
  input: z.strictObject({}),
  output: WhoAmI,
  run: ({ caller, environment }) => ({
    username: caller.username,
    actor: caller.actor,
    access: { kind: caller.grantKind, name: caller.name },
    scopes: [...caller.scopes],
    environment: environment.environmentName,
    commit: environment.commit,
    expiresAt: caller.expiresAt ? caller.expiresAt.toISOString() : null,
  }),
});
