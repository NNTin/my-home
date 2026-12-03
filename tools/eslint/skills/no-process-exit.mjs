export const noProcessExit = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      exit:
        'A command never calls process.exit: return its outcome from main() and let run() or execute() in ' +
        'my-home-environments/src/exit.ts set process.exitCode, so that a crash is never read as an answer.',
    },
  },
  create: (context) => ({
    "CallExpression[callee.type='MemberExpression'][callee.object.name='process'][callee.property.name='exit']"(
      node,
    ) {
      context.report({ node, messageId: 'exit' });
    },
  }),
};
