import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OPEN = /^ {0,3}(`{3,}|~{3,})\s*mermaid\s*$/;

export const blocks = (text) => {
  const lines = text.split('\n');
  const found = [];
  for (let i = 0; i < lines.length; i++) {
    const fence = lines[i].match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (!fence) continue;
    const close = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`);
    let end = i + 1;
    while (end < lines.length && !close.test(lines[end])) end++;
    if (OPEN.test(lines[i]))
      found.push({ line: i + 1, source: lines.slice(i + 1, end).join('\n') });
    i = end;
  }
  return found;
};

let parser;
const mermaid = async () => {
  if (!parser) {
    parser = (await import('mermaid')).default;
    parser.initialize({ startOnLoad: false });
  }
  return parser;
};

const EXCERPT = /^\s*\d* \|/;

export const explain = (error) => {
  const short = String(error?.shortMessage ?? error?.message ?? error).split('\n')[0];
  if (error?.code !== 'SYNTAX' || !Number.isInteger(error.line))
    return { offset: 0, detail: [short] };
  const excerpt = String(error.message)
    .split('\n')
    .filter((line) => EXCERPT.test(line));
  return { offset: error.line, detail: [short, ...excerpt] };
};

export const problemsIn = async (file, text) => {
  const problems = [];
  for (const block of blocks(text)) {
    try {
      await (await mermaid()).parse(block.source);
    } catch (error) {
      const { offset, detail } = explain(error);
      problems.push(
        `${file}:${block.line + offset}  mermaid diagram does not parse:\n` +
          detail.map((line) => `    ${line}`).join('\n'),
      );
    }
  }
  return problems;
};

export const check = async (repo) => {
  const docs = spawnSync('git', ['ls-files', '-z', '--', '*.md'], { cwd: repo, encoding: 'utf8' })
    .stdout.split('\0')
    .filter((file) => file && existsSync(path.join(repo, file)));
  const problems = [];
  let diagrams = 0;
  for (const doc of docs) {
    const text = readFileSync(path.join(repo, doc), 'utf8');
    diagrams += blocks(text).length;
    problems.push(...(await problemsIn(doc, text)));
  }
  return { docs: docs.length, diagrams, problems };
};

export const main = async ({ error = console.error, log = console.log } = {}) => {
  const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const { docs, diagrams, problems } = await check(repo);
  for (const problem of problems) error(problem);
  if (problems.length > 0) {
    error(`\n${problems.length} of ${diagrams} mermaid diagrams in ${docs} docs do not parse.`);
    return 1;
  }
  log(`mermaid: ${diagrams} diagrams in ${docs} docs, every one parses.`);
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main();
