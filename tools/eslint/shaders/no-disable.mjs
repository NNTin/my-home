const DIRECTIVE = /^\s*eslint-disable(?:-next-line|-line)?(?=\s|$)(.*)$/s;
const HELD = /(?:^|[\s,])shaders\/([a-z-]+)/;

export const noDisable = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      disable:
        'shaders/{{ rule }} cannot be disabled: a shader the warm-up does not know is compiled in a ' +
        'frame. Name the file in the registry of shaders instead.',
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
