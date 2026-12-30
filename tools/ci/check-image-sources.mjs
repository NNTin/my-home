import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NODE_IMAGE } from './preview-up.mjs';

export const REGISTRIES = ['ghcr.io', 'mirror.gcr.io'];
export const OWN = 'ghcr.io/nntin/';
export const NODE_IMAGE_SOURCE = 'tools/ci/preview-up.mjs';

const DIGEST_REF =
  /(?:^|[\s'"=])((?:[a-z0-9.-]+(?::\d+)?\/)?[a-z0-9._/-]+:[\w.-]+@sha256:[a-f0-9]{64})/g;
const unquote = (value) => value.trim().replace(/^'(.*)'$|^"(.*)"$/, '$1$2');

export function host(ref) {
  const [first, ...rest] = ref.split('/');
  if (rest.length && (first.includes('.') || first.includes(':') || first === 'localhost'))
    return first;
  return 'docker.io';
}

/** @returns {{ file: string, line: number, ref: string }[]} */
export function imageRefs(file, text) {
  const refs = [];
  const stages = new Set();
  const dockerfile = path.basename(file) === 'Dockerfile';
  for (const [at, line] of text.split('\n').entries()) {
    const found = new Set();
    const syntax = dockerfile && /^#\s*syntax\s*=\s*(\S+)/i.exec(line);
    if (syntax) found.add(syntax[1]);
    const from = dockerfile && /^FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(line);
    if (from) {
      if (!stages.has(from[1].toLowerCase())) found.add(from[1]);
      if (from[2]) stages.add(from[2].toLowerCase());
    }
    const image = /^\s*-?\s*(?:image|repository):\s*(\S+)\s*$/.exec(line);
    if (image && !dockerfile) found.add(unquote(image[1]));
    const option = /\bimage=([a-z0-9][^\s'"]*)/.exec(line);
    if (option) found.add(unquote(option[1]));
    for (const match of line.matchAll(DIGEST_REF)) found.add(match[1]);
    for (const ref of found) refs.push({ file, line: at + 1, ref });
  }
  return refs;
}

export function findings(refs) {
  const found = [];
  for (const { file, line, ref } of refs) {
    const where = `${file}:${line}: ${ref}`;
    const registry = host(ref);
    if (registry === 'docker.io')
      found.push(
        `${where} comes from Docker Hub, which rate-limits anonymous pulls: use mirror.gcr.io`,
      );
    else if (!REGISTRIES.includes(registry))
      found.push(`${where} comes from ${registry}, not one of ${REGISTRIES.join(', ')}`);
    if (!ref.startsWith(OWN) && !/@sha256:[a-f0-9]{64}$/.test(ref))
      found.push(`${where} is not pinned by digest`);
  }
  return found;
}

const list = (repo, dir, keep) =>
  readdirSync(path.join(repo, dir), { withFileTypes: true })
    .filter((entry) => entry.isFile() && keep(entry.name))
    .map((entry) => path.posix.join(dir, entry.name));

export function sources(repo) {
  return [
    ...list(repo, '.github/workflows', (name) => name.endsWith('.yml')),
    ...list(repo, 'tools/ci/preview', (name) => name.endsWith('.yaml')),
    'docker-compose.yml',
    ...readdirSync(path.join(repo, 'charts')).map((chart) => `charts/${chart}/values.yaml`),
    ...readdirSync(path.join(repo, 'apps'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => [
        `apps/${entry.name}/Dockerfile`,
        `apps/${entry.name}/distribution/Dockerfile`,
      ]),
  ];
}

export const main = ({
  error = console.error,
  log = console.log,
  repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'),
  read = (file) => {
    try {
      return readFileSync(path.join(repo, file), 'utf8');
    } catch (failure) {
      if (failure?.code === 'ENOENT') return undefined;
      throw failure;
    }
  },
  files = sources(repo),
  nodeImage = NODE_IMAGE,
} = {}) => {
  const refs = files.flatMap((file) => {
    const text = read(file);
    return text === undefined ? [] : imageRefs(file, text);
  });
  const declared = (read(NODE_IMAGE_SOURCE) ?? '')
    .split('\n')
    .findIndex((line) => line.includes('NODE_IMAGE ='));
  refs.push({ file: NODE_IMAGE_SOURCE, line: declared + 1, ref: nodeImage });
  const found = findings(refs);
  for (const line of found) error(line);
  if (found.length) return 1;
  log(`image sources: ${refs.length} images CI and the preview pull, none from Docker Hub.`);
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
