const DIRECTIVE = /^\s*eslint-disable(?:-next-line|-line)?(?=\s|$)(.*)$/s;
const HELD = /(?:^|[\s,])writes\/([a-z-]+)/;

export const noDisable = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      disable:
        `writes/{{ rule }} cannot be disabled: an exception is the next copy of the mistake. Do what the ` +
        `rule's message says; if the rule blocks the right code, say so in the pull request instead.`,
    },
  },
  create: (context) => ({
    Program() {
      for (const comment of context.sourceCode.getAllComments()) {
        const directive = DIRECTIVE.exec(comment.value);
        if (!directive) continue;
        const held = HELD.exec(directive[1].split(' -- ')[0]);
        if (held)
          context.report({ loc: comment.loc, messageId: 'disable', data: { rule: held[1] } });
      }
    },
  }),
};
