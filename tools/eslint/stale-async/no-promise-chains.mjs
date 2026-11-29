import { MODULE } from './module.mjs';

const CHAINS = new Set(['then', 'catch', 'finally']);

export const noPromiseChains = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      chain:
        `.{{ name }}( writes when the promise settles, wanted or not. Write an async function and await: ` +
        `in an effect, useEffect(() => inScope(async (scope) => { … }), deps) from ${MODULE}, ` +
        `and after each await return if scope.ended; try/catch/finally instead of .catch( and .finally(.`,
    },
  },
  create: (context) => ({
    CallExpression(node) {
      const { callee } = node;
      if (callee.type !== 'MemberExpression' || callee.computed) return;
      if (callee.property.type !== 'Identifier' || !CHAINS.has(callee.property.name)) return;
      context.report({
        node: callee.property,
        messageId: 'chain',
        data: { name: callee.property.name },
      });
    },
  }),
};
