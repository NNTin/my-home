import { API_MODULE, SAVE_MODULE } from './modules.mjs';

const READ = new Set(['status', 'statusCode', 'body']);

const USE =
  `Switch on the failure's kind: const failure = failureOf(err) (${API_MODULE}) is ` +
  `{ kind: 'offline' | 'conflict' | 'gone' | 'refused', message, … }; for a write, ` +
  `const { saved, failure } = await attempt(() => …) (${SAVE_MODULE}).`;

const unwrapped = (node) => {
  let inner = node;
  while (
    inner.type === 'TSAsExpression' ||
    inner.type === 'TSNonNullExpression' ||
    inner.type === 'TSTypeAssertion' ||
    inner.type === 'ChainExpression'
  ) {
    inner = inner.expression;
  }
  return inner;
};

export const noFailureStatus = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      instance:
        `instanceof ApiRequestError outside ${API_MODULE}: every caller that classified a failed request ` +
        `did it differently (a 4xx retried for ever). ${USE}`,
      status: `.{{ property }} of a caught error outside ${API_MODULE}: what a status means is decided once. ${USE}`,
    },
  },
  create: (context) => {
    const caught = [];
    return {
      CatchClause(node) {
        caught.push(node.param?.type === 'Identifier' ? node.param.name : undefined);
      },
      'CatchClause:exit'() {
        caught.pop();
      },
      BinaryExpression(node) {
        if (node.operator !== 'instanceof') return;
        const right = node.right;
        const name =
          right.type === 'Identifier'
            ? right.name
            : right.type === 'MemberExpression' && !right.computed
              ? right.property.name
              : undefined;
        if (name === 'ApiRequestError') context.report({ node, messageId: 'instance' });
      },
      MemberExpression(node) {
        if (node.computed || !READ.has(node.property.name)) return;
        const object = unwrapped(node.object);
        if (object.type !== 'Identifier' || !caught.includes(object.name)) return;
        context.report({ node, messageId: 'status', data: { property: node.property.name } });
      },
    };
  },
};
