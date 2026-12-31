import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findings as imageFindings, imageRefs } from './check-image-sources.mjs';
import { findings as timeoutFindings, jobs } from './check-timeouts.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILE = '.github/workflows/benchmark.yml';
const workflow = readFileSync(path.join(root, FILE), 'utf8');

const jobBlocks = () => {
  const body = workflow.slice(workflow.indexOf('\njobs:\n') + '\njobs:\n'.length);
  const blocks = {};
  let name;
  for (const line of body.split('\n')) {
    const head = /^ {2}([\w-]+):\s*$/.exec(line);
    if (head) name = head[1];
    if (name) blocks[name] = `${blocks[name] ?? ''}${line}\n`;
  }
  return blocks;
};
const job = jobBlocks();
const topLevel = (key) => {
  const at = workflow.search(new RegExp(`^${key}:`, 'm'));
  const rest = workflow.slice(at).split('\n');
  const end = rest.findIndex((line, index) => index > 0 && /^\S/.test(line));
  return rest.slice(0, end).join('\n').trimEnd();
};

describe('the benchmark workflow', () => {
  it('is dispatched by hand only, with the inputs of the benchmark and their defaults', () => {
    assert.match(topLevel('on'), /^on:\n {2}workflow_dispatch:\n {4}inputs:\n/);
    assert.doesNotMatch(
      topLevel('on'),
      /\n {2}(push|pull_request|schedule|workflow_run|workflow_call):/,
    );
    const inputs = [...topLevel('on').matchAll(/^ {6}([\w-]+):\n((?: {8}.*\n?)*)/gm)].map(
      ([, name, body]) => [name, /type: (\w+)/.exec(body)?.[1], /default: (.*)/.exec(body)?.[1]],
    );
    assert.deepEqual(inputs, [
      ['runs', 'number', '3'],
      ['run-seconds', 'number', '12'],
      ['soak-seconds', 'number', '0'],
      ['what-ifs', 'boolean', 'false'],
      ['baseline-run', 'string', "''"],
      ['compare-to', 'string', "''"],
      ['head', 'string', "''"],
    ]);
    assert.match(
      job.plan,
      /COMPARE_TO: \$\{\{ inputs\.compare-to \}\}\n\s+HEAD: \$\{\{ inputs\.head \}\}/,
    );
    assert.match(job.plan, /sides: \$\{\{ steps\.plan\.outputs\.sides \}\}/);
  });

  it('runs one at a time in the group benchmark, never cancelling the one that runs, apart from the preview', () => {
    assert.equal(
      topLevel('concurrency'),
      'concurrency:\n  group: benchmark\n  cancel-in-progress: false',
    );
    assert.doesNotMatch(workflow, /my-home-preview/);
  });

  it('may write packages in publish alone, and reads the rest', () => {
    assert.equal(topLevel('permissions'), 'permissions:\n  contents: read');
    assert.deepEqual(Object.keys(job), ['plan', 'publish', 'benchmark', 'summary']);
    const writers = Object.entries(job)
      .filter(([, text]) => /^\s+\w[\w-]*: write$/m.test(text))
      .map(
        ([name, text]) =>
          `${name}: ${[...text.matchAll(/^\s+([\w-]+): write$/gm)].map((m) => m[1])}`,
      );
    assert.deepEqual(writers, ['publish: packages']);
  });

  it('pushes the four images through push-image, tagged pr-bench-<sha7> only', () => {
    const pushes = job.publish.split('uses: ./.github/actions/push-image').length - 1;
    assert.equal(pushes, 4);
    assert.match(job.publish, /echo "tag=pr-bench-\$\{revision:0:7\}"/);
    const tags = [...job.publish.matchAll(/^\s+tags: (.*)$/gm)].map(([, tag]) => tag);
    assert.deepEqual(
      tags,
      ['api', 'web', 'render', 'masks'].map(
        (app) => `ghcr.io/nntin/my-home-${app}:\${{ steps.ref.outputs.tag }}`,
      ),
    );
    for (const name of ['api', 'web', 'render', 'masks'])
      assert.match(
        job.publish,
        new RegExp(`${name.toUpperCase()}: \\$\\{\\{ steps\\.${name}\\.outputs\\.digest \\}\\}`),
      );
  });

  it('publishes each side, the head and the commit it is compared with, from its own checkout', () => {
    assert.match(
      job.publish,
      /matrix:\n\s+include: \$\{\{ fromJSON\(needs\.plan\.outputs\.sides\) \}\}/,
    );
    assert.match(
      job.publish,
      /uses: actions\/checkout@[0-9a-f]{40} # \S+\n\s+with:\n\s+ref: \$\{\{ matrix\.ref \}\}/,
    );
    assert.match(
      job.publish,
      /jq -n '\{revision: env\.REVISION, api: env\.API, web: env\.WEB, render: env\.RENDER, masks: env\.MASKS\}' > side\/side\.json/,
    );
    assert.match(job.publish, /name: publish-\$\{\{ matrix\.side \}\}\n\s+path: side\n/);
    assert.doesNotMatch(job.publish, /^ {4}outputs:/m);
  });

  it('tags images that the weekly clean-up of packages removes', () => {
    const script = readFileSync(path.join(root, 'tools/cleanup-packages.py'), 'utf8');
    const predicate = /^def is_pr_image\(tags\):\n(?: {4}.*\n)+/m.exec(script)?.[0];
    assert.ok(predicate, 'cleanup-packages.py has is_pr_image');
    const ran = spawnSync(
      'python3',
      [
        '-I',
        '-c',
        `${predicate}\nprint(is_pr_image(['pr-bench-0123abc']), is_pr_image(['sha-0123abc', 'develop']))`,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(ran.status, 0, ran.stderr);
    assert.equal(ran.stdout.trim(), 'True False');
    assert.match(
      script,
      /\('my-home-api', is_pr_image\), \('my-home-web', is_pr_image\), \('my-home-render', is_pr_image\), \('my-home-masks', is_pr_image\)/,
    );
  });

  it('measures each job of the plan in parallel on its own cluster, signed in at the local stand-in', () => {
    const bench = job.benchmark;
    assert.match(bench, /needs: \[plan, publish\]/);
    assert.match(bench, /fail-fast: false/);
    assert.match(bench, /matrix: \$\{\{ fromJSON\(needs\.plan\.outputs\.matrix\) \}\}/);
    assert.doesNotMatch(bench, /max-parallel/);
    assert.match(job.plan, /run: node tools\/ci\/benchmark-plan\.mjs matrix/);
    assert.match(bench, /run: tools\/ci\/preview-up\.sh/);
    assert.match(
      bench,
      /EDGE_UPSTREAM: http:\/\/127\.0\.0\.1:30080\n\s+EDGE_PORT: '8081'\n[\s\S]*?run: tools\/ci\/benchmark-edge\.sh/,
    );
    const edge = readFileSync(path.join(root, 'tools/ci/benchmark-edge.mjs'), 'utf8');
    assert.match(edge, /new URL\('edge-stand-in\.mjs', import\.meta\.url\)/);
    assert.match(edge, /commit === revision/);
    assert.equal(
      readFileSync(path.join(root, 'tools/ci/benchmark-edge.sh'), 'utf8'),
      '#!/usr/bin/env bash\nexec node "$(dirname "${BASH_SOURCE[0]}")/benchmark-edge.mjs" "$@"\n',
    );
    assert.match(bench, /PREVIEW_BASE: http:\/\/localhost:8081/);
    assert.match(bench, /pattern: publish-\*\n\s+path: sides/);
    assert.match(
      bench,
      /echo "\$\{side\^\^\}_\$\{key\^\^\}=\$\(jq -er "\.\$key" "\$file"\)" >> "\$GITHUB_ENV"/,
    );
    assert.match(
      bench,
      /REVISION: \$\{\{ env\.HEAD_REVISION \}\}\n\s+API_DIGEST: \$\{\{ env\.HEAD_API \}\}/,
    );
    assert.match(
      bench,
      /ref: \$\{\{ env\.HEAD_REVISION \}\}\n\s+path: sides\/head\/src\n\s+sparse-checkout: charts/,
    );
    assert.match(bench, /PREVIEW_CHART: sides\/head\/src\/charts\/my-home/);
    assert.match(bench, /GH_TOKEN: \$\{\{ secrets\.NNTIN_BOT_TOKEN \}\}/);
    assert.match(
      bench,
      /"\$SCRIPTS\/benchmark\.sh" preview --job "\$JOB" --device "\$DEVICE" --scenes "\$SCENES"\n\s+--runs "\$RUNS" --run-seconds "\$RUN_SECONDS" --soak-seconds "\$SOAK_SECONDS" --out "\$OUT"/,
    );
    assert.match(bench, /\n\s+\$\{BASE_SITE:\+--base-site "\$BASE_SITE"\}\n/);
    assert.match(
      bench,
      /BASE_SITE: \$\{\{ matrix\.compare && 'http:\/\/localhost:8082' \|\| '' \}\}/,
    );
    for (const name of [
      'RUNS: ${{ matrix.runs }}',
      'JOB: ${{ matrix.job }}',
      'DEVICE: ${{ matrix.device }}',
      'SCENES: ${{ matrix.scenes }}',
    ])
      assert.ok(bench.includes(name), name);
  });

  it('brings the compared commit up beside the head on a job that compares, on its own port', () => {
    const bench = job.benchmark;
    const steps = bench.split('\n      - ').filter((step) => /if: matrix\.compare\n/.test(step));
    assert.deepEqual(
      steps.map((step) => /^name: (.*)$/m.exec(step)?.[1]),
      [
        "The base's chart",
        "Bring the base's cluster up with its images, beside the head's",
        'Put a second stand-in in front of the base, at http://localhost:8082',
      ],
    );
    const [chart, cluster, edge] = steps;
    assert.match(chart ?? '', /ref: \$\{\{ env\.BASE_REVISION \}\}\n\s+path: sides\/base\/src/);
    assert.match(cluster ?? '', /REVISION: \$\{\{ env\.BASE_REVISION \}\}/);
    assert.match(
      cluster ?? '',
      /PREVIEW_CLUSTER: preview-base\n\s+PREVIEW_KIND_CONFIG: tools\/ci\/preview\/kind-base\.yaml\n\s+PREVIEW_CHART: sides\/base\/src\/charts\/my-home/,
    );
    assert.match(edge ?? '', /EDGE_UPSTREAM: http:\/\/127\.0\.0\.1:30081\n\s+EDGE_PORT: '8082'/);
    assert.match(
      bench,
      /kind delete cluster --name preview \|\| true\n\s+kind delete cluster --name preview-base \|\| true/,
    );
  });

  it('takes the cluster down and keeps the job\u2019s directory also when the job failed', () => {
    const bench = job.benchmark;
    assert.match(
      bench,
      /- name: Take the cluster down\n\s+if: always\(\)\n[\s\S]*kind delete cluster --name preview/,
    );
    assert.match(
      bench,
      /if: always\(\)\n\s+uses: actions\/upload-artifact@[0-9a-f]{40} # \S+\n\s+with:\n\s+name: benchmark-\$\{\{ matrix\.job \}\}\n\s+path: \$\{\{ env\.OUT \}\}/,
    );
    assert.match(bench, /OUT: bench\/\$\{\{ matrix\.job \}\}/);
  });

  it('sums up every job, also after a failed one, against its baseline, and keeps it all for 90 days', () => {
    const summary = job.summary;
    assert.match(
      summary,
      /needs: \[plan, publish, benchmark\]\n\s+if: always\(\) && needs\.plan\.result == 'success'/,
    );
    assert.match(summary, /actions: read/);
    assert.match(summary, /pattern: benchmark-\*\n\s+path: benchmark\/jobs/);
    assert.match(summary, /pattern: publish-head\n\s+path: sides/);
    assert.match(
      summary,
      /COMMIT=\$\(jq -r \.revision sides\/publish-head\/side\.json 2>\/dev\/null \|\| echo "\$GITHUB_SHA"\)/,
    );
    assert.match(summary, /run: node tools\/ci\/benchmark-plan\.mjs baseline/);
    assert.match(summary, /BASELINE_RUN: \$\{\{ inputs\.baseline-run \}\}/);
    assert.match(summary, /benchmark-summary\.mjs --jobs benchmark\/jobs --out benchmark/);
    assert.match(
      summary,
      /\$\{BASELINE_FILE:\+--baseline "\$BASELINE_FILE" --baseline-run "\$BASELINE_ID"\}/,
    );
    assert.match(summary, /cat benchmark\/summary\.md >> "\$GITHUB_STEP_SUMMARY"/);
    assert.match(
      summary,
      /if: always\(\)\n\s+uses: actions\/upload-artifact@[0-9a-f]{40} # \S+\n\s+with:\n\s+name: benchmark\n\s+path: benchmark\n\s+retention-days: 90/,
    );
  });

  it('fails on no number: nothing but the page, its errors and the cluster can fail a job', () => {
    assert.doesNotMatch(workflow, /BUDGETS|budget|threshold|--fail-on|exit 1.*ms/i);
    assert.doesNotMatch(job.summary, /exit 1/);
    assert.doesNotMatch(workflow, /continue-on-error/);
  });

  it('opens no tunnel and holds no Cloudflare secret', () => {
    assert.doesNotMatch(
      workflow,
      /cloudflare|cloudflared|preview-tunnel|preview-hold|preview-wait/i,
    );
  });

  it('pins every action by its commit, has a timeout on each job, and pulls images by digest', () => {
    const uses = [...workflow.matchAll(/uses: (\S+)/g)].map(([, action]) => action);
    for (const action of uses.filter((action) => !action.startsWith('./')))
      assert.match(action, /@[0-9a-f]{40}$/, action);
    assert.deepEqual(timeoutFindings(FILE, workflow), []);
    assert.deepEqual(
      Object.fromEntries(jobs(workflow).map(({ name, timeout }) => [name, timeout])),
      { plan: '5', publish: '30', benchmark: '${{ matrix.timeout }}', summary: '10' },
    );
    assert.deepEqual(imageFindings(imageRefs(FILE, workflow)), []);
  });
});
