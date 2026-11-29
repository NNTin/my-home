import { MODULE } from './module.mjs';

export const noAbortController = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      abort:
        `new AbortController() is a second owner of "is this still wanted". A scope of ${MODULE} has the ` +
        `signal: pass scope.signal to the api call, and its end (the effect's cleanup with inScope, ` +
        `the next runs.start() with latestWins or useRuns) aborts it.`,
    },
  },
  create: (context) => ({
    NewExpression(node) {
      const { callee } = node;
      const name =
        callee.type === 'Identifier'
          ? callee.name
          : callee.type === 'MemberExpression' && !callee.computed
            ? callee.property.name
            : undefined;
      if (name === 'AbortController') context.report({ node, messageId: 'abort' });
    },
  }),
};
