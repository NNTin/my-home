// @ts-check
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIMIT = 15;

export const HELD = /^(?:tools\/|\.claude\/skills\/[^/]+\/scripts\/)[^]*\.sh$/;

const INSTEAD =
  'put the logic in a typed module (a command in .claude/skills/<skill>/src/commands/ started by scripts/node.sh, ' +
  'or a // @ts-check .mjs under tools/ with its .test.mjs) and keep the .sh as `exec node <module> "$@"`';

/** @type {[RegExp, string][]} */
export const PARSING = [
  [/(?:^|[\s|;&(`$])jq\b/, 'parses JSON with jq'],
  [/\bIFS=/, 'splits fields with IFS'],
  [/\bread\s+(?:-\w+\s+)*-r\s+(?:-\w+\s+)*\w+\s+\w+/, 'reads more than one field with read -r'],
  [/(?:^|[\s|;&(`$])awk\b/, 'parses text with awk'],
  [/\bsed\s+(?:-\w+\s+)*-n\b/, 'picks lines with sed -n'],
  [/\$\(\s*curl\b|\bcurl\b[^#\n]*\|/, "parses curl's output"],
];

const NEVER =
  'agents never delete or purge a photo or a photo request, nor empty the trash: the only removal is ' +
  'Api.remove in .claude/skills/my-home-environments/src/client/api.ts, for placements and notes';

export const DELETES = /-X\s*DELETE\b|--request[\s=]+DELETE\b/;
export const ROUTES = /\/purge\b|trash\/empty/;
export const REMOVABLE = /\/(?:placements|notes)\//;

/**
 * @param {string} code
 * @returns {string | null}
 */
export function removal(code) {
  if (ROUTES.test(code)) return `names a purge or trash route: ${NEVER}`;
  if (DELETES.test(code) && !REMOVABLE.test(code)) return `sends a DELETE: ${NEVER}`;
  return null;
}

/**
 * @param {string} file
 * @param {string} text
 * @returns {string[]}
 */
export function problems(file, text) {
  const lines = text.replace(/\n$/, '').split('\n');
  /** @type {string[]} */
  const found = [];
  if (lines.length > LIMIT)
    found.push(`${file}: ${lines.length} lines, more than ${LIMIT}: ${INSTEAD}`);
  lines.forEach((line, index) => {
    const code = line.replace(/(^|\s)#.*$/, '$1');
    for (const [pattern, what] of PARSING)
      if (pattern.test(code)) found.push(`${file}:${index + 1}: ${what}: ${INSTEAD}`);
    const removes = removal(code);
    if (removes) found.push(`${file}:${index + 1}: ${removes}`);
  });
  return found;
}

export const OTHER_DELETES =
  /-X *DELETE|-XDELETE|--request *DELETE|method *[:=] *.DELETE.|request\.delete\(|[(] *['"]DELETE['"]/;
export const OTHER_ALLOWED = /\/(?:placements|notes)\/|REMOVABLE\.test/;

/**
 * @param {string} file
 * @param {string} text
 * @returns {string[]}
 */
export function otherRemovals(file, text) {
  return text.split('\n').flatMap((line, index) => {
    if (ROUTES.test(line)) return [`${file}:${index + 1}: names a purge or trash route: ${NEVER}`];
    if (OTHER_DELETES.test(line) && !OTHER_ALLOWED.test(line))
      return [`${file}:${index + 1}: sends a DELETE: ${NEVER}`];
    return [];
  });
}

export const OTHER = /^\.claude\/skills\/[^/]+\/(?:scripts|src)\/[^]*$/;
const LINTED = /\.(?:sh|mjs|ts)$/;

/** @param {string} root */
export function otherFiles(root) {
  return execFileSync('git', ['ls-files', '-z', '--', '.claude/skills'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\0')
    .filter((file) => OTHER.test(file) && !LINTED.test(file));
}

/** @param {string} root */
export function heldFiles(root) {
  return execFileSync('git', ['ls-files', '-z', '--', '*.sh'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter((file) => HELD.test(file));
}

/** @param {string} root */
export function main(root) {
  const found = [
    ...heldFiles(root).flatMap((file) =>
      problems(file, readFileSync(path.join(root, file), 'utf8')),
    ),
    ...otherFiles(root).flatMap((file) =>
      otherRemovals(file, readFileSync(path.join(root, file), 'utf8')),
    ),
  ];
  for (const line of found) console.error(line);
  return found.length > 0 ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
