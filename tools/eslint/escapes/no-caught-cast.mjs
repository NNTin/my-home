const caught = (context, node) => {
  if (node.type !== 'Identifier') return false;
  let scope = context.sourceCode.getScope(node);
  while (scope !== null) {
    const variable = scope.set.get(node.name);
    if (variable !== undefined) return variable.defs.some((def) => def.type === 'CatchClause');
    scope = scope.upper;
  }
  return false;
};

export const noCaughtCast = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      cast:
        'A caught value is `unknown`: anything can be thrown. Narrow it instead of casting: ' +
        '`{{ name }} instanceof Error ? {{ name }}.message : String({{ name }})`, or `' +
        "typeof {{ name }} === 'object' && {{ name }} !== null && 'code' in {{ name }}` (docs/escapes.md).",
    },
  },
  create: (context) => {
    const check = (node) => {
      if (caught(context, node.expression))
        context.report({ node, messageId: 'cast', data: { name: node.expression.name } });
    };
    return { TSAsExpression: check, TSTypeAssertion: check };
  },
};
