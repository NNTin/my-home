export const jsonThroughClient = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      parse:
        'Parse JSON with a schema, never by hand: jsonOf(schema, text) in my-home-environments/src/client/json.ts, ' +
        "or ghJson and parseOutput in src/client/gh.ts for gh's output.",
    },
  },
  create: (context) => ({
    "CallExpression[callee.type='MemberExpression'][callee.object.name='JSON'][callee.property.name='parse']"(
      node,
    ) {
      context.report({ node, messageId: 'parse' });
    },
  }),
};
