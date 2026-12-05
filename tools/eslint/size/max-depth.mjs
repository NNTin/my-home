import { FUNCTIONS, LIMITS } from './measure.mjs';

const BLOCKS = [
  'IfStatement',
  'SwitchStatement',
  'TryStatement',
  'DoWhileStatement',
  'WhileStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
];

const elseIf = (node) => node.type === 'IfStatement' && node.parent.type === 'IfStatement';

export const maxDepth = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      tooDeep:
        'This block is nested {{depth}} deep, more than {{max}}: return early, or move the inner loop or ' +
        'branch to a function named for what it does (docs/size.md).',
    },
  },
  create: (context) => {
    const stack = [0];
    const enter = (node) => {
      if (elseIf(node)) return;
      stack[stack.length - 1] += 1;
      const depth = stack[stack.length - 1];
      if (depth > LIMITS.depth)
        context.report({
          loc: { start: node.loc.start, end: node.loc.start },
          messageId: 'tooDeep',
          data: { depth, max: LIMITS.depth },
        });
    };
    const leave = (node) => {
      if (!elseIf(node)) stack[stack.length - 1] -= 1;
    };
    return {
      ...Object.fromEntries(FUNCTIONS.map((type) => [type, () => stack.push(0)])),
      ...Object.fromEntries(FUNCTIONS.map((type) => [`${type}:exit`, () => stack.pop()])),
      ...Object.fromEntries(BLOCKS.map((type) => [type, enter])),
      ...Object.fromEntries(BLOCKS.map((type) => [`${type}:exit`, leave])),
    };
  },
};
