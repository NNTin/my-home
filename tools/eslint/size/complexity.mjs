import { FUNCTIONS, LIMITS, functionName } from './measure.mjs';

const BRANCHES = [
  'IfStatement',
  'ConditionalExpression',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
  'CatchClause',
  'AssignmentPattern',
  'SwitchCase[test]',
  'LogicalExpression',
  "AssignmentExpression[operator='&&=']",
  "AssignmentExpression[operator='||=']",
  "AssignmentExpression[operator='??=']",
];

export const complexity = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      tooComplex:
        '`{{name}}` has a complexity of {{complexity}}, more than {{max}}: each point past the limit is one ' +
        'report. Split it into functions named for what each branch decides, a lookup table, or a reducer of ' +
        'its owner module whose cases are its modes (docs/size.md).',
    },
  },
  create: (context) => {
    const stack = [];
    const enter = () => stack.push(1);
    const leave = (node) => {
      const found = stack.pop();
      if (found === undefined || found <= LIMITS.complexity) return;
      const name = functionName(node) ?? 'This function';
      const loc = { start: node.loc.start, end: node.body.loc.start };
      for (let point = LIMITS.complexity; point < found; point += 1)
        context.report({
          loc,
          messageId: 'tooComplex',
          data: { name, complexity: found, max: LIMITS.complexity },
        });
    };
    const branch = () => {
      if (stack.length > 0) stack[stack.length - 1] += 1;
    };
    return {
      ...Object.fromEntries(FUNCTIONS.map((type) => [type, enter])),
      ...Object.fromEntries(FUNCTIONS.map((type) => [`${type}:exit`, leave])),
      ...Object.fromEntries(BRANCHES.map((type) => [type, branch])),
    };
  },
};
