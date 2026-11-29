const TIMERS = new Set(['setTimeout', 'setInterval']);
const OWNERS = new Set(['window', 'globalThis', 'global', 'self']);

const isTimer = (callee) =>
  (callee.type === 'Identifier' && TIMERS.has(callee.name)) ||
  (callee.type === 'MemberExpression' &&
    !callee.computed &&
    TIMERS.has(callee.property.name) &&
    callee.object.type === 'Identifier' &&
    OWNERS.has(callee.object.name));

export const noRealTimer = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      timer:
        'A test does not wait for real time: run the clock with vi.useFakeTimers() and ' +
        'vi.advanceTimersByTime(), or await the state (findBy…, vi.waitFor).',
    },
  },
  create: (context) => ({
    CallExpression(node) {
      if (isTimer(node.callee)) context.report({ node, messageId: 'timer' });
    },
  }),
};
