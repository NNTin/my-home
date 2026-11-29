import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const root = fileURLToPath(new URL('../..', import.meta.url));
const eslint = new ESLint({ cwd: root });
const RULES = new Set(['no-restricted-imports', 'no-restricted-syntax']);
const lint = async (filePath, code) => {
  const [result] = await eslint.lintText(code, { filePath: `${root}/${filePath}` });
  return result.messages
    .filter((message) => RULES.has(message.ruleId))
    .map((message) => message.message);
};

describe('API shapes live in packages/shared', () => {
  it('fails zod in an api route and in the web app, as uses.ts and notes.ts had it', async () => {
    for (const file of ['apps/api/src/routes/uses.ts', 'apps/web/src/api/index.ts']) {
      const messages = await lint(file, "import { z } from 'zod';\nexport const A = z.null();\n");
      assert.equal(messages.length, 1, file);
      assert.match(
        messages[0],
        /live in packages\/shared: import the schema from @my-home\/shared/,
      );
    }
  });

  it('leaves the api config, its stored data and the tests alone', async () => {
    for (const file of [
      'apps/api/src/core/config.ts',
      'apps/api/src/db/photos.ts',
      'apps/web/src/api/index.test.ts',
      'apps/api/test/uses.test.ts',
    ])
      assert.deepEqual(
        await lint(file, "import { z } from 'zod';\nexport const A = z.null();\n"),
        [],
        file,
      );
  });
});

describe('api tests use fastify.inject', () => {
  it('fails a listening server in an api test', async () => {
    const messages = await lint('apps/api/test/a.test.ts', 'await ctx.app.listen({ port: 0 });\n');
    assert.match(messages[0], /app\.inject \(fastify\.inject\), never a listening server/);
  });

  it('passes inject, and the server itself', async () => {
    assert.deepEqual(
      await lint('apps/api/test/a.test.ts', "await ctx.app.inject({ url: '/' });\n"),
      [],
    );
    assert.deepEqual(
      await lint('apps/api/src/server.ts', 'await app.listen({ port: 3000 });\n'),
      [],
    );
  });
});

describe('web tests never need WebGL', () => {
  it('fails a real canvas, a WebGL renderer and a WebGL context in a web test', async () => {
    for (const code of [
      "import { Canvas } from '@react-three/fiber';\n",
      "import { WebGLRenderer } from 'three';\n",
      "document.createElement('canvas').getContext('webgl2');\n",
    ]) {
      const messages = await lint('apps/web/src/scene/a.test.tsx', code);
      assert.equal(messages.length, 1, code);
      assert.match(messages[0], /jsdom without WebGL/);
    }
  });

  it('passes hooks, three.js maths and a 2d context, and the app itself', async () => {
    for (const code of [
      "import { useFrame } from '@react-three/fiber';\n",
      "import { Vector3 } from 'three';\n",
      "document.createElement('canvas').getContext('2d');\n",
    ])
      assert.deepEqual(await lint('apps/web/src/scene/a.test.tsx', code), [], code);
    assert.deepEqual(
      await lint('apps/web/src/scene/Scene.tsx', "import { Canvas } from '@react-three/fiber';\n"),
      [],
    );
  });
});
