import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { security } from './index.mjs';

const linter = new Linter();

const linting = (rule) => {
  const config = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { security },
      rules: { [`security/${rule}`]: 'error' },
    },
  ];
  return (code) =>
    linter
      .verify(code, config, 'a.ts')
      .filter((message) => {
        assert.ok(!message.fatal, message.message);
        return message.ruleId === `security/${rule}`;
      })
      .map((message) => message.message);
};

describe('security/only-declared-public-paths', () => {
  const lint = linting('only-declared-public-paths');
  it('reports a call of publicPath', () => {
    const [message] = lint(`publicPath(app, { url: '/admin', handlers: {} });`);
    assert.match(message, /publicPath\( outside the routes of the edge's public paths/);
  });
  it('lets a signed-in route be', () => {
    assert.deepEqual(lint(`app.get('/admin', { schema }, handler); other.publicPath();`), []);
  });
});

describe('security/no-cors-header', () => {
  const lint = linting('no-cors-header');
  it('reports a CORS header in any case and as a template', () => {
    assert.equal(lint(`reply.header('Access-Control-Allow-Origin', '*');`).length, 1);
    assert.equal(lint('reply.header(`access-control-allow-credentials`, "true");').length, 1);
  });
  it('lets other headers be', () => {
    assert.deepEqual(lint(`reply.header('cache-control', 'no-store');`), []);
  });
});

describe('security/identity-headers-in-core', () => {
  const lint = linting('identity-headers-in-core');
  it('reports the identity and forwarding headers', () => {
    for (const name of [
      'x-authentik-username',
      'X-Authentik-Groups',
      'x-forwarded-for',
      'x-forwarded-host',
      'x-real-ip',
      'cf-connecting-ip',
      'x-my-home-actor',
      'forwarded',
    ])
      assert.equal(lint(`request.headers['${name}'];`).length, 1, name);
  });
  it('lets other headers be', () => {
    assert.deepEqual(lint(`request.headers['idempotency-key']; const a = 'x-authentik';`), []);
  });
});

describe('security/no-hijack', () => {
  const lint = linting('no-hijack');
  it('reports reply.hijack()', () => {
    assert.match(lint(`reply.hijack();`)[0], /skips Fastify's serializer/);
  });
  it('lets a property named so be', () => {
    assert.deepEqual(lint(`const hijack = 1; reply['hijack'];`), []);
  });
});

describe('security/no-dynamic-code', () => {
  const lint = linting('no-dynamic-code');
  it('reports eval, new Function and the modules that run code', () => {
    assert.equal(lint(`eval(input);`).length, 1);
    assert.equal(lint(`new Function('a', body);`).length, 1);
    for (const name of ['child_process', 'node:child_process', 'vm', 'node:vm', 'worker_threads']) {
      assert.equal(lint(`import { x } from '${name}';`).length, 1, name);
      assert.equal(lint(`await import('${name}');`).length, 1, name);
      assert.equal(lint(`require('${name}');`).length, 1, name);
      assert.equal(lint(`export * from '${name}';`).length, 1, name);
    }
  });
  it('lets other modules and methods be', () => {
    assert.deepEqual(
      lint(`import { readFile } from 'node:fs/promises'; obj.eval(x); JSON.parse(x);`),
      [],
    );
  });
});

describe('security/no-disable', () => {
  const lint = linting('no-disable');
  it('reports a disable comment that names a security rule', () => {
    assert.equal(lint(`// eslint-disable-next-line security/no-hijack\nreply.hijack();`).length, 1);
    assert.equal(lint(`/* eslint-disable no-console, security/no-cors-header */`).length, 1);
  });
  it('lets one that names another rule be', () => {
    assert.deepEqual(
      lint(`// eslint-disable-next-line no-console -- security/no-hijack is fine`),
      [],
    );
  });
});
