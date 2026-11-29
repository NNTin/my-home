import { MODULE } from './module.mjs';

const dropped = (node) => {
  const { parent } = node;
  if (parent.type === 'ExpressionStatement') return true;
  return parent.type === 'UnaryExpression' && parent.operator === 'void';
};

export const noDroppedWait = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      dropped:
        `afterEffects returns its cancel, and this call drops it: the wait fires after its work stopped ` +
        `being wanted. Give it to the scope that owns the work, scope.onEnd(afterEffects(ms, run)), ` +
        `a scope of ${MODULE} (inScope in an effect, runs.start() of latestWins or useRuns).`,
    },
  },
  create: (context) => ({
    CallExpression(node) {
      if (node.callee.type !== 'Identifier' || node.callee.name !== 'afterEffects') return;
      if (dropped(node)) context.report({ node, messageId: 'dropped' });
    },
  }),
};
