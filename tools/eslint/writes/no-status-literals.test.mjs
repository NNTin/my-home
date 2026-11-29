import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-status-literals');

const A_CONFLICT_WAS_A_STATUS_AND_A_FREE_OBJECT = `
export const notFound = (kind: string, id: string) => problem(404, \`\${kind} "\${id}" not found\`);

export const conflict = (message: string, currentVersion: number, conflicts: string[] = []) =>
  problem(409, message, { currentVersion, conflicts });

app.post('/photos/:id/purge', async (request, reply) => {
  if (result === 'not-found') return reply.code(404).send(notFound(kind, id));
  return reply.code(409).send(error(409, 'Conflict', \`\${kind} is not in the trash\`));
});
`;

const THE_FAILURE_IS_A_TYPE = `
app.put(
  '/homes/:homeId/settings',
  {
    schema: {
      params: HomeSettingsParams,
      body: PutHomeSettingsBody,
      response: { 200: HomeSettings, ...fails.invalid, ...fails.gone, ...fails.conflict },
    },
  },
  async (request) => {
    if (!home) throw notFound('Home', request.params.homeId);
    if (stale) throw conflict('Version 1 is stale', { currentVersion: 2, conflicts: ['version'] });
    return settings.put(request.params.homeId, request.body, actor);
  },
);
`;

describe('writes/no-status-literals', () => {
  it('fails the 404 and the 409 that each store and route built by hand', () => {
    const messages = lint(A_CONFLICT_WAS_A_STATUS_AND_A_FREE_OBJECT, 'store.ts');
    assert.equal(messages.length, 5);
    assert.match(messages[0], /^404 outside apps\/api\/src\/core\/errors\.ts/);
    assert.match(messages[0], /notFound\(kind, id\).*\.\.\.fails\.gone/);
    assert.match(
      messages[1],
      /^409 outside .*conflict\(message, \{ currentVersion, conflicts \}\)/,
    );
  });

  it('passes the route that throws a typed failure and names it in its response schema', () => {
    assert.deepEqual(lint(THE_FAILURE_IS_A_TYPE, 'route.ts'), []);
  });

  it('fails a 412 and a response schema keyed by a literal, and passes other numbers', () => {
    assert.match(lint('reply.code(412);', 'a.ts')[0], /there is no 412/);
    assert.equal(lint('const response = { 200: Home, 404: ApiError };', 'a.ts').length, 1);
    assert.deepEqual(lint(`const a = [200, 201, 204, 400, 422, 4040, '404'];`, 'a.ts'), []);
  });
});
