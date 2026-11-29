export const calleeName = (node) => {
  const callee = node.callee;
  if (callee.type === 'Identifier') return callee.name;
  if (callee.type === 'MemberExpression' && !callee.computed) return callee.property.name;
  if (callee.type === 'MemberExpression' && callee.property.type === 'Literal')
    return String(callee.property.value);
  return undefined;
};

export const isCall = (node, names) =>
  node?.type === 'CallExpression' && names.includes(calleeName(node));

export function contains(root, found) {
  const stack = [root];
  const seen = new Set();
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node.type !== 'string' || seen.has(node)) continue;
    seen.add(node);
    if (found(node)) return true;
    for (const [key, value] of Object.entries(node)) {
      if (key === 'parent') continue;
      if (Array.isArray(value)) stack.push(...value);
      else if (value && typeof value.type === 'string') stack.push(value);
    }
  }
  return false;
}

export const isSleep = (node) =>
  node?.type === 'NewExpression' &&
  node.callee.type === 'Identifier' &&
  node.callee.name === 'Promise' &&
  node.arguments.length > 0 &&
  contains(node.arguments[0], (inner) => isCall(inner, ['setTimeout']));

export const isFixedWait = (node) => isCall(node, ['waitForTimeout']);
