// @ts-check
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export const USAGE = 'usage: distribution-smoke.sh <image> <environment>';
export const SET_DIR = 'apps/android/distribution/release-set/downloads/android';
const PORT = 18080;

export const NOT_SERVED = ['/', '/index.html', '/.well-known/', '/.well-known/other.json'];
export const NOT_SERVED_DOWNLOADS = [
  '/downloads/android/',
  '/downloads/android/releases.json',
  '/downloads/android/index.html',
  '/downloads/android/my-home-staging-9.9.9.apk',
  '/downloads/android/other.apk',
  '/downloads/',
  '/latest.conf',
];

class Failure extends Error {}

/**
 * @param {string} message
 * @returns {never}
 */
const fail = (message) => {
  throw new Failure(message);
};

/**
 * @typedef {{ status: number, headers: Headers, body: Buffer }} Answer
 * @typedef {(path: string, headers?: Record<string, string>) => Promise<Answer>} Get
 * @typedef {{ apk: { path: string, size: number }, apkSha256: string, environment: string }} Release
 */

/** @param {string} base @returns {Get} */
export const getter =
  (base) =>
  async (path, headers = {}) => {
    const response = await fetch(`${base}${path}`, { headers, redirect: 'manual' });
    return {
      status: response.status,
      headers: response.headers,
      body: Buffer.from(await response.arrayBuffer()),
    };
  };

/**
 * @param {Answer} answer
 * @param {string} name
 */
const header = (answer, name) => (answer.headers.get(name) ?? '').toLowerCase();

/**
 * @param {Buffer} body
 * @param {string} what
 * @returns {unknown}
 */
const json = (body, what) => {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return fail(`${what} is not JSON`);
  }
};

/**
 * @param {unknown} value
 * @returns {Release}
 */
const release = (value) => {
  const candidate = /** @type {Partial<Release> | null} */ (value);
  if (
    typeof candidate?.apk?.path !== 'string' ||
    typeof candidate.apk.size !== 'number' ||
    typeof candidate.apkSha256 !== 'string' ||
    typeof candidate.environment !== 'string'
  )
    fail('release.json does not name its APK, size, digest and environment');
  return /** @type {Release} */ (candidate);
};

/**
 * @param {Get} get
 * @param {string[]} paths
 */
const notServed = async (get, paths) => {
  for (const path of paths) {
    const { status } = await get(path);
    if (status !== 404) fail(`${path} answers ${status}, not 404`);
  }
};

/**
 * @param {Get} get
 * @param {{ environment: string, statements: Buffer, released: Buffer, kept: unknown }} expected
 */
export async function smoke(get, expected) {
  const statements = await get('/.well-known/assetlinks.json');
  if (statements.status !== 200) fail(`the statements answer ${statements.status}`);
  if (!header(statements, 'content-type').startsWith('application/json'))
    fail('the statements are not served as JSON');
  if (!statements.body.equals(expected.statements))
    fail(`the image does not serve ${expected.environment}'s statements`);
  await notServed(get, NOT_SERVED);

  const base = '/downloads/android';
  const listed = await get(`${base}/release.json`);
  if (listed.status !== 200) fail(`release.json answers ${listed.status}`);
  if (!header(listed, 'content-type').startsWith('application/json'))
    fail('release.json is not served as JSON');
  if (header(listed, 'cache-control') !== 'no-store') fail('release.json may be kept by a cache');
  if (!listed.body.equals(expected.released)) fail('the image does not serve its release.json');
  const { apk, apkSha256, environment } = release(json(listed.body, 'release.json'));
  if (environment !== expected.environment) fail(`the release is not ${expected.environment}'s`);

  const latest = await get(`${base}/latest.apk`);
  if (latest.status !== 302) fail('latest.apk does not redirect');
  if (header(latest, 'cache-control') !== 'no-store')
    fail('the redirect of latest.apk may be kept by a cache, and would then name an older file');
  if (latest.headers.get('location') !== `${base}/${apk.path}`)
    fail(`latest.apk does not redirect to ${apk.path} on the same origin`);

  const served = await get(`${base}/${apk.path}`);
  if (served.status !== 200) fail(`${apk.path} answers ${served.status}`);
  if (!header(served, 'content-type').startsWith('application/vnd.android.package-archive'))
    fail('the APK has another content type');
  if (!header(served, 'content-disposition').startsWith('attachment'))
    fail('the APK is not an attachment');
  if (!header(served, 'cache-control').includes('immutable'))
    fail('a versioned APK is not immutable');
  if (createHash('sha256').update(served.body).digest('hex') !== apkSha256)
    fail('the APK is not the file its release names');
  if (served.body.length !== apk.size) fail('the APK has another size than its release names');

  const part = await get(`${base}/${apk.path}`, { range: 'bytes=0-99' });
  if (part.status !== 206 || part.body.length !== 100) fail('the APK cannot be fetched in ranges');

  if (!Array.isArray(expected.kept)) fail('releases.json is not a list');
  for (const kept of expected.kept) {
    const { status } = await get(`${base}/${release(kept).apk.path}`);
    if (status !== 200) fail(`the kept release ${release(kept).apk.path} answers ${status}`);
  }
  await notServed(get, NOT_SERVED_DOWNLOADS);
}

/**
 * @param {Get} get
 * @param {number} tries
 */
const healthy = async (get, tries) => {
  for (let attempt = 0; attempt < tries; attempt++) {
    const answer = await get('/healthz').catch(() => null);
    if (answer?.status === 200) return;
    await sleep(1000);
  }
};

/**
 * @param {readonly string[]} args
 * @param {string} root
 */
export async function main(args, root) {
  if (args.length !== 2) {
    console.error(USAGE);
    return 2;
  }
  const [image = '', environment = ''] = args;
  const container = execFileSync(
    'docker',
    ['run', '-d', '--read-only', '--tmpfs', '/tmp', '-p', `127.0.0.1:${PORT}:8080`, image],
    { encoding: 'utf8' },
  ).trim();
  try {
    const get = getter(`http://127.0.0.1:${PORT}`);
    await healthy(get, 30);
    await smoke(get, {
      environment,
      statements: execFileSync('node', ['tools/android/cli.mjs', 'statements', environment], {
        cwd: root,
      }),
      released: readFileSync(path.join(root, SET_DIR, 'release.json')),
      kept: json(readFileSync(path.join(root, SET_DIR, 'releases.json')), 'releases.json'),
    });
  } catch (error) {
    if (!(error instanceof Failure)) throw error;
    console.error(`FAIL ${error.message}`);
    return 1;
  } finally {
    spawnSync('docker', ['rm', '-f', container], { stdio: 'ignore' });
  }
  console.log(`PASS distribution image for ${environment}`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = await main(
    process.argv.slice(2),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'),
  );
