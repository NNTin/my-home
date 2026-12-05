import {
  FUNCTIONS,
  LIMITS,
  codeLines,
  functionName,
  isComponentOrHook,
  lineLoc,
} from './measure.mjs';

export const maxComponentLines = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      tooLong:
        '`{{name}}` has {{lines}} lines of code, more than {{max}}: each line past the limit is one report. ' +
        'Move its state and actions to the owner hook of their feature folder, and a part of its markup to a ' +
        'component of its own (docs/size.md).',
    },
  },
  create: (context) => {
    const check = (node) => {
      const name = functionName(node);
      if (!isComponentOrHook(name)) return;
      const lines = codeLines(context.sourceCode, node.range);
      for (const line of lines.slice(LIMITS.componentLines))
        context.report({
          loc: lineLoc(line),
          messageId: 'tooLong',
          data: { name, lines: lines.length, max: LIMITS.componentLines },
        });
    };
    return Object.fromEntries(FUNCTIONS.map((type) => [type, check]));
  },
};
