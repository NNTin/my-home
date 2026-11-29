const DIRECTIVE = /^\s*eslint-disable(?:-next-line|-line)?(?=\s|$)(.*)$/s;
const HELD = /(?:^|[\s,])(react-hooks|stale-async)\//;

export const noDisable = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      disable:
        `A {{ plugin }} rule cannot be disabled. An effect that reads a value without reacting to it reads ` +
        `it through useEffectEvent (react) and lists every other value in its deps; ` +
        `for a stale-async rule, do what its message says.`,
    },
  },
  create: (context) => ({
    Program() {
      for (const comment of context.sourceCode.getAllComments()) {
        const directive = DIRECTIVE.exec(comment.value);
        if (!directive) continue;
        const held = HELD.exec(directive[1].split(' -- ')[0]);
        if (held)
          context.report({ loc: comment.loc, messageId: 'disable', data: { plugin: held[1] } });
      }
    },
  }),
};
