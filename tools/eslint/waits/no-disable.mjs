const DIRECTIVE = /^\s*eslint-disable(?:-next-line|-line)?(?=\s|$)(.*)$/s;
const HELD = /(?:^|[\s,])waits\//;

export const noDisable = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      disable:
        'A waits rule cannot be disabled: do what its message says (the helpers are in waits.mjs, ' +
        'the timeouts in timeouts.mjs).',
    },
  },
  create: (context) => ({
    Program() {
      for (const comment of context.sourceCode.getAllComments()) {
        const directive = DIRECTIVE.exec(comment.value);
        if (directive && HELD.test(directive[1].split(' -- ')[0]))
          context.report({ loc: comment.loc, messageId: 'disable' });
      }
    },
  }),
};
