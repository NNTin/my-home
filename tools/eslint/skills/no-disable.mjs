const DIRECTIVE = /^\s*eslint-disable(?:-next-line|-line)?(?=\s|$)(.*)$/s;
const HELD = /(?:^|[\s,])skills\//;

export const noDisable = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      disable:
        'A skills rule cannot be disabled: do what its message says (the client is in ' +
        'my-home-environments/src/client/, the exit codes in src/exit.ts).',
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
