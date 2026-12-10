const OPENING = /\b(?:check\(\s*(?:on\(\s*)?|step\(\s*|said\(\s*'(?:ok|FAIL)',\s*)(['"`])/g;

export interface Assertion {
  readonly file: string;
  readonly name: string;
}

function literalFrom(text: string, start: number, quote: string): string {
  let name = '';
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') {
      name += c + (text[i + 1] ?? '');
      i++;
      continue;
    }
    if (quote === '`' && c === '$' && text[i + 1] === '{') depth++;
    if (quote === '`' && c === '}' && depth > 0) depth--;
    if (c === quote && depth === 0) break;
    name += c;
  }
  return name.replace(/\s+/g, ' ');
}

export function assertionsIn(file: string, text: string): Assertion[] {
  const found: Assertion[] = [];
  for (const match of text.matchAll(OPENING)) {
    const start = (match.index ?? 0) + match[0].length;
    found.push({ file, name: literalFrom(text, start, match[1] ?? "'") });
  }
  return found;
}
