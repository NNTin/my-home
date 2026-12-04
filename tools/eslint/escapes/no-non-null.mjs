export const noNonNull = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      assertion:
        'A `!` claims the value is there without checking it. Check it (`if (x === undefined) throw new ' +
        "Error('…')`, or return early), read it with `?.` and `??`, or give it a type that cannot be " +
        'missing (docs/escapes.md).',
    },
  },
  create: (context) => ({
    TSNonNullExpression(node) {
      context.report({ node, messageId: 'assertion' });
    },
  }),
};
