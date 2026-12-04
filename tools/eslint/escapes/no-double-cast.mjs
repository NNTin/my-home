const LOOSE = new Set(['TSUnknownKeyword', 'TSAnyKeyword']);

const assertion = (node) =>
  node.type === 'TSAsExpression' || node.type === 'TSTypeAssertion' ? node : null;

export const noDoubleCast = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      cast:
        '`as {{ loose }} as` claims a type the compiler cannot check. Narrow the value with a type guard, ' +
        'parse data from outside with its zod schema of @my-home/shared, reach a library through its typed ' +
        'wrapper module, or build a test fake with a typed builder of src/test (docs/escapes.md).',
    },
  },
  create: (context) => {
    const check = (node) => {
      const inner = assertion(node.expression);
      if (inner === null || !LOOSE.has(inner.typeAnnotation.type)) return;
      const loose = inner.typeAnnotation.type === 'TSAnyKeyword' ? 'any' : 'unknown';
      context.report({ node, messageId: 'cast', data: { loose } });
    };
    return { TSAsExpression: check, TSTypeAssertion: check };
  },
};
