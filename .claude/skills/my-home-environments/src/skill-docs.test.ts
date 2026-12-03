import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SKILLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NOT_COMMANDS = new Set(['node.sh']);

const skills = readdirSync(SKILLS).filter((name) =>
  existsSync(path.join(SKILLS, name, 'SKILL.md')),
);

function documents(skill: string): string[] {
  const references = path.join(SKILLS, skill, 'references');
  const extra = existsSync(references)
    ? readdirSync(references)
        .filter((name) => name.endsWith('.md'))
        .map((name) => path.join(references, name))
    : [];
  return [path.join(SKILLS, skill, 'SKILL.md'), ...extra];
}

function namedScripts(text: string): string[] {
  return [
    ...text
      .replace(/https?:\/\/\S+/g, '')
      .matchAll(/(?<![\w.$/-])((?:[\w.$-]+\/)*)([a-z0-9][a-z0-9.-]*\.(?:sh|py))\b/g),
  ]
    .filter(([, folder = '']) => folder === '' || /(?:^|\/)(?:scripts|\$[A-Z])\/$/.test(folder))
    .map((match) => match[2] ?? '');
}

function located(name: string): string | null {
  for (const skill of skills) {
    const file = path.join(SKILLS, skill, 'scripts', name);
    if (existsSync(file)) return file;
  }
  return null;
}

const named = [
  ...new Set(
    skills.flatMap((skill) =>
      documents(skill).flatMap((file) => namedScripts(readFileSync(file, 'utf8'))),
    ),
  ),
]
  .filter((name) => !name.endsWith('.test.sh'))
  .sort();

describe('the commands the skills document', () => {
  it('reads the names as an agent types them', () => {
    expect(
      namedScripts('`$S/uses.sh staging add` and `python3 -I $P/measure.py spec.json`'),
    ).toEqual(['uses.sh', 'measure.py']);
    expect(namedScripts('see tests/help.test.sh')).toEqual([]);
    expect(namedScripts('curl -fsSO https://bootstrap.pypa.io/get-pip.py')).toEqual([]);
    expect(
      namedScripts('python -I $T/dl/get-pip.py and my-home-environments/scripts/screenshot.sh'),
    ).toEqual(['screenshot.sh']);
  });

  it('exist, every one of them', () => {
    expect(named.length).toBeGreaterThan(30);
    expect(named.filter((name) => located(name) === null)).toEqual([]);
  });

  it.each(named.filter((name) => !NOT_COMMANDS.has(name)))(
    '%s answers --help, naming itself first',
    (name) => {
      const file = located(name) ?? '';
      const ran = name.endsWith('.py')
        ? spawnSync('python3', ['-I', file, '--help'], { encoding: 'utf8' })
        : spawnSync('bash', [file, '--help'], { encoding: 'utf8' });
      expect(ran.status, ran.stderr).toBe(0);
      if (name.endsWith('.sh')) expect(ran.stdout.split('\n')[0]).toContain(name);
    },
    30_000,
  );
});
