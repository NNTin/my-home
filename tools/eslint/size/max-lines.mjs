import { LIMITS, codeLines, isTestFile, lineLoc } from './measure.mjs';

export const maxLines = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      tooLong:
        'This file has {{lines}} lines of code, more than {{max}}: each line past the limit is one report. ' +
        'Move a piece that has its own subject to a module of its feature folder: the state and actions of a ' +
        'component to its owner hook, a builder step to its own file behind the same entry (docs/size.md).',
    },
  },
  create: (context) => ({
    'Program:exit'() {
      const max = isTestFile(context.filename) ? LIMITS.testFileLines : LIMITS.fileLines;
      const lines = codeLines(context.sourceCode);
      for (const line of lines.slice(max))
        context.report({
          loc: lineLoc(line),
          messageId: 'tooLong',
          data: { lines: lines.length, max },
        });
    },
  }),
};
