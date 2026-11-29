import { contains, isCall, isFixedWait, isSleep } from './calls.mjs';

const isClock = (node) =>
  isCall(node, ['now']) &&
  node.callee.type === 'MemberExpression' &&
  node.callee.object.type === 'Identifier' &&
  node.callee.object.name === 'Date';

const LOOPS = [
  'WhileStatement',
  'DoWhileStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
];

export const noPollingLoop = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      loop:
        'No hand-made polling loop: a loop that sleeps or runs to a Date.now() deadline guesses at the ' +
        'time. Wait once with until() or figureAt() of waits.mjs, built on waitForFunction.',
    },
  },
  create: (context) =>
    Object.fromEntries(
      LOOPS.map((type) => [
        type,
        (node) => {
          const awaits = contains(node.body, (inner) => inner.type === 'AwaitExpression');
          const sleeps = contains(node, (inner) => isFixedWait(inner) || isSleep(inner));
          const clock = [node.test, node.init, node.update].some((part) => contains(part, isClock));
          if (sleeps || (awaits && clock)) context.report({ node, messageId: 'loop' });
        },
      ]),
    ),
};
