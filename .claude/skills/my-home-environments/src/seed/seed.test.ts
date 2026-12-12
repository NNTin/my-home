import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runTool, type Tool } from '../client/tool';
import { seed } from '../commands/seed';
import { EXIT, execute } from '../exit';
import { fakeSite, status } from '../fixtures';
import { captureIo } from '../testing';

const HOMES = {
  items: [
    {
      id: 'home',
      name: 'Home',
      schemaVersion: 1,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ],
};

const GIT =
  '{\n  "schemaVersion": 1,\n  "homeId": "home",\n  "placements": [],\n  "openingOverrides": [],\n  "notes": []\n}\n';

function world(envSeed = GIT, refused: string | null = null, checker: 'fake' | 'missing' = 'fake') {
  const cwd = mkdtempSync(path.join(tmpdir(), 'seed-test-'));
  mkdirSync(path.join(cwd, 'data/homes'), { recursive: true });
  writeFileSync(path.join(cwd, 'data/homes/home.json'), '{}');
  writeFileSync(path.join(cwd, 'data/homes/home.seed.json'), GIT);
  const checks: string[][] = [];
  const tool: Tool = async (command, args, out) => {
    if (command === 'diff') return runTool(command, args, out);
    checks.push([command, ...args]);
    if (checker === 'missing') return { missing: command };
    if (refused) {
      out.stderr.write(`${refused}\n`);
      return { code: 1 };
    }
    return { code: 0 };
  };
  const site = fakeSite((request) => {
    if (request.path === '/api/homes') return HOMES;
    if (/^\/api\/homes\/[^/]+\/seed$/.test(request.path)) {
      return request.method === 'PUT'
        ? { homes: [], typeNotes: { created: [], updated: [], deleted: [] } }
        : envSeed;
    }
    return status(404, {});
  });
  const command = (seedCheck: string | undefined = undefined) =>
    seed(() => ({ connect: site.connect, tool, seedCheck, cwd }));
  return { cwd, checks, site, command };
}

async function run(command: ReturnType<typeof seed>, args: string[]) {
  const io = captureIo();
  const code = await execute(command, args, io);
  return { code, io };
}

describe('seed.sh (seed.test.sh)', () => {
  it("export prints the environment's seed as is and checks its geometry against the home in git", async () => {
    const w = world();
    const { code, io } = await run(w.command(), ['staging', 'export']);
    expect(code).toBe(EXIT.ok);
    expect(io.output()).toBe(GIT);
    expect(w.site.sent[1]?.headers.get('x-my-home-actor')).toBe('agent');
    expect(w.site.lines()).toEqual(['staging GET /api/homes', 'staging GET /api/homes/home/seed']);
    expect(w.checks[0]?.slice(0, 4)).toEqual(['pnpm', '--silent', 'check:seed', '--seed']);
    expect(w.checks[0]?.slice(-2)).toEqual(['--home', path.join(w.cwd, 'data/homes/home.json')]);
  });

  it('SEED_CHECK names the checker instead of pnpm', async () => {
    const w = world();
    await run(w.command('/bin/checker'), ['staging', 'export']);
    expect(w.checks[0]?.[0]).toBe('/bin/checker');
  });

  it('a refused placement exits 6, still prints the seed, and says what to do', async () => {
    const w = world(
      GIT,
      'souterrain-chair-1 (furniture.chair), wall: The chair stands in the wall w',
    );
    const { code, io } = await run(w.command(), ['staging', 'export']);
    expect(code).toBe(EXIT.rejected);
    expect(io.output()).toBe(GIT);
    expect(io.errors()).toContain('souterrain-chair-1 (furniture.chair), wall:');
    expect(io.errors()).toContain('did not pass the geometry check');
  });

  it('--unchecked prints the seed and runs no check', async () => {
    const w = world(GIT, 'refused');
    const { code, io } = await run(w.command(), ['staging', 'export', '--unchecked']);
    expect([code, io.output(), w.checks]).toEqual([EXIT.ok, GIT, []]);
  });

  it('without pnpm the check could not run: exit 1, never 0, and it says so', async () => {
    const w = world(GIT, null, 'missing');
    const { code, io } = await run(w.command(), ['staging', 'export']);
    expect(code).toBe(EXIT.error);
    expect(io.errors()).toContain('pnpm is not installed here');
  });

  it('a home that is not in git is exported with a note that its geometry is not checked', async () => {
    const w = world();
    const { io } = await run(w.command(), ['staging', 'export', '--home', 'elsewhere']);
    expect(io.errors()).toContain('geometry not checked');
    expect(w.checks).toEqual([]);
  });

  it('diff: no drift exits 0; drift exits 5 with the environment as +', async () => {
    const same = world();
    const none = await run(same.command(), ['staging', 'diff']);
    expect([none.code, none.io.errors()]).toEqual([
      EXIT.ok,
      'no drift: staging matches data/homes/home.seed.json\n',
    ]);
    const drifted = world(GIT.replace('"homeId": "home"', '"homeId": "elsewhere"'));
    const { code, io } = await run(drifted.command(), ['production', 'diff', '--home', 'home']);
    expect(code).toBe(EXIT.differs);
    expect(io.output()).toContain('+  "homeId": "elsewhere",');
    expect(io.output()).toContain('+++ production: /api/homes/home/seed');
  });

  it('diff needs the git file', async () => {
    const w = world();
    expect((await run(w.command(), ['staging', 'diff', '--file', 'nope.json'])).code).toBe(
      EXIT.error,
    );
  });

  it('import is refused without --allow-write and sends nothing; with it, it puts the file', async () => {
    const w = world();
    expect((await run(w.command(), ['staging', 'import'])).code).toBe(EXIT.usage);
    expect(w.site.sent).toEqual([]);
    const { code } = await run(w.command(), [
      'staging',
      'import',
      '--allow-write',
      '--home',
      'home',
    ]);
    expect(code).toBe(EXIT.ok);
    expect(w.site.lines()).toEqual([`staging PUT /api/homes/home/seed ${GIT}`]);
  });

  it('import refuses a file that is not a seed, before sending it', async () => {
    const w = world();
    writeFileSync(path.join(w.cwd, 'bad.json'), '{"placements": []}');
    const { code, io } = await run(w.command(), [
      'staging',
      'import',
      '--allow-write',
      '--home',
      'home',
      '--file',
      'bad.json',
    ]);
    expect(code).toBe(EXIT.error);
    expect(io.errors()).toMatch(/bad\.json answered an unexpected shape: schemaVersion/);
    expect(w.site.sent).toEqual([]);
  });

  it('export refuses a seed with an id twice before it prints or checks anything', async () => {
    const bed = {
      id: 'souterrain-bed-1',
      typeId: 'furniture.bed',
      name: 'Bed',
      levelId: 'souterrain',
      position: { x: 0, z: 0 },
      rotationY: 0,
      params: {},
    };
    const twice = JSON.stringify({
      schemaVersion: 1,
      homeId: 'home',
      placements: [bed, { ...bed, name: 'Another bed' }],
      openingOverrides: [],
      notes: [],
    });
    const w = world(twice);
    const { code, io } = await run(w.command(), ['staging', 'export']);
    expect(code).toBe(EXIT.error);
    expect(io.output()).toBe('');
    expect(io.errors()).toMatch(
      /"souterrain-bed-1" is in placements twice: at placements\[0\] and placements\[1\]/,
    );
    expect(w.checks).toEqual([]);
  });

  it.each([[['--home', 'home']], [['purge']]])('%j is a usage error', async (args) => {
    expect((await run(world().command(), ['staging', ...args])).code).toBe(EXIT.usage);
  });

  it('the preview is an environment once PREVIEW_HOST names its host, and refused without it', async () => {
    const w = world();
    process.env.PREVIEW_HOST = 'pr-1-1-ci.example.org';
    const named = await run(w.command(), ['preview', 'export', '--unchecked']);
    delete process.env.PREVIEW_HOST;
    expect(named.io.output()).toBe(GIT);
    expect(w.site.sent.every((request) => request.env === 'preview')).toBe(true);
    const { code, io } = await run(w.command(), ['preview', 'export', '--unchecked']);
    expect(code).toBe(EXIT.error);
    expect(io.errors()).toContain('set PREVIEW_HOST');
  });
});
