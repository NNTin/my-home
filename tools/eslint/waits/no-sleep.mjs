import { isSleep } from './calls.mjs';

export const noSleep = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      sleep:
        'No sleep: a promise around setTimeout is a fixed wait. Wait for the state with until() of ' +
        'waits.mjs, or prove a quiet window with watchDuring.',
    },
  },
  create: (context) => ({
    NewExpression(node) {
      if (isSleep(node)) context.report({ node, messageId: 'sleep' });
    },
  }),
};
