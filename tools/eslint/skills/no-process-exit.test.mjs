import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-process-exit');

describe('skills/no-process-exit', () => {
  it('fails the authenticated request that left the whole script on a redirect to the sign-on', () => {
    const before = `
      export async function authedRequest(url: string) {
        const response = await request(url);
        if (response.status === 302) {
          console.error('redirected to the sign-on');
          process.exit(1);
        }
        return response;
      }`;
    assert.deepEqual(lint(before).length, 1);
    assert.match(
      lint(before)[0],
      /let run\(\) or execute\(\) in my-home-environments\/src\/exit\.ts set process\.exitCode/,
    );
  });

  it('passes the request that returns the redirect as a result', () => {
    const after = `
      export async function authedRequest(url: string) {
        const response = await request(url);
        if (response.status === 302) return { kind: 'sso' } as const;
        return { kind: 'ok', response } as const;
      }
      export function run(command: Command) {
        void execute(command, process.argv.slice(2)).then((code) => { process.exitCode = code; });
      }`;
    assert.deepEqual(lint(after), []);
  });
});
