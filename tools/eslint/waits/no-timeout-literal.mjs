const numeric = (node) =>
  (node.type === 'Literal' && typeof node.value === 'number') ||
  (node.type === 'UnaryExpression' && numeric(node.argument)) ||
  (node.type === 'BinaryExpression' && numeric(node.left) && numeric(node.right));

const named = (key) =>
  (key.type === 'Identifier' && key.name === 'timeout') ||
  (key.type === 'Literal' && key.value === 'timeout');

export const noTimeoutLiteral = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      literal:
        'Name the timeout: TIMEOUT.PAGE, APPEARS, ANSWER, PHOTO, REACTS, SHOT, SETTLE or RENDER from ' +
        'timeouts.mjs, scaled by MY_HOME_SLOW. A new kind of wait gets a name there.',
    },
  },
  create: (context) => ({
    Property(node) {
      if (!node.computed && named(node.key) && numeric(node.value))
        context.report({ node: node.value, messageId: 'literal' });
    },
  }),
};
