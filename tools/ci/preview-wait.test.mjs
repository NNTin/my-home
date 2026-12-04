// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { authoritativeDns, dnsAnswers, main, stated } from './preview-wait.mjs';

/**
 * @param {readonly (string | null)[]} answers
 * @param {number} n
 */
const nth = (answers, n) => answers[Math.min(n, answers.length - 1)] ?? null;

/**
 * @param {string[]} args
 * @param {{ dns?: (string | null)[], live?: (string | null)[], pages?: (string | null)[], env?: Record<string, string> }} answers
 */
async function wait(args, { dns = [null], live = [null], pages = [null], env = {} }) {
  /** @type {string[]} */
  const asked = [];
  /** @type {string[]} */
  const out = [];
  /** @type {string[]} */
  const err = [];
  const counts = { dns: 0, live: 0, page: 0 };
  let clock = 0;
  const code = await main(
    args,
    { PREVIEW_WAIT_STEADY: '1', ...env },
    {
      dns: async (host) => {
        asked.push(`dns ${host}`);
        return nth(dns, counts.dns++);
      },
      live: async (host) => {
        asked.push(`live ${host}`);
        return nth(live, counts.live++);
      },
      page: (host, file) => {
        asked.push(`page ${host} ${file}`);
        const answer = nth(pages, Math.floor(counts.page++ / 2));
        if (answer === null) return null;
        const [commit, release] = answer.split(' ');
        return `${file === '/commit.txt' ? commit : release}\n`;
      },
      now: () => clock,
      sleep: async (seconds) => {
        clock += seconds;
      },
      out: (line) => out.push(line),
      err: (line) => err.push(line),
    },
  );
  return { code, out: out.join('\n'), err: err.join('\n'), asked: asked.join('\n') };
}

const host = 'home-pr-7-2.example.org';
const resolved = '{"Status":0,"Answer":[{"data":"192.0.2.1"}]}';
/** @param {string} commit @param {string} release */
const stating = (commit, release) => JSON.stringify({ commit, release });

describe('preview-wait', () => {
  it('waits for the record', async () => {
    const waited = await wait([host], { dns: [null, '{"Status":3}', resolved] });
    assert.equal(waited.code, 0);
    assert.match(waited.out, /time {2}preview\/dns 2 s/);
    assert.doesNotMatch(waited.asked, /^live/m);
    assert.match(waited.out, /https:\/\/home-pr-7-2\.example\.org answers$/);
  });

  it('then waits until the api and the page state the commit and the release through the tunnel', async () => {
    const waited = await wait([host, 'abc', 'r1'], {
      dns: [resolved],
      live: [null, stating('old', 'r0'), stating('abc', 'r0'), stating('abc', 'r1')],
      pages: [null, 'abc r0', 'abc r1'],
      env: { GH_TOKEN: 'token' },
    });
    assert.equal(waited.code, 0);
    assert.match(waited.out, /https:\/\/home-pr-7-2\.example\.org answers as abc, release r1/);
    for (const step of ['dns', 'api', 'page', 'public'])
      assert.match(waited.out, new RegExp(`time {2}preview/${step} \\d+ s`));
    assert.equal(waited.asked.split('\n').filter((line) => line.startsWith('live ')).length, 4);
    assert.match(waited.asked, /page home-pr-7-2\.example\.org \/commit\.txt/);
    assert.match(waited.asked, /page home-pr-7-2\.example\.org \/release\.txt/);
  });

  it('asks the page only with a token for the site', async () => {
    const waited = await wait([host, 'abc', 'r1'], {
      dns: [resolved],
      live: [stating('abc', 'r1')],
    });
    assert.equal(waited.code, 0);
    assert.doesNotMatch(waited.asked, /^page /m);
  });

  it('gives up at its deadline and says what it last saw', async () => {
    const never = await wait([host], { dns: ['{"Status":3}'], env: { PREVIEW_WAIT_SECONDS: '0' } });
    assert.equal(never.code, 1);
    assert.match(
      never.out,
      /has no DNS record after 0 s\. Last seen: 0 DNS answers\. See the preview job/,
    );
    const wrong = await wait([host, 'abc', 'r1'], {
      dns: [resolved],
      live: [stating('old', 'r0')],
      env: { PREVIEW_WAIT_SECONDS: '0' },
    });
    assert.equal(wrong.code, 1);
    assert.match(
      wrong.out,
      /its api does not state abc as r1 after 0 s\. Last seen: the api stated \{"commit":"old","release":"r0"\}/,
    );
    const page = await wait([host, 'abc', 'r1'], {
      dns: [resolved],
      live: [stating('abc', 'r1')],
      pages: [null],
      env: { GH_TOKEN: 'token', PREVIEW_WAIT_SECONDS: '0' },
    });
    assert.equal(page.code, 1);
    assert.match(
      page.out,
      /its page does not state abc as r1 after 0 s\. Last seen: the page stated nothing as nothing/,
    );
  });

  it('starts no check on one good answer: the api answers several times in a row', async () => {
    const good = stating('abc', 'r1');
    const waited = await wait([host, 'abc', 'r1'], {
      dns: [resolved],
      live: [good, good, null, good, stating('abc', 'r0'), good, good, good],
      env: { PREVIEW_WAIT_STEADY: '3' },
    });
    assert.equal(waited.code, 0);
    assert.equal(waited.asked.split('\n').filter((line) => line.startsWith('live ')).length, 8);
  });

  it('fails when the api never answers steadily within the deadline', async () => {
    const good = stating('abc', 'r1');
    const waited = await wait([host, 'abc', 'r1'], {
      dns: [resolved],
      live: [good, null],
      env: { PREVIEW_WAIT_STEADY: '2', PREVIEW_WAIT_SECONDS: '0' },
    });
    assert.equal(waited.code, 1);
    assert.match(waited.out, /2 times in a row/);
  });

  it('needs the host, and the commit with its release', async () => {
    assert.equal((await wait([], {})).code, 2);
    const half = await wait([host, 'abc'], {});
    assert.equal(half.code, 2);
    assert.match(half.err, /^preview-wait\.sh <host>/);
  });

  it('reads the answers it is given, and nothing from one it cannot read', () => {
    assert.equal(dnsAnswers(resolved), 1);
    assert.equal(dnsAnswers('{"Status":3}'), 0);
    assert.equal(dnsAnswers('<html>'), 0);
    assert.deepEqual(stated('{"commit":"a"}'), { commit: 'a', release: null });
    assert.equal(stated('[]'), null);
    assert.equal(stated(null), null);
  });

  it('is started by its launcher, which keeps the path the workflow names', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const help = spawnSync('bash', [path.join(here, 'preview-wait.sh'), '--help'], {
      encoding: 'utf8',
    });
    assert.equal(help.status, 0);
    assert.match(help.stdout, /^preview-wait\.sh <host>/);
    assert.equal(
      spawnSync('bash', [path.join(here, 'preview-wait.sh')], { encoding: 'utf8' }).status,
      2,
    );
  });
});

describe('the record, asked of the zone', () => {
  /** @param {{ type: number, data: string }[]} answer */
  const json = (answer) => JSON.stringify({ Status: 0, Answer: answer });
  /** @type {Record<string, string>} */
  const resolver = {
    'pr-1.example.test NS': JSON.stringify({ Status: 0, Authority: [{ type: 6, data: 'soa' }] }),
    'example.test NS': json([
      { type: 2, data: 'ada.ns.example.' },
      { type: 2, data: 'bob.ns.example.' },
    ]),
    'ada.ns.example A': json([{ type: 1, data: '192.0.2.1' }]),
    'bob.ns.example A': json([{ type: 1, data: '192.0.2.2' }]),
  };
  /** @param {(servers: string[], host: string) => Promise<string[] | null>} ask */
  const lookup = (ask) => {
    /** @type {string[]} */
    const asked = [];
    return {
      asked,
      deps: {
        /** @param {string} name @param {'NS' | 'A'} type */
        doh: async (name, type) => {
          asked.push(`${name} ${type}`);
          return resolver[`${name} ${type}`] ?? null;
        },
        /** @param {string[]} servers @param {string} host */
        ask: async (servers, host) => {
          asked.push(`ask ${servers.join(',')} ${host}`);
          return ask(servers, host);
        },
      },
    };
  };

  it('asks the nameservers of the zone the host is in, never a resolver, for the host', async () => {
    const { asked, deps } = lookup(async () => ['198.51.100.7']);
    const answer = await authoritativeDns('home.pr-1.example.test', deps);
    assert.equal(dnsAnswers(answer), 1);
    assert.deepEqual(asked, [
      'pr-1.example.test NS',
      'example.test NS',
      'ada.ns.example A',
      'bob.ns.example A',
      'ask 192.0.2.1,192.0.2.2 home.pr-1.example.test',
    ]);
  });

  it('has no answer while the record is missing, and nothing when no nameserver can be asked', async () => {
    assert.equal(
      dnsAnswers(await authoritativeDns('home.pr-1.example.test', lookup(async () => []).deps)),
      0,
    );
    assert.equal(
      await authoritativeDns('home.pr-1.example.test', lookup(async () => null).deps),
      null,
    );
    assert.equal(
      await authoritativeDns('home.other.test', lookup(async () => ['198.51.100.7']).deps),
      null,
    );
  });
});
