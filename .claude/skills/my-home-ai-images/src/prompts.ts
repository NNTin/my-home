import { readFileSync } from 'node:fs';
import path from 'node:path';
import { UsageError } from '../../my-home-environments/src/exit';

export const PROMPTS = path.resolve(import.meta.dirname, '../references/prompts');

function trimNewlines(text: string): string {
  return text.replace(/\n+$/, '');
}

export function templateBody(markdown: string): string {
  const lines: string[] = [];
  let fences = 0;
  for (const line of markdown.split('\n')) {
    if (line.startsWith('```')) {
      fences++;
      continue;
    }
    if (fences === 1) lines.push(line);
  }
  return trimNewlines(lines.join('\n'));
}

export function templateId(markdown: string): string {
  const first = markdown.split('\n')[0] ?? '';
  return first.startsWith('# ') ? first.slice(2) : '';
}

export function fill(text: string, key: string, value: string): string {
  return trimNewlines(text.split(`{{${key}}}`).join(value));
}

export function readTemplate(kind: string, dir: string = PROMPTS): { body: string; id: string } {
  let markdown: string;
  try {
    markdown = readFileSync(path.join(dir, `${kind}.md`), 'utf8');
  } catch {
    throw new UsageError(`no prompt template for ${kind}`);
  }
  return { body: templateBody(markdown), id: templateId(markdown) };
}

export function viewList(views: string): string {
  return views.split(',').join(', ').toUpperCase();
}

export function operatorRequest(
  operator: string,
  paths: readonly string[],
  prompt: string,
): string {
  return fill(fill(operator, 'paths', JSON.stringify(paths)), 'prompt', prompt);
}
