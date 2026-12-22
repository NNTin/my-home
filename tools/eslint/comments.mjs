import tseslint from 'typescript-eslint';

export const REFERENCE =
  /(?<![\w&])#[1-9]\d{0,3}(?![\w-])|\bPR ?#?\d+|\bpull request ?#?\d+|\bissues? ?#?\d+|github\.com\/\S*?\/(?:issues|pull)\//i;

export const COMMENT_MESSAGE =
  'No comments. Say it with a name, a type or a test; put the reason in the pull request. (#241)';
export const TITLE_MESSAGE =
  'No issue or pull request reference in a test title. Say what the test proves. (#241)';
export const REFERENCE_MESSAGE =
  'No issue or pull request reference in a comment: delete the comment. (#241)';

const TEST_FUNCTIONS = new Set(['it', 'test', 'describe']);
const TEST_MODIFIERS = new Set([
  'each',
  'only',
  'skip',
  'todo',
  'concurrent',
  'sequential',
  'fails',
]);
const TYPE_TAGS = new Set(['type', 'param', 'returns', 'return', 'typedef', 'template', 'import']);

const freeOfReference = (text) => !REFERENCE.test(text);

const disableNextLine = (value) => {
  const match = /^ eslint-disable-next-line (@?[\w-]+(?:\/[\w-]+)*) -- (\S.*)$/.exec(value);
  return match !== null && freeOfReference(match[2]);
};

const balancedType = (text, start) => {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return i + 1;
  }
  return -1;
};

const NAME_AFTER = {
  type: /^/,
  returns: /^/,
  return: /^/,
  param: /^\s+(?:\[[\w$.]+(?:=[^\]\s]+)?\]|[\w$.]+)/,
  typedef: /^(?:\s+[\w$]+)?/,
  template: /^\s+[\w$]+(?:\s*,\s*[\w$]+)*/,
  import: /^\s+(?:\{[^}]*\}|\*\s+as\s+[\w$]+|[\w$]+)\s+from\s+(['"])[^'"]+\1/,
};
const TYPE_REQUIRED = new Set(['type', 'param', 'returns', 'return']);

export const typeOnlyJsDoc = (value) => {
  if (!value.startsWith('*')) return false;
  const text = value
    .slice(1)
    .split('\n')
    .map((line) => line.replace(/^\s*\*?/, ''))
    .join(' ')
    .trim();
  if (text === '') return false;
  let rest = text;
  while (rest !== '') {
    const tag = /^@(\w+)/.exec(rest);
    if (tag === null || !TYPE_TAGS.has(tag[1])) return false;
    rest = rest.slice(tag[0].length);
    const spaced = /^\s*/.exec(rest)[0].length;
    if (rest[spaced] === '{' && tag[1] !== 'import') {
      const end = balancedType(rest, spaced);
      if (end < 0) return false;
      rest = rest.slice(end);
    } else if (TYPE_REQUIRED.has(tag[1])) return false;
    const name = NAME_AFTER[tag[1]].exec(rest);
    if (name === null) return false;
    rest = rest.slice(name[0].length).trimStart();
  }
  return true;
};

export const allowedComment = (comment, filename) => {
  const { type, value } = comment;
  const line = comment.loc.start.line;
  const script = /\.[cm]?js$/.test(filename);
  if (type === 'Shebang') return line === 1;
  if (type === 'Line') {
    if (disableNextLine(value)) return true;
    if (/\.tsx?$/.test(filename) && /^\/ <reference \w+="[^"]+" \/>$/.test(value)) return true;
    if (/^ @vitest-environment [\w-]+$/.test(value)) return true;
    return script && line === 1 && value === ' @ts-check';
  }
  if (/^ ?(?:@vite-ignore|@__PURE__|#__PURE__) ?$/.test(value)) return true;
  if (/^\*? ?@vitest-environment [\w-]+ $/.test(value)) return true;
  return script && typeOnlyJsDoc(value);
};

const isTestCall = (callee) => {
  let node = callee;
  for (;;) {
    if (node.type === 'Identifier') return TEST_FUNCTIONS.has(node.name);
    if (node.type === 'CallExpression') node = node.callee;
    else if (
      node.type === 'MemberExpression' &&
      !node.computed &&
      TEST_MODIFIERS.has(node.property.name)
    )
      node = node.object;
    else return false;
  }
};

const titleText = (node) => {
  if (node === undefined) return undefined;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral') return node.quasis.map((quasi) => quasi.value.raw).join('');
  return undefined;
};

const noComments = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Only comments a tool reads' },
    schema: [],
    messages: { comment: COMMENT_MESSAGE, reference: REFERENCE_MESSAGE },
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments())
          if (!allowedComment(comment, context.filename))
            context.report({
              loc: comment.loc,
              messageId: REFERENCE.test(comment.value) ? 'reference' : 'comment',
            });
      },
    };
  },
};

const noReferenceTitle = {
  meta: {
    type: 'suggestion',
    docs: { description: 'No issue or pull request reference in a test title' },
    schema: [],
    messages: { title: TITLE_MESSAGE },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!isTestCall(node.callee)) return;
        const title = titleText(node.arguments[0]);
        if (title !== undefined && REFERENCE.test(title))
          context.report({ node: node.arguments[0], messageId: 'title' });
      },
    };
  },
};

export const comments = {
  meta: { name: 'comments' },
  rules: { 'no-comments': noComments, 'no-reference-title': noReferenceTitle },
};

export const COMMENT_RULES = ['comments/no-comments', 'comments/no-reference-title'];

export const standaloneConfig = [
  { files: ['**/*.{js,mjs}'], languageOptions: { ecmaVersion: 'latest', sourceType: 'module' } },
  { files: ['**/*.cjs'], languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs' } },
  { files: ['**/*.{ts,mts}'], languageOptions: { parser: tseslint.parser } },
  { files: ['**/*.cts'], languageOptions: { parser: tseslint.parser, sourceType: 'commonjs' } },
  {
    files: ['**/*.tsx'],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx,mts,cts}'],
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'off' },
    plugins: { comments },
    rules: Object.fromEntries(COMMENT_RULES.map((rule) => [rule, 'error'])),
  },
];
