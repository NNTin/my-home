import { FUNCTIONS, LIMITS, functionName, isComponentOrHook } from './measure.mjs';

const HOOKS = new Set(['useState', 'useReducer', 'useRef']);

const hookName = (callee) => {
  if (callee.type === 'Identifier') return callee.name;
  if (callee.type === 'MemberExpression' && callee.property.type === 'Identifier')
    return callee.property.name;
  return null;
};

export const maxState = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      tooMuch:
        '`{{name}}` holds {{count}} pieces of state (`useState`, `useReducer`, `useRef`), more than {{max}}: ' +
        'move this state to its owner module, the hook of its feature folder (`walk/`, `photos/`, `views/`, ' +
        '`measure/`, …) with a reducer that exposes its state and actions (docs/size.md).',
    },
  },
  create: (context) => {
    const stack = [];
    const enter = (node) => {
      const name = functionName(node);
      stack.push({ name, counted: isComponentOrHook(name), count: 0 });
    };
    const leave = () => stack.pop();
    return {
      ...Object.fromEntries(FUNCTIONS.map((type) => [type, enter])),
      ...Object.fromEntries(FUNCTIONS.map((type) => [`${type}:exit`, leave])),
      CallExpression(node) {
        const name = hookName(node.callee);
        if (name === null || !HOOKS.has(name)) return;
        const owner = stack.findLast((entry) => entry.counted);
        if (owner === undefined) return;
        owner.count += 1;
        if (owner.count > LIMITS.state)
          context.report({
            node,
            messageId: 'tooMuch',
            data: { name: owner.name, count: owner.count, max: LIMITS.state },
          });
      },
    };
  },
};
