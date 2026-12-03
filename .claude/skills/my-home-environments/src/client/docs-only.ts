import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const USAGE = `docs-only.sh <base> <head>
docs-only.sh --files            (the changed paths on stdin, one per line)

Whether a pull request changes documentation only, so CI can skip its deploy and browser checks on staging.
Compares <head> with its merge base with <base> (every commit of the pull request, not only the last push),
a rename counting as its old and its new path. An allow-list: every path must be one of
  docs/**                                  the project docs
  *.md at the repository root, CLAUDE.md   AGENTS.md, README.md
  .claude/skills/**/*.md                   the skills' texts, but not under a scripts/, src/ or tests/ folder
  packages/sakuga-vfx/AGENTS.md
Not on it, on purpose: data/** (what the views draw), apps/web/src/finishes/ASSETS.md (a test reads it),
images under apps/web/public, .github/**, charts/**, any package.json.
Prints the paths, then \`docs-only\` or \`not docs-only: <path>\` on the last line.
Exit 0 documentation only; 1 anything else runs everything: another file, an empty diff, a usage error, or an
error. It has no dependency but Node, so CI runs the base's copy of this one file before anything is installed.`;

export function documentation(path: string): boolean {
  if (/^\.claude\/skills\/[^/]+\/(scripts|src|tests)\//.test(path)) return false;
  if (path.startsWith('docs/')) return true;
  if (path.includes('/')) {
    return (
      (path.startsWith('.claude/skills/') && path.endsWith('.md')) ||
      path === 'packages/sakuga-vfx/AGENTS.md'
    );
  }
  return path.endsWith('.md');
}

export interface Verdict {
  readonly lines: string[];
  readonly docsOnly: boolean;
}

export function judge(files: string): Verdict {
  const paths = files.split('\n').filter((path) => path.trim() !== '');
  if (!paths.length) return { lines: ['not docs-only: no file changed'], docsOnly: false };
  const lines: string[] = [];
  for (const path of paths) {
    lines.push(path);
    if (!documentation(path))
      return { lines: [...lines, `not docs-only: ${path}`], docsOnly: false };
  }
  return { lines: [...lines, 'docs-only'], docsOnly: true };
}

function git(args: readonly string[], cwd: string): string | null {
  try {
    return execFileSync('git', [...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

export function changedFiles(base: string, head: string, cwd: string): string | Verdict {
  const mergeBase = git(['merge-base', base, head], cwd);
  if (mergeBase === null)
    return { lines: [`not docs-only: no merge base of ${base} and ${head}`], docsOnly: false };
  const files = git(['diff', '--name-only', '--no-renames', mergeBase.trim(), head, '--'], cwd);
  if (files === null)
    return { lines: ['not docs-only: the diff could not be read'], docsOnly: false };
  return files;
}

export function decide(
  args: readonly string[],
  stdin: () => string,
  cwd = process.cwd(),
): Verdict | 'help' | 'usage' {
  const [first, second, ...rest] = args;
  if (first === '--help') return 'help';
  if (first === '--files') return second === undefined ? judge(stdin()) : 'usage';
  if (first === undefined || first.startsWith('-') || second === undefined || rest.length)
    return 'usage';
  const files = changedFiles(first, second, cwd);
  return typeof files === 'string' ? judge(files) : files;
}

function main(): void {
  const verdict = decide(process.argv.slice(2), () => readFileSync(0, 'utf8'));
  if (verdict === 'help') {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  if (verdict === 'usage') {
    process.stderr.write(`${USAGE}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`${verdict.lines.join('\n')}\n`);
  process.exitCode = verdict.docsOnly ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
