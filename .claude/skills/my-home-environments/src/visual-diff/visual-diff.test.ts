import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { spawnToFile } from '../client/tool';
import { SCRIPTS } from '../commands/screenshot';
import { visualDiff, type VisualDiffDeps } from '../commands/visual-diff';
import { EXIT, execute } from '../exit';
import { Baseline } from './baseline';
import { fakeSite } from '../fixtures';
import { captureIo } from '../testing';
import {
  ALL_TIERS,
  Manifest,
  screenshotErrors,
  timeLines,
  viewArgs,
  VIEWS,
  viewsOf,
} from './views';

const SCREENSHOT = `#!/usr/bin/env bash
echo "$*" >>"$STUB_DIR/shots"
echo "\${SCREENSHOT_STORED:-}" >>"$STUB_DIR/stored"
out=''
while [[ $# -gt 0 ]]; do [[ $1 == --out ]] && out=$2; shift; done
printf 'png of %s' "$out" >"$out"
echo "browser \${STUB_BROWSER:-chromium 159.0.8154.6}"
[[ \${STUB_ERRORS:-} == yes ]] && { echo "errors "; echo "  console: boom"; echo "screenshot $out"; } || echo "errors none"
echo "time  settle 2.0 s"
[[ "$out" != *steep.png ]] || exit "\${STUB_STEEP_EXIT:-0}"
`;

function world(commits: string[] = ['abc', 'abc'], env: Record<string, string> = {}) {
  const scripts = mkdtempSync(path.join(tmpdir(), 'visual-diff-test-'));
  writeFileSync(path.join(scripts, 'screenshot.sh'), SCREENSHOT, { mode: 0o755 });
  copyFileSync(path.join(SCRIPTS, 'parts.mjs'), path.join(scripts, 'parts.mjs'));
  copyFileSync(path.join(SCRIPTS, 'shard-weights.json'), path.join(scripts, 'shard-weights.json'));
  let reads = 0;
  const site = fakeSite(() => ({
    status: 'ok',
    uptime: 1,
    commit: commits[Math.min(reads++, commits.length - 1)],
  }));
  const spawned: { command: string; args: readonly string[]; env: NodeJS.ProcessEnv }[] = [];
  const deps: VisualDiffDeps = {
    connect: site.connect,
    spawn: async (command, args, childEnv) => {
      spawned.push({ command, args, env: childEnv });
      return command === 'sh' ? 0 : 5;
    },
    spawnToFile,
    warn: () => {},
    resolve: () => import.meta.filename,
    env: {
      ...process.env,
      STUB_DIR: scripts,
      PATH: process.env.PATH,
      ...env,
    },
    scripts,
    now: () => new Date('2026-12-03T12:00:00.123Z'),
    clock: () => 0,
  };
  const shots = () => readFileSync(path.join(scripts, 'shots'), 'utf8').trim().split('\n');
  return { deps, scripts, shots, spawned, site };
}

async function run(deps: VisualDiffDeps, args: string[]) {
  const io = captureIo();
  const code = await execute(
    visualDiff(() => deps),
    args,
    io,
  );
  return { code, io };
}

describe('visual-diff.sh shoot', () => {
  it("shoots every view without the environment's stored content, so staging draws what the preview draws", async () => {
    const w = world();
    const out = path.join(w.scripts, 'out');
    expect((await run(w.deps, ['staging', 'shoot', '--out', out])).code).toBe(EXIT.ok);
    const stored = readFileSync(path.join(w.scripts, 'stored'), 'utf8').trim().split('\n');
    expect(stored).toHaveLength(VIEWS.length);
    expect(new Set(stored)).toEqual(new Set(['none']));
  });

  it('shoots every view with its arguments into DIR and writes the manifest of the commit', async () => {
    const w = world();
    const out = path.join(w.scripts, 'out');
    const { code, io } = await run(w.deps, ['staging', 'shoot', '--out', out]);
    expect(code).toBe(EXIT.ok);
    expect(w.shots()).toHaveLength(VIEWS.length);
    expect(w.shots()[0]).toBe(
      `staging --canvas --out ${out}/default.png --viewport 1280x800 --path /?hints=off&graphics=default&quality=fast`,
    );
    const manifest = Manifest.parse(
      JSON.parse(readFileSync(path.join(out, 'manifest.json'), 'utf8')),
    );
    expect([manifest.env, manifest.commit, manifest.shotAt, manifest.browser]).toEqual([
      'staging',
      'abc',
      '2026-12-03T12:00:00Z',
      'chromium 159.0.8154.6',
    ]);
    expect(manifest.views.map((view) => view.view)).toEqual([...VIEWS]);
    expect(manifest.views[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(io.output()).toContain(`shooting ${VIEWS.length} views of staging at commit abc into`);
    expect(io.output()).toContain('time  default/settle 2.0 s');
    expect(io.output()).toContain(`manifest ${out}/manifest.json`);
  });

  it('--only shoots the named views; an unknown one is a usage error', async () => {
    const w = world();
    const out = path.join(w.scripts, 'out');
    await run(w.deps, [
      'staging',
      'shoot',
      '--out',
      out,
      '--only',
      'steep',
      '--only',
      'eye-beautiful',
    ]);
    expect(w.shots().map((line) => line.split(' ')[3])).toEqual([
      `${out}/steep.png`,
      `${out}/eye-beautiful.png`,
    ]);
    expect((await run(w.deps, ['staging', 'shoot', '--out', out, '--only', 'gallery'])).code).toBe(
      EXIT.usage,
    );
  });

  it('--shard shoots the views parts.mjs gives that shard, and names them', async () => {
    const w = world();
    const out = path.join(w.scripts, 'out');
    const { io } = await run(w.deps, ['staging', 'shoot', '--out', out, '--shard', '1/4']);
    const line = io
      .output()
      .split('\n')
      .find((text) => text.startsWith('shard  visual-diff 1/4: '));
    expect(line).toMatch(new RegExp(`^shard {2}visual-diff 1/4: \\d+ of ${VIEWS.length} parts: `));
    expect(w.shots().length).toBeGreaterThan(0);
    expect((await run(w.deps, ['staging', 'shoot', '--out', out, '--shard', '5/4'])).code).toBe(
      EXIT.usage,
    );
  });

  it('a deploy during the shoot fails it; a failed screenshot fails it; errors a view logged are shown', async () => {
    const moved = world(['abc', 'def']);
    const out = path.join(moved.scripts, 'out');
    const { code, io } = await run(moved.deps, [
      'staging',
      'shoot',
      '--out',
      out,
      '--only',
      'default',
    ]);
    expect(code).toBe(EXIT.error);
    expect(io.errors()).toContain('staging changed from abc to def during the shoot; shoot again');
    const failed = world(['abc'], { STUB_STEEP_EXIT: '3' });
    expect(
      (await run(failed.deps, ['staging', 'shoot', '--out', out, '--only', 'steep'])).code,
    ).toBe(EXIT.error);
    const noisy = world(['abc'], { STUB_ERRORS: 'yes' });
    const logged = await run(noisy.deps, ['staging', 'shoot', '--out', out, '--only', 'default']);
    expect(logged.io.errors()).toContain('default logged errors:');
    expect(logged.io.errors()).toContain('  console: boom');
  });

  it('needs --out', async () => {
    expect((await run(world().deps, ['staging', 'shoot'])).code).toBe(EXIT.usage);
  });
});

describe('visual-diff.sh shoot without a browser line', () => {
  it('fails: the manifest must name the browser the hashes belong to', async () => {
    const w = world();
    const out = path.join(w.scripts, 'out');
    writeFileSync(
      path.join(w.scripts, 'screenshot.sh'),
      SCREENSHOT.replace(/^echo "browser.*$/m, ''),
      { mode: 0o755 },
    );
    const { code, io } = await run(w.deps, ['staging', 'shoot', '--out', out, '--only', 'steep']);
    expect(code).toBe(EXIT.error);
    expect(io.errors()).toContain("printed no 'browser' line");
  });
});

describe('visual-diff.sh baseline', () => {
  const sha = (c: string) => c.repeat(64);
  function shoot(dir: string, browser: string, views: Record<string, string>) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, 'manifest.json'),
      JSON.stringify({
        env: 'preview',
        commit: 'abc',
        shotAt: '2026-12-03T12:00:00Z',
        browser,
        views: Object.entries(views).map(([view, sha256]) => ({ view, args: [], sha256 })),
      }),
    );
  }
  const every = (c: string) => Object.fromEntries(VIEWS.map((view) => [view, sha(c)]));

  it('replaces the views shot and keeps the others, in the order of the views', async () => {
    const w = world();
    const file = path.join(w.scripts, 'baseline.json');
    writeFileSync(file, JSON.stringify({ browser: 'chromium 1', views: every('a') }));
    const one = path.join(w.scripts, 'one');
    shoot(one, 'chromium 1', { phone: sha('b'), 'orbit-180-beautiful': sha('c') });
    const { code, io } = await run(w.deps, ['baseline', '--out', file, one]);
    expect(code).toBe(EXIT.ok);
    const written = Baseline.parse(JSON.parse(readFileSync(file, 'utf8')));
    expect(Object.keys(written.views)).toEqual([...VIEWS]);
    expect(written.views.phone).toBe(sha('b'));
    expect(written.views.default).toBe(sha('a'));
    expect(io.output()).toContain('changed: phone');
  });

  it('another browser replaces the whole baseline and needs every view', async () => {
    const w = world();
    const file = path.join(w.scripts, 'baseline.json');
    writeFileSync(file, JSON.stringify({ browser: 'chromium 1', views: every('a') }));
    const part = path.join(w.scripts, 'part');
    shoot(part, 'chromium 2', { phone: sha('b') });
    const refused = await run(w.deps, ['baseline', '--out', file, part]);
    expect(refused.code).toBe(EXIT.error);
    expect(refused.io.errors()).toContain('a new browser (chromium 2) needs every view');
    const rest = path.join(w.scripts, 'rest');
    shoot(rest, 'chromium 2', { ...every('d'), phone: sha('b') });
    expect((await run(w.deps, ['baseline', '--out', file, part, rest])).code).toBe(EXIT.ok);
    expect(Baseline.parse(JSON.parse(readFileSync(file, 'utf8'))).browser).toBe('chromium 2');
  });
});

describe('visual-diff.sh compare', () => {
  function shot(dir: string, views: string[]) {
    mkdirSync(dir, { recursive: true });
    for (const view of views) writeFileSync(path.join(dir, `${view}.png`), view);
    writeFileSync(
      path.join(dir, 'manifest.json'),
      JSON.stringify({
        env: 'staging',
        commit: 'abc',
        shotAt: '2026-12-03T12:00:00Z',
        browser: 'chromium 1',
        views: views.map((view) => ({ view, args: [], sha256: 'x' })),
      }),
    );
  }

  it('hands the pairs to visual-diff.mjs and returns its code', async () => {
    const w = world();
    const [a, b] = [path.join(w.scripts, 'a'), path.join(w.scripts, 'b')];
    shot(a, ['default', 'steep']);
    shot(b, ['default', 'steep']);
    const { code, io } = await run(w.deps, ['compare', a, b]);
    expect(code).toBe(EXIT.differs);
    expect(io.output()).toBe(
      'A: staging abc (2026-12-03T12:00:00Z)\nB: staging abc (2026-12-03T12:00:00Z)\n',
    );
    const program = w.spawned.find((call) => call.command !== 'sh');
    expect(JSON.parse(program?.args.at(-1) ?? '[]')).toEqual([
      {
        view: 'default',
        a: `${a}/default.png`,
        b: `${b}/default.png`,
        diff: `${b}/diff-default.png`,
      },
      { view: 'steep', a: `${a}/steep.png`, b: `${b}/steep.png`, diff: `${b}/diff-steep.png` },
    ]);
  });

  it('--common compares the views both shot and names the others', async () => {
    const w = world();
    const [a, b] = [path.join(w.scripts, 'a'), path.join(w.scripts, 'b')];
    shot(a, ['default', 'steep']);
    shot(b, ['default', 'steep-beautiful']);
    const { io } = await run(w.deps, ['compare', '--common', a, b]);
    expect(io.output()).toContain('only in A: steep\nonly in B: steep-beautiful\n');
    const program = w.spawned.find((call) => call.command !== 'sh');
    expect(
      (JSON.parse(program?.args.at(-1) ?? '[]') as { view: string }[]).map(({ view }) => view),
    ).toEqual(['default']);
    shot(b, ['walk-beautiful']);
    const none = await run(w.deps, ['compare', '--common', a, b]);
    expect([none.code, none.io.output()]).toEqual([
      EXIT.ok,
      expect.stringContaining('no view in both'),
    ]);
  });

  it('--report reports differing views without failing, and still fails when the comparison fails', async () => {
    const w = world();
    const [a, b] = [path.join(w.scripts, 'a'), path.join(w.scripts, 'b')];
    shot(a, ['default']);
    shot(b, ['default']);
    const reported = await run(w.deps, ['compare', '--common', '--report', a, b]);
    expect([reported.code, reported.io.output()]).toEqual([
      EXIT.ok,
      expect.stringContaining('reported only: the views that differ do not fail'),
    ]);
    const broken = { ...w.deps, spawn: async (command: string) => (command === 'sh' ? 0 : 1) };
    expect((await run(broken, ['compare', '--report', a, b])).code).toBe(EXIT.error);
    expect((await run(w.deps, ['compare', a, b])).code).toBe(EXIT.differs);
    rmSync(path.join(b, 'default.png'));
    expect((await run(w.deps, ['compare', '--report', a, b])).code).toBe(EXIT.error);
  });

  it('--report says why shoots are not comparable, and that is no failure: an old manifest, none, another browser', async () => {
    const w = world();
    const [a, b] = [path.join(w.scripts, 'a'), path.join(w.scripts, 'b')];
    shot(a, ['default']);
    shot(b, ['default']);
    const manifest = path.join(a, 'manifest.json');
    const current = JSON.parse(readFileSync(manifest, 'utf8')) as Record<string, unknown>;
    const old = Object.fromEntries(Object.entries(current).filter(([key]) => key !== 'browser'));
    const cases: [unknown, RegExp][] = [
      [old, /^not comparable: .*a\/manifest\.json answered an unexpected shape: .*browser/],
      [
        { schema: 2, shots: [] },
        /^not comparable: .*a\/manifest\.json answered an unexpected shape/,
      ],
      [
        { ...current, browser: 'chromium 2' },
        /\nnot comparable: A was shot in chromium 2, B in chromium 1/,
      ],
    ];
    for (const [given, said] of cases) {
      writeFileSync(manifest, JSON.stringify(given));
      const reported = await run(w.deps, ['compare', '--common', '--report', a, b]);
      expect([reported.code, reported.io.errors()]).toEqual([EXIT.ok, '']);
      expect(reported.io.output()).toMatch(said);
      expect(reported.io.output()).toMatch(/: nothing is compared, and nothing fails\n$/);
    }
    writeFileSync(manifest, JSON.stringify(old));
    expect((await run(w.deps, ['compare', '--common', a, b])).code).toBe(EXIT.error);
    rmSync(manifest);
    const none = await run(w.deps, ['compare', '--report', a, b]);
    expect([none.code, none.io.output()]).toEqual([
      EXIT.ok,
      expect.stringMatching(/^not comparable: .*a has no manifest\.json/),
    ]);
    expect(w.spawned.filter((call) => call.command !== 'sh')).toEqual([]);
    writeFileSync(manifest, JSON.stringify({ ...current, browser: 'chromium 2' }));
    expect((await run(w.deps, ['compare', a, b])).code).toBe(EXIT.differs);
  });

  it('needs both manifests and every picture', async () => {
    const w = world();
    const [a, b] = [path.join(w.scripts, 'a'), path.join(w.scripts, 'b')];
    shot(a, ['default']);
    expect((await run(w.deps, ['compare', a, b])).code).toBe(EXIT.error);
    shot(b, []);
    writeFileSync(path.join(b, 'manifest.json'), readFileSync(path.join(a, 'manifest.json')));
    const missing = await run(w.deps, ['compare', a, b]);
    expect([missing.code, missing.io.errors()]).toEqual([
      EXIT.error,
      expect.stringContaining('default.png is missing'),
    ]);
    expect((await run(w.deps, ['compare', a])).code).toBe(EXIT.usage);
  });
});

describe('the views', () => {
  it('are the views shard-weights.json weighs', () => {
    const table = JSON.parse(
      readFileSync(path.join(SCRIPTS, 'shard-weights.json'), 'utf8'),
    ) as Record<string, object>;
    expect(Object.keys(table['visual-diff'] ?? {}).sort()).toEqual([...VIEWS].sort());
  });

  it('add, for all tiers, each view pinned to the fast tier in the beautiful tier too', () => {
    expect(viewsOf(undefined)).toEqual(VIEWS);
    expect(viewsOf('all-tiers')).toEqual(ALL_TIERS);
    expect(ALL_TIERS.filter((view) => !(VIEWS as readonly string[]).includes(view))).toEqual([
      'souterrain-beautiful',
      'ground-floor-beautiful',
      'first-floor-beautiful',
      'orbit-180-beautiful',
      'steep-beautiful',
      'phone-beautiful',
      'walk-beautiful',
    ]);
    expect(viewArgs('orbit-180-beautiful')).toEqual([
      '--viewport',
      '1280x800',
      '--path',
      '/?hints=off&graphics=default&quality=beautiful&stepdown=off',
      '--drag',
      '600,0',
    ]);
    expect(viewArgs('walk-beautiful')[3]).toBe(
      '/?walk=first&hints=off&graphics=default&quality=beautiful&stepdown=off',
    );
    expect(viewArgs('phone-beautiful')[4]).toBe(
      '/?hints=off&graphics=default&quality=beautiful&stepdown=off',
    );
  });

  it('give each view the arguments it had', () => {
    expect(viewArgs('souterrain')).toEqual([
      '--viewport',
      '1280x800',
      '--path',
      '/?hints=off&graphics=default&quality=fast',
      '--click-if-present',
      '.hud-level-trigger',
      '--click',
      'role=radio[name="Souterrain"s]',
    ]);
    expect(viewArgs('eye-beautiful')).toEqual([
      '--viewport',
      '1280x800',
      '--path',
      '/?view=eye&room=souterrain-kitchen&hints=off&graphics=default&quality=beautiful&stepdown=off',
    ]);
    expect(viewArgs('interior-beautiful')[3]).toBe(
      '/?view=eye&room=souterrain-kitchen&hints=off&graphics=default&preset=interior&quality=beautiful&stepdown=off',
    );
    expect(viewArgs('section-fast')[3]).toBe(
      '/?view=section&hints=off&graphics=default&quality=fast&stepdown=off',
    );
    expect(viewArgs('phone')).toEqual([
      '--viewport',
      '390x844',
      '--touch',
      '--path',
      '/?hints=off&graphics=default&quality=fast',
    ]);
  });

  it('read the errors and the times of a screenshot', () => {
    expect(screenshotErrors('host x\nerrors none\n')).toBeNull();
    expect(screenshotErrors('errors \n  console: a\nscreenshot /x.png\nmore')).toBe(
      'errors \n  console: a\nscreenshot /x.png',
    );
    expect(timeLines('time  settle 1.0 s\nother\ncost  load at T: 2.0 s', 'default')).toEqual([
      'time  default/settle 1.0 s',
      'cost  default/load at T: 2.0 s',
    ]);
    expect(existsSync(SCRIPTS)).toBe(true);
  });
});
