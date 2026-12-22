import path from 'node:path';
import { Linter } from 'eslint';
import {
  COMMENT_MESSAGE,
  COMMENT_RULES,
  REFERENCE,
  REFERENCE_MESSAGE,
  standaloneConfig,
} from '../eslint/comments.mjs';

const lineEnd = (text, from) => {
  const end = text.indexOf('\n', from);
  return end < 0 ? text.length : end;
};

const linesBetween = (text, from, to) => {
  let count = 0;
  for (let i = from; i < to; i++) if (text[i] === '\n') count++;
  return count;
};

const SHELL_WORD_START = /[\s;|&()<>]/;

export const shellComments = (text) => {
  const out = [];
  const stack = ['top'];
  const heredocs = [];
  let line = 1;
  let i = 0;
  const skipHeredocs = () => {
    for (const { delimiter, strip } of heredocs) {
      while (i < text.length) {
        const end = lineEnd(text, i);
        const body = text.slice(i, end);
        i = end + 1;
        line++;
        if ((strip ? body.replace(/^\t+/, '') : body) === delimiter) break;
      }
    }
    heredocs.length = 0;
  };
  while (i < text.length) {
    const c = text[i];
    const context = stack.at(-1);
    if (c === '\n') {
      line++;
      i++;
      if (heredocs.length > 0 && context !== 'sq' && context !== 'dq') skipHeredocs();
      continue;
    }
    if (context === 'sq') {
      if (c === "'") stack.pop();
      i++;
      continue;
    }
    if (c === '\\') {
      if (text[i + 1] === '\n') line++;
      i += 2;
      continue;
    }
    if (context === 'ansi') {
      if (c === "'") stack.pop();
      i++;
      continue;
    }
    if (context === 'dq') {
      if (c === '"') stack.pop();
      else if (c === '`') stack.push('backtick');
      else if (c === '$' && text[i + 1] === '(') {
        stack.push('paren');
        i++;
      }
      i++;
      continue;
    }
    if (c === '#' && (i === 0 || SHELL_WORD_START.test(text[i - 1]))) {
      const end = lineEnd(text, i);
      out.push({ line, text: text.slice(i, end) });
      i = end;
      continue;
    }
    if (c === '$' && text[i + 1] === "'") {
      stack.push('ansi');
      i += 2;
      continue;
    }
    if (c === "'") stack.push('sq');
    else if (c === '"') stack.push('dq');
    else if (c === '`') {
      if (context === 'backtick') stack.pop();
      else stack.push('backtick');
    } else if (c === '(') stack.push('paren');
    else if (c === ')' && context === 'paren') stack.pop();
    else if (c === '<' && text[i + 1] === '<') {
      if (text[i + 2] === '<') {
        i += 3;
        continue;
      }
      const heredoc = /^<<(-?)[ \t]*(['"]?)([\w.-]+)\2/.exec(text.slice(i, lineEnd(text, i)));
      if (heredoc !== null) {
        heredocs.push({ delimiter: heredoc[3], strip: heredoc[1] === '-' });
        i += heredoc[0].length;
        continue;
      }
    }
    i++;
  }
  return out;
};

const SHELLCHECK = /^#\s*shellcheck\s+(?:[\w-]+=\S+\s*)+(?:#(.*))?$/;

const shellFindings = (text, offset = 0) =>
  shellComments(text)
    .filter(({ line, text: comment }) => {
      if (line === 1 && offset === 0 && comment.startsWith('#!')) return false;
      const directive = SHELLCHECK.exec(comment);
      return directive === null || REFERENCE.test(directive[1] ?? '');
    })
    .map(({ line, text: comment }) => ({ line: line + offset, text: comment }));

const PYTHON_STRING = /^([rRbBuUfF]{0,2})('''|"""|'|")/;

export const pythonComments = (text) => {
  const out = [];
  let line = 1;
  let depth = 0;
  let logicalStart = true;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '\n') {
      line++;
      i++;
      if (depth === 0) logicalStart = true;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    if (c === '\\' && text[i + 1] === '\n') {
      line++;
      i += 2;
      continue;
    }
    if (c === '#') {
      const end = lineEnd(text, i);
      out.push({ line, text: text.slice(i, end) });
      i = end;
      continue;
    }
    const string = /\w/.test(text[i - 1] ?? '') ? null : PYTHON_STRING.exec(text.slice(i, i + 5));
    if (string !== null) {
      const quote = string[2];
      const startLine = line;
      const statement = logicalStart && depth === 0;
      let j = i + string[0].length;
      while (j < text.length && !text.startsWith(quote, j)) {
        if (text[j] === '\\') j++;
        else if (text[j] === '\n' && quote.length === 1) break;
        j++;
      }
      j += quote.length;
      line += linesBetween(text, i, j);
      i = j;
      const after = /^[ \t]*(?:#.*)?(?:\n|$)/.test(text.slice(i, lineEnd(text, i) + 1));
      if (statement && after) out.push({ line: startLine, text: 'docstring' });
      logicalStart = false;
      continue;
    }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth = Math.max(0, depth - 1);
    logicalStart = false;
    i++;
  }
  return out;
};

const pythonFindings = (text) =>
  pythonComments(text).filter(
    ({ line, text: comment }) => !(line === 1 && comment.startsWith('#!')),
  );

const TEMPLATE = /\{\{-?\s*(\/\*[\s\S]*?\*\/)?[\s\S]*?\}\}/g;
const QUOTE_OPENS_AFTER = /^$|[\s:\-[{,?]$/;
const BLOCK_SCALAR = /(?:^|:[ \t]|-[ \t])[ \t]*[|>][1-9]?[-+]?[1-9]?[ \t]*$/;
const SHELL_KEYS = new Set(['run']);

export const yamlComments = (source) => {
  const out = [];
  const text = source.replace(TEMPLATE, (match, comment, offset) => {
    if (comment !== undefined)
      out.push({ line: linesBetween(source, 0, offset) + 1, text: match.split('\n')[0] });
    return match.replace(/[^\n]/g, ' ');
  });
  const lines = text.split('\n');
  let quote = null;
  let block = null;
  const closeBlock = () => {
    if (block?.shell) {
      const content = block.lines.find((raw) => raw.trim() !== '') ?? '';
      const indent = /^ */.exec(content)[0].length;
      const script = block.lines.map((raw) => raw.slice(indent)).join('\n');
      out.push(...shellFindings(script, block.line));
    }
    block = null;
  };
  lines.forEach((raw, index) => {
    if (block !== null) {
      const indent = /^ */.exec(raw)[0].length;
      if (raw.trim() === '' || indent > block.indent) {
        block.lines.push(raw);
        return;
      }
      closeBlock();
    }
    let commentAt = -1;
    for (let j = 0; j < raw.length; j++) {
      const c = raw[j];
      if (quote === "'") {
        if (c === "'") {
          if (raw[j + 1] === "'") j++;
          else quote = null;
        }
      } else if (quote === '"') {
        if (c === '\\') j++;
        else if (c === '"') quote = null;
      } else if (c === '#' && (j === 0 || /\s/.test(raw[j - 1]))) {
        commentAt = j;
        break;
      } else if ((c === "'" || c === '"') && QUOTE_OPENS_AFTER.test(raw.slice(0, j).trimEnd())) {
        quote = c;
      }
    }
    if (commentAt >= 0) out.push({ line: index + 1, text: raw.slice(commentAt) });
    const content = commentAt >= 0 ? raw.slice(0, commentAt) : raw;
    if (quote === null && BLOCK_SCALAR.test(content)) {
      const node = /^(\s*(?:-\s+)*)([^\s:#][^:#]*?)?\s*:/.exec(content);
      const indent =
        node !== null && node[2] !== undefined
          ? node[1].length
          : Math.max(0, content.lastIndexOf('-'));
      block = { indent, line: index + 1, lines: [], shell: SHELL_KEYS.has(node?.[2] ?? '') };
    }
  });
  closeBlock();
  return out.sort((a, b) => a.line - b.line);
};

const PINNED_ACTION = /^\s*(?:-\s+)?uses:\s+[\w./-]+@[0-9a-f]{40} # v\d+(?:\.\d+){0,2}$/;

const yamlFindings = (text) => {
  const lines = text.split('\n');
  return yamlComments(text).filter(
    ({ line, text: comment }) =>
      !/^#\s*yaml-language-server:/.test(comment) && !PINNED_ACTION.test(lines[line - 1]),
  );
};

const DOCKER_DIRECTIVE = /^#\s*(?:syntax|escape)=\S+\s*$/;

export const dockerfileFindings = (text) => {
  const out = [];
  const lines = text.split('\n');
  let directives = true;
  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index];
    if (directives && DOCKER_DIRECTIVE.test(raw)) continue;
    directives = false;
    if (/^\s*#/.test(raw)) {
      out.push({ line: index + 1, text: raw.trim() });
      continue;
    }
    const heredoc = /<<(-?)(['"]?)([\w.-]+)\2/.exec(raw);
    if (heredoc !== null)
      while (index + 1 < lines.length) {
        index++;
        const body = heredoc[1] === '-' ? lines[index].replace(/^\t+/, '') : lines[index];
        if (body === heredoc[3]) break;
      }
  }
  return out;
};

export const cssComments = (text, offset = 0) => {
  const out = [];
  let line = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') line++;
    else if (c === '\\') i++;
    else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < text.length && text[j] !== c && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1;
      i = j;
    } else if (c === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      const end = close < 0 ? text.length : close + 2;
      out.push({ line: line + offset, text: text.slice(i, lineEnd(text, i)) });
      line += linesBetween(text, i, end);
      i = end - 1;
    }
  }
  return out;
};

const linter = new Linter();

export const scriptFindings = (text, filename, offset = 0) =>
  linter
    .verify(text, standaloneConfig, filename)
    .filter((message) => message.fatal || COMMENT_RULES.includes(message.ruleId))
    .map((message) => ({
      line: message.line + offset,
      text: message.fatal ? `cannot be read: ${message.message}` : message.message,
    }));

export const htmlFindings = (text) => {
  const out = [];
  const pattern = /<!--[\s\S]*?-->|<(style|script)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi;
  for (const match of text.matchAll(pattern)) {
    const line = linesBetween(text, 0, match.index) + 1;
    if (match[1] === undefined) out.push({ line, text: match[0].split('\n')[0] });
    else {
      const inner = match.index + match[0].indexOf('>') + 1;
      const offset = linesBetween(text, 0, inner);
      const body = match[3];
      if (match[1].toLowerCase() === 'style') out.push(...cssComments(body, offset));
      else if (body.trim() !== '') out.push(...scriptFindings(body, 'inline.mjs', offset));
    }
  }
  return out;
};

export const MARKDOWN_MESSAGE =
  'No issue or pull request reference in Markdown: say what it means, not where it was decided. (#241)';

const REPO_REFERENCE = /[\w.-]+\/[\w.-]+#[1-9]\d{0,3}(?![\w-])/;
const CODE_COLOUR = /^#(?:\d{3}|\d{6})$/;
const MARKDOWN_REFERENCE = new RegExp(`${REPO_REFERENCE.source}|${REFERENCE.source}`, 'gi');

export const markdownReferences = (text) => {
  const out = [];
  let fence = null;
  text.split('\n').forEach((line, index) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line);
    if (marker !== null) {
      if (fence === null) fence = marker[1][0];
      else if (marker[1][0] === fence) fence = null;
      return;
    }
    const spans =
      fence === null
        ? [...line.matchAll(/(`+)[^`]*?\1/g)].map((span) => [
            span.index,
            span.index + span[0].length,
          ])
        : [];
    for (const match of line.matchAll(MARKDOWN_REFERENCE)) {
      const code =
        fence !== null || spans.some(([from, to]) => match.index >= from && match.index < to);
      if (code && CODE_COLOUR.test(match[0])) continue;
      out.push({ line: index + 1, text: match[0] });
    }
  });
  return out;
};

export const kotlinComments = (text) => {
  const out = [];
  let line = 1;
  let i = 0;
  const skipString = (from) => {
    let j = from + 1;
    while (j < text.length && text[j] !== '"' && text[j] !== '\n') {
      if (text[j] === '\\') j += 2;
      else if (text[j] === '$' && text[j + 1] === '{') j = skipBraces(j + 1);
      else j++;
    }
    return j + 1;
  };
  const skipBraces = (from) => {
    let depth = 0;
    let j = from;
    while (j < text.length) {
      if (text[j] === '{') depth++;
      else if (text[j] === '}' && --depth === 0) return j + 1;
      if (text[j] === '"') j = skipString(j);
      else j++;
    }
    return j;
  };
  while (i < text.length) {
    const c = text[i];
    if (c === '\n') {
      line++;
      i++;
    } else if (text.startsWith('"""', i)) {
      const close = text.indexOf('"""', i + 3);
      let end = close < 0 ? text.length : close + 3;
      while (text[end] === '"') end++;
      line += linesBetween(text, i, end);
      i = end;
    } else if (c === '"') {
      const end = skipString(i);
      line += linesBetween(text, i, Math.min(end, text.length));
      i = end;
    } else if (c === "'") {
      const close = text.indexOf("'", text[i + 1] === '\\' ? i + 3 : i + 2);
      i = close < 0 || close > lineEnd(text, i) ? i + 1 : close + 1;
    } else if (c === '/' && text[i + 1] === '/') {
      out.push({ line, text: text.slice(i, lineEnd(text, i)) });
      i = lineEnd(text, i);
    } else if (c === '/' && text[i + 1] === '*') {
      let depth = 1;
      let j = i + 2;
      while (j < text.length && depth > 0) {
        if (text.startsWith('/*', j)) {
          depth++;
          j += 2;
        } else if (text.startsWith('*/', j)) {
          depth--;
          j += 2;
        } else j++;
      }
      out.push({ line, text: text.slice(i, Math.min(lineEnd(text, i), j)) });
      line += linesBetween(text, i, j);
      i = j;
    } else i++;
  }
  return out;
};

export const xmlComments = (text) =>
  [...text.matchAll(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->/g)]
    .filter((match) => match[0].startsWith('<!--'))
    .map((match) => ({
      line: linesBetween(text, 0, match.index) + 1,
      text: match[0].split('\n')[0],
    }));

export const tomlComments = (text) => {
  const out = [];
  text.split('\n').forEach((raw, index) => {
    let quote = null;
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      if (quote !== null) {
        if (c === '\\' && quote === '"') i++;
        else if (c === quote) quote = null;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '#') {
        out.push({ line: index + 1, text: raw.slice(i) });
        break;
      }
    }
  });
  return out;
};

export const propertiesComments = (text) =>
  text
    .split('\n')
    .map((raw, index) => ({ line: index + 1, text: raw.trim() }))
    .filter(({ text: raw }) => raw.startsWith('#') || raw.startsWith('!'));

export const kindOf = (file) => {
  const name = path.posix.basename(file);
  if (name.startsWith('Dockerfile')) return 'dockerfile';
  const extension = path.posix.extname(name).slice(1);
  if (['ts', 'tsx', 'mts', 'cts', 'js', 'mjs', 'cjs'].includes(extension)) return 'script';
  if (extension === 'sh') return 'shell';
  if (extension === 'py') return 'python';
  if (['yml', 'yaml', 'tpl'].includes(extension)) return 'yaml';
  if (extension === 'css') return 'css';
  if (extension === 'html') return 'html';
  if (extension === 'md') return 'markdown';
  if (['kt', 'kts'].includes(extension)) return 'kotlin';
  if (extension === 'xml') return 'xml';
  if (extension === 'toml') return 'toml';
  if (extension === 'properties') return 'properties';
  return undefined;
};

const SCANNERS = {
  script: scriptFindings,
  shell: (text) => shellFindings(text),
  python: pythonFindings,
  yaml: yamlFindings,
  dockerfile: dockerfileFindings,
  css: (text) => cssComments(text),
  html: htmlFindings,
  markdown: markdownReferences,
  kotlin: kotlinComments,
  xml: xmlComments,
  toml: tomlComments,
  properties: propertiesComments,
};

export const findings = (file, text) => {
  const kind = kindOf(file);
  if (kind === undefined) return [];
  return SCANNERS[kind](text, file).map((finding) => ({
    line: finding.line,
    message:
      kind === 'script'
        ? finding.text
        : kind === 'markdown'
          ? MARKDOWN_MESSAGE
          : REFERENCE.test(finding.text)
            ? REFERENCE_MESSAGE
            : COMMENT_MESSAGE,
    comment: kind === 'script' ? undefined : finding.text,
  }));
};
