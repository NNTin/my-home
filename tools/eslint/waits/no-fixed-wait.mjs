import { isFixedWait } from './calls.mjs';

export const noFixedWait = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      wait:
        'No fixed wait: wait for the state it guesses at with waits.mjs (settled, saved, figureAt, ' +
        'sheetAt, mapIs, chunkLoaded, imagesShown, until); to prove that nothing happens, use watchDuring.',
    },
  },
  create: (context) => ({
    CallExpression(node) {
      if (isFixedWait(node)) context.report({ node, messageId: 'wait' });
    },
  }),
};
