import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const RULES = {
  'my-home access token, refresh token or key': /\bmh[ark]_[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g,
  'GitHub token': /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{82})\b/g,
  'private key': /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/g,
  'AWS access key': /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  'Google API key': /\bAIza[0-9A-Za-z_-]{35}\b/g,
  'Anthropic API key': /\bsk-ant-[A-Za-z0-9_-]{32,}/g,
  'OpenAI API key': /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}T3BlbkFJ[A-Za-z0-9_-]{20,}/g,
  'Slack token': /\bxox[abposr]-[A-Za-z0-9-]{10,}/g,
  'Cloudflare tunnel token': /\beyJhIjoi[A-Za-z0-9+/=_-]{40,}/g,
  JWT: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}/g,
};

const MOST_BYTES = 5 * 1024 * 1024;
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const ALLOWED_FILE = 'tools/security/secrets-allowed.json';

export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

export const redact = (secret) => `${secret.slice(0, 4)}… (${secret.length} characters)`;

export function scanText(text, file, allowed = []) {
  const found = [];
  for (const [rule, pattern] of Object.entries(RULES)) {
    for (const match of text.matchAll(pattern)) {
      const hash = sha256(match[0]);
      if (allowed.some((entry) => entry.file === file && entry.sha256 === hash)) continue;
      const line = text.slice(0, match.index).split('\n').length;
      found.push({ file, line, rule, preview: redact(match[0]), sha256: hash });
    }
  }
  return found;
}

function readSmall(path) {
  let fd;
  try {
    fd = openSync(path, 'r');
    return fstatSync(fd).size > MOST_BYTES ? undefined : readFileSync(fd);
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function scanFiles(files, { root = ROOT, allowed = [] } = {}) {
  const found = [];
  for (const file of files) {
    const path = resolve(root, file);
    const bytes = readSmall(path);
    if (bytes === undefined) continue;
    if (bytes.includes(0)) continue;
    found.push(...scanText(bytes.toString('utf8'), relative(root, path), allowed));
  }
  return found;
}

const tracked = (root) =>
  execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })
    .split('\0')
    .filter((file) => file !== '');

export function main(args = process.argv.slice(2), root = ROOT, log = console.error) {
  const allowed = JSON.parse(readFileSync(resolve(root, ALLOWED_FILE), 'utf8'));
  const files = args.length > 0 ? args : tracked(root);
  const found = scanFiles(files, { root, allowed });
  for (const { file, line, rule, preview, sha256: hash } of found)
    log(`${file}:${line}  ${rule}: ${preview}  sha256 ${hash}`);
  if (found.length === 0) return 0;
  log(
    `\n${found.length} secret(s) in the repository. Remove each one and revoke it: it is public once pushed. ` +
      `A made-up value of a test is listed in ${ALLOWED_FILE} by its file and sha256 (docs/security.md).`,
  );
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main();
