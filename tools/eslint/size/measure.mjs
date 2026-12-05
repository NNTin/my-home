export const LIMITS = {
  fileLines: 400,
  testFileLines: 800,
  componentLines: 150,
  state: 8,
  complexity: 20,
  depth: 4,
};

const TEST_FILE = /(?:\.test\.[cm]?[jt]sx?|[\\/]test-setup\.ts)$|[\\/](?:test|__fixtures__)[\\/]/;

export const isTestFile = (filename) => TEST_FILE.test(filename);

export const codeLines = (sourceCode, [from, to] = [0, sourceCode.text.length]) => {
  const lines = new Set();
  for (const token of sourceCode.ast.tokens)
    if (token.range[0] >= from && token.range[1] <= to)
      for (let line = token.loc.start.line; line <= token.loc.end.line; line += 1) lines.add(line);
  return [...lines].sort((a, b) => a - b);
};

const WRAPPERS = new Set(['memo', 'forwardRef']);

const wrapper = (call) =>
  call.type === 'CallExpression' &&
  ((call.callee.type === 'Identifier' && WRAPPERS.has(call.callee.name)) ||
    (call.callee.type === 'MemberExpression' &&
      call.callee.property.type === 'Identifier' &&
      WRAPPERS.has(call.callee.property.name)));

export const functionName = (node) => {
  if (node.id?.type === 'Identifier') return node.id.name;
  let parent = node.parent;
  while (parent !== undefined && wrapper(parent)) parent = parent.parent;
  if (parent?.type === 'VariableDeclarator' && parent.id.type === 'Identifier')
    return parent.id.name;
  return null;
};

export const isComponentOrHook = (name) => name !== null && /^(?:[A-Z]|use[A-Z0-9])/.test(name);

export const FUNCTIONS = ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'];

export const lineLoc = (line) => ({
  start: { line, column: 0 },
  end: { line, column: 1 },
});
