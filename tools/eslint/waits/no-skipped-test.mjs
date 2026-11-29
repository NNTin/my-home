const RUNNERS = new Set(['it', 'test', 'describe', 'suite', 'bench']);
const LEFT_OUT = new Set(['skip', 'only', 'todo']);

const runnerOf = (node) => {
  let object = node;
  while (object.type === 'MemberExpression') object = object.object;
  return object.type === 'Identifier' && RUNNERS.has(object.name);
};

const named = (key, name) =>
  (key.type === 'Identifier' && key.name === name) ||
  (key.type === 'Literal' && key.value === name);

export const noSkippedTest = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      left:
        'Every test runs: no .skip, .only or .todo. A test that cannot pass yet is fixed or removed; ' +
        'one that needs a service runs on a condition (it.skipIf(!process.env.DATABASE_URL)).',
      retry: 'No retry: a test that passes on its second try is a failure. Find its cause.',
    },
  },
  create: (context) => ({
    MemberExpression(node) {
      if (!node.computed && LEFT_OUT.has(node.property.name) && runnerOf(node.object))
        context.report({ node, messageId: 'left' });
    },
    Property(node) {
      if (!node.computed && named(node.key, 'retry')) context.report({ node, messageId: 'retry' });
    },
  }),
};
