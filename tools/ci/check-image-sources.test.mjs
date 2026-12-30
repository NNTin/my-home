import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findings, host, imageRefs, main } from './check-image-sources.mjs';

const DIGEST = `sha256:${'a'.repeat(64)}`;
const refsOf = (file, text) => imageRefs(file, text).map(({ ref }) => ref);
const check = (file, text) => findings(imageRefs(file, text));

describe('the images CI and the preview pull come from no rate-limited registry', () => {
  it('names the registry of a reference, Docker Hub without one', () => {
    assert.equal(host('postgres:17-alpine'), 'docker.io');
    assert.equal(host('kindest/node:v1.36.4'), 'docker.io');
    assert.equal(host('docker.io/library/postgres:17'), 'docker.io');
    assert.equal(host('mirror.gcr.io/library/postgres:17'), 'mirror.gcr.io');
    assert.equal(host('localhost:5000/x:1'), 'localhost:5000');
  });

  it('refuses a preview manifest whose Postgres comes from Docker Hub', () => {
    const found = check(
      'tools/ci/preview/cluster.yaml',
      '      - name: postgres\n        image: postgres:17-alpine\n',
    );
    assert.equal(found.length, 2);
    assert.match(found[0], /cluster\.yaml:2: postgres:17-alpine comes from Docker Hub/);
    assert.match(found[1], /is not pinned by digest/);
  });

  it('refuses docker.io written out and a registry outside the list', () => {
    assert.match(check('a.yml', `image: docker.io/library/postgres:17@${DIGEST}`)[0], /Docker Hub/);
    assert.match(check('a.yml', `image: quay.io/x/y:1@${DIGEST}`)[0], /comes from quay\.io/);
  });

  it('takes the mirror pinned by digest, and the own images by tag', () => {
    assert.deepEqual(
      check('a.yml', `        image: mirror.gcr.io/library/postgres:17-alpine@${DIGEST}`),
      [],
    );
    assert.deepEqual(
      check('docker-compose.yml', '    image: ghcr.io/nntin/my-home-api:${IMAGE_TAG:-main}'),
      [],
    );
    assert.match(
      check('a.yml', 'image: mirror.gcr.io/library/postgres:17-alpine')[0],
      /not pinned/,
    );
  });

  it("reads a Dockerfile's syntax directive, the frontend BuildKit pulls", () => {
    const text = `# syntax=docker/dockerfile:1\nFROM mirror.gcr.io/library/node:24-slim@${DIGEST}`;
    assert.equal(refsOf('apps/api/Dockerfile', text)[0], 'docker/dockerfile:1');
    assert.match(
      check('apps/api/Dockerfile', text)[0],
      /Dockerfile:1: docker\/dockerfile:1 comes from Docker Hub/,
    );
    assert.deepEqual(
      check('apps/api/Dockerfile', `# syntax=mirror.gcr.io/docker/dockerfile:1@${DIGEST}`),
      [],
    );
  });

  it("reads a Dockerfile's FROM, never a stage's name", () => {
    const text = [
      `FROM node:24-slim@${DIGEST} AS base`,
      'FROM base AS build',
      `FROM --platform=linux/amd64 mirror.gcr.io/library/node:24-slim@${DIGEST} AS runtime`,
    ].join('\n');
    assert.deepEqual(refsOf('apps/api/Dockerfile', text), [
      `node:24-slim@${DIGEST}`,
      `mirror.gcr.io/library/node:24-slim@${DIGEST}`,
    ]);
    assert.match(check('apps/api/Dockerfile', text)[0], /Dockerfile:1: node:24-slim.* Docker Hub/);
  });

  it("reads buildx's builder, a docker run's image and a chart's repository, not curl's image=@file", () => {
    const text = [
      `          driver-opts: image=moby/buildkit:v0.35.2@${DIGEST}`,
      `            ghcr.io/renovatebot/renovate:45.58.0@${DIGEST} \\`,
      '          curl -F \'image=@photo.png\' "$base"',
    ].join('\n');
    assert.deepEqual(refsOf('a.yml', text), [
      `moby/buildkit:v0.35.2@${DIGEST}`,
      `ghcr.io/renovatebot/renovate:45.58.0@${DIGEST}`,
    ]);
    assert.deepEqual(
      refsOf('charts/x/values.yaml', '  api:\n    repository: ghcr.io/nntin/my-home-api\n'),
      ['ghcr.io/nntin/my-home-api'],
    );
  });

  it('refuses the kind node image from Docker Hub', () => {
    const errors = [];
    const code = main({
      error: (line) => errors.push(line),
      log: () => {},
      files: [],
      read: () => "export const NODE_IMAGE =\n  'kindest/node:v1';\n",
      nodeImage: 'kindest/node:v1.36.4',
    });
    assert.equal(code, 1);
    assert.match(
      errors[0],
      /^tools\/ci\/preview-up\.mjs:1: kindest\/node:v1\.36\.4 comes from Docker Hub/,
    );
  });

  it('holds for this repository', () => {
    const errors = [];
    assert.equal(main({ error: (line) => errors.push(line), log: () => {} }), 0, errors.join('\n'));
  });
});
