import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { growth, heldRules, main, shape } from './ratchet.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const ESLINT = path.join(path.dirname(require.resolve('eslint/package.json')), 'bin/eslint.js');

const entry = (counts) =>
  Object.fromEntries(Object.entries(counts).map(([rule, count]) => [rule, { count }]));

describe('the growth of the suppressions between two commits', () => {
  const before = {
    'a.ts': entry({ 'escapes/no-double-cast': 2 }),
    'b.ts': entry({ 'escapes/no-non-null': 3 }),
  };

  it('fails a file with one more than its baseline, naming the file and the alternatives', () => {
    const found = growth('s.json', before, {
      ...before,
      'a.ts': entry({ 'escapes/no-double-cast': 3 }),
    });
    assert.equal(found.length, 2);
    assert.match(found[0], /escapes\/no-double-cast grew from 2 to 3/);
    assert.match(found[1], /^s\.json: a\.ts has 3 of escapes\/no-double-cast, more than its 2/);
    assert.match(found[1], /type guard, a zod parse at the boundary, the typed wrapper/);
  });

  it('fails a new file with a suppression', () => {
    const found = growth('s.json', before, {
      ...before,
      'c.ts': entry({ 'escapes/no-double-cast': 1 }),
    });
    assert.ok(found.some((line) => /c\.ts is new with 1 of escapes\/no-double-cast/.test(line)));
  });

  it('passes a lower count, a removed file, and a file moved with its count', () => {
    assert.deepEqual(
      growth('s.json', before, { 'a.ts': entry({ 'escapes/no-double-cast': 1 }) }),
      [],
    );
    assert.deepEqual(
      growth('s.json', before, { 'a.ts': before['a.ts'], 'moved/b.ts': before['b.ts'] }),
      [],
    );
  });
});

describe('the shape of the suppressions', () => {
  it('never holds a promise rule in the type-aware baseline: those were errors without exceptions before', () => {
    const found = shape(
      'eslint-suppressions.types.json',
      {
        'a.ts': entry({
          '@typescript-eslint/no-floating-promises': 1,
          '@typescript-eslint/no-unsafe-call': 1,
        }),
      },
      () => true,
    );
    assert.equal(found.length, 1);
    assert.match(
      found[0],
      /suppresses @typescript-eslint\/no-floating-promises, which is not a ratcheted rule/,
    );
  });

  it('fails a rule that is not ratcheted and a file that is gone', () => {
    const found = shape(
      's.json',
      {
        'a.ts': entry({ 'import-layers/order': 1 }),
        'gone.ts': entry({ 'escapes/no-non-null': 1 }),
      },
      (file) => file !== 'gone.ts',
    );
    assert.equal(found.length, 2);
    assert.match(found[0], /a\.ts suppresses import-layers\/order, which is not a ratcheted rule/);
    assert.match(
      found[1],
      /gone\.ts no longer exists\. Run the lint command with --prune-suppressions/,
    );
  });
});

describe('the baseline in eslint itself', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'escapes-ratchet-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const parser = import.meta.resolve('typescript-eslint');
  const plugin = pathToFileURL(path.join(here, 'index.mjs')).href;
  writeFileSync(
    path.join(dir, 'eslint.config.mjs'),
    `import tseslint from '${parser}';\nimport { ESCAPES_BLOCKS } from '${plugin}';\n` +
      `export default [{ files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } }, ` +
      `...ESCAPES_BLOCKS.map((block) => ({ ...block, plugins: { ...block.plugins, '@typescript-eslint': tseslint.plugin } }))];\n`,
  );
  const casts = (n) =>
    Array.from({ length: n }, (_, i) => `export const c${i} = window as unknown as Date;`).join(
      '\n',
    ) + '\n';
  const eslint = (...args) =>
    spawnSync(process.execPath, [ESLINT, ...args], { cwd: dir, encoding: 'utf8' });
  const suppressions = () => JSON.parse(readFileSync(path.join(dir, 'eslint-suppressions.json')));

  it('holds two casts after --suppress-rule', () => {
    writeFileSync(path.join(dir, 'a.ts'), casts(2));
    const run = eslint('a.ts', '--suppress-rule', 'escapes/no-double-cast');
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.deepEqual(suppressions(), { 'a.ts': entry({ 'escapes/no-double-cast': 2 }) });
    assert.equal(eslint('a.ts').status, 0);
  });

  it('fails one more cast than the baseline, naming the file', () => {
    writeFileSync(path.join(dir, 'a.ts'), casts(3));
    const run = eslint('a.ts');
    assert.equal(run.status, 1);
    assert.match(run.stdout, /a\.ts/);
    assert.match(run.stdout, /`as unknown as` claims a type the compiler cannot check/);
  });

  it('fails one cast fewer until the baseline is lowered with --prune-suppressions', () => {
    writeFileSync(path.join(dir, 'a.ts'), casts(1));
    const run = eslint('a.ts');
    assert.equal(run.status, 2);
    assert.match(run.stderr, /--prune-suppressions/);
    assert.equal(eslint('a.ts', '--prune-suppressions').status, 0);
    assert.deepEqual(suppressions(), { 'a.ts': entry({ 'escapes/no-double-cast': 1 }) });
    assert.equal(eslint('a.ts').status, 0);
  });

  it('fails a new file with a cast', () => {
    writeFileSync(path.join(dir, 'b.ts'), casts(1));
    const run = eslint('a.ts', 'b.ts');
    assert.equal(run.status, 1);
    assert.match(run.stdout, /b\.ts/);
    assert.doesNotMatch(run.stdout, /a\.ts/);
  });
});

describe('the growth check of a pull request', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'escapes-diff-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim();
  };
  const baseline = (count) =>
    writeFileSync(
      path.join(dir, 'eslint-suppressions.json'),
      JSON.stringify({ 'a.ts': entry({ 'escapes/no-non-null': count }) }),
    );
  const commit = (message) => {
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  const check = (base, head) => {
    const errors = [];
    const status = main(['--diff', base, head], { cwd: dir, error: (e) => errors.push(e) });
    return { status, errors };
  };

  git('init', '-q', '-b', 'main');
  mkdirSync(path.join(dir, 'tools/eslint/escapes'), { recursive: true });
  writeFileSync(
    path.join(dir, 'tools/eslint/escapes/index.mjs'),
    "export const RATCHETED_RULES = ['escapes/no-non-null'];\n",
  );
  writeFileSync(path.join(dir, 'a.ts'), 'export {};');
  writeFileSync(path.join(dir, 'b.ts'), 'export {};');
  writeFileSync(path.join(dir, 'eslint-suppressions.types.json'), '{}');
  baseline(5);
  const forked = commit('the baseline');
  git('checkout', '-q', '-b', 'feature');
  writeFileSync(path.join(dir, 'b.ts'), 'export const b = 1;');
  const untouched = commit('a change that leaves the baseline alone');
  git('checkout', '-q', 'main');
  baseline(3);
  const pruned = commit('another pull request lowers the baseline');

  it('passes a pull request that branched before the base lowered the baseline', () => {
    git('checkout', '-q', untouched);
    assert.deepEqual(check(pruned, untouched), { status: 0, errors: [] });
  });

  it('fails a pull request that grows a count from where it branched', () => {
    git('checkout', '-q', 'feature');
    baseline(6);
    const grown = commit('one more');
    const { status, errors } = check(pruned, grown);
    assert.equal(status, 1);
    assert.ok(
      errors.some((line) => /a\.ts has 6 of escapes\/no-non-null, more than its 5/.test(line)),
    );
    assert.equal(git('merge-base', pruned, grown), forked);
  });
});

describe('a rule turned on by the pull request', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'escapes-new-rule-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim();
  };
  const write = (file, text) => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  };
  const commit = (message) => {
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  const check = (base, head) => {
    const errors = [];
    const status = main(['--diff', base, head], { cwd: dir, error: (e) => errors.push(e) });
    return { status, errors };
  };

  git('init', '-q', '-b', 'main');
  write('a.ts', 'export {};');
  write('tools/eslint/escapes/index.mjs', "export const R = ['escapes/no-non-null'];\n");
  write(
    'eslint-suppressions.json',
    JSON.stringify({ 'a.ts': entry({ 'escapes/no-non-null': 2 }) }),
  );
  write('eslint-suppressions.types.json', '{}');
  const base = commit('the base holds no-non-null');

  it('reads the rules the base holds from its rules module', () => {
    assert.deepEqual(
      [...heldRules("['escapes/no-non-null', '@typescript-eslint/no-unsafe-call']")],
      ['escapes/no-non-null', '@typescript-eslint/no-unsafe-call'],
    );
  });

  it('lets the pull request that turns a rule on bring its first baseline', () => {
    git('checkout', '-q', '-b', 'typed', base);
    write(
      'tools/eslint/escapes/index.mjs',
      "export const R = ['escapes/no-non-null'];\nexport const T = ['@typescript-eslint/no-unsafe-call'];\n",
    );
    write(
      'eslint-suppressions.types.json',
      JSON.stringify({ 'a.ts': entry({ '@typescript-eslint/no-unsafe-call': 3 }) }),
    );
    const head = commit('turn on no-unsafe-call');
    assert.deepEqual(check(base, head), { status: 0, errors: [] });
  });

  it('still fails a rule the base held that grows in the same pull request', () => {
    write(
      'eslint-suppressions.json',
      JSON.stringify({ 'a.ts': entry({ 'escapes/no-non-null': 3 }) }),
    );
    const head = commit('one more !');
    const { status, errors } = check(base, head);
    assert.equal(status, 1);
    assert.ok(errors.some((line) => /escapes\/no-non-null grew from 2 to 3/.test(line)));
    assert.ok(!errors.some((line) => /no-unsafe-call/.test(line)));
  });
  it('lets the pull request that adds the size rules bring their baseline, and holds it afterwards', () => {
    git('checkout', '-q', '-b', 'size', base);
    write('tools/eslint/size/index.mjs', "export const S = ['size/max-state'];\n");
    write(
      'eslint-suppressions.json',
      JSON.stringify({ 'a.ts': entry({ 'escapes/no-non-null': 2, 'size/max-state': 4 }) }),
    );
    const sized = commit('turn on size/max-state');
    assert.deepEqual(check(base, sized), { status: 0, errors: [] });
    write(
      'eslint-suppressions.json',
      JSON.stringify({ 'a.ts': entry({ 'escapes/no-non-null': 2, 'size/max-state': 5 }) }),
    );
    const head = commit('one more state');
    const { status, errors } = check(sized, head);
    assert.equal(status, 1);
    assert.ok(errors.some((line) => /size\/max-state grew from 4 to 5/.test(line)));
    assert.ok(errors.some((line) => /owner module of their feature folder/.test(line)));
  });
});
