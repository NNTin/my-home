import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { main, RULES, scanFiles, scanText, sha256 } from './secrets.mjs';

const body = (n, alphabet = 'Ab3Xk9Qz') =>
  Array.from({ length: n }, (_, i) => alphabet[i % alphabet.length]).join('');

const SAMPLES = {
  'my-home access token, refresh token or key': ['mh' + 'a_' + body(43), 'mh' + 'k_' + body(43)],
  'GitHub token': ['gh' + 'p_' + body(36), 'gh' + 's_' + body(36), 'github' + '_pat_' + body(82)],
  'private key': ['-----BEGIN ' + 'PRIVATE KEY-----', '-----BEGIN OPENSSH ' + 'PRIVATE KEY-----'],
  'AWS access key': ['AK' + 'IA' + 'ABCDEFGHIJ234567'],
  'Google API key': ['AI' + 'za' + body(35)],
  'Anthropic API key': ['sk-' + 'ant-' + body(40)],
  'OpenAI API key': ['sk-' + 'proj-' + body(24) + 'T3Blbk' + 'FJ' + body(24)],
  'Slack token': ['xo' + 'xb-' + '1234567890-abcdef'],
  'Cloudflare tunnel token': ['eyJh' + 'Ijoi' + body(48)],
  JWT: ['eyJ' + body(12) + '.eyJ' + body(12) + '.' + body(20)],
};

describe('the secret scan', () => {
  it('has a sample of each rule, and finds each one', () => {
    assert.deepEqual(Object.keys(SAMPLES).sort(), Object.keys(RULES).sort());
    for (const [rule, samples] of Object.entries(SAMPLES))
      for (const sample of samples) {
        const found = scanText(`const value = "${sample}";\n`, 'a.ts');
        assert.ok(
          found.some((f) => f.rule === rule),
          `${rule}: ${sample.slice(0, 6)}`,
        );
      }
  });

  it('lets look-alikes be', () => {
    const text = [
      'mha_' + body(42),
      'const prefix = "ghp_";',
      '-----BEGIN PUBLIC KEY-----',
      'eyJ' + body(4),
      'sk-' + 'ant-short',
    ].join('\n');
    assert.deepEqual(scanText(text, 'a.ts'), []);
  });

  it('says where, and never prints the secret', () => {
    const secret = 'gh' + 'p_' + body(36);
    const [found] = scanText(`one\ntwo ${secret}\n`, 'a.ts');
    assert.deepEqual(
      { ...found, sha256: undefined },
      {
        file: 'a.ts',
        line: 2,
        rule: 'GitHub token',
        preview: 'ghp_… (40 characters)',
        sha256: undefined,
      },
    );
    assert.equal(found.sha256, sha256(secret));
  });

  it('allows a made-up value of a test by its file and sha256 only', () => {
    const secret = 'gh' + 's_' + body(36);
    const allowed = [{ file: 'a.test.ts', sha256: sha256(secret) }];
    assert.deepEqual(scanText(secret, 'a.test.ts', allowed), []);
    assert.equal(scanText(secret, 'b.test.ts', allowed).length, 1);
    assert.equal(scanText('gh' + 's_' + body(36, 'Zz'), 'a.test.ts', allowed).length, 1);
  });

  it('skips binary files and fails the run on a finding', () => {
    const root = mkdtempSync(join(tmpdir(), 'secrets-'));
    mkdirSync(join(root, 'tools/security'), { recursive: true });
    writeFileSync(join(root, 'tools/security/secrets-allowed.json'), '[]');
    writeFileSync(
      join(root, 'image.bin'),
      Buffer.from([0, 1, ...Buffer.from('AKIA' + 'ABCDEFGHIJ234567')]),
    );
    writeFileSync(join(root, 'clean.ts'), 'export const a = 1;\n');
    assert.deepEqual(scanFiles(['image.bin', 'clean.ts', 'missing.ts'], { root }), []);
    const lines = [];
    assert.equal(
      main(['clean.ts'], root, (line) => lines.push(line)),
      0,
    );
    const secret = 'AK' + 'IA' + 'ABCDEFGHIJ234567';
    writeFileSync(join(root, 'config.ts'), `const key = '${secret}';\n`);
    assert.equal(
      main(['config.ts', 'clean.ts'], root, (line) => lines.push(line)),
      1,
    );
    assert.match(lines[0], /^config\.ts:1 {2}AWS access key: AKIA… \(20 characters\)/);
    assert.ok(lines.every((line) => !line.includes(secret)));
  });
});
