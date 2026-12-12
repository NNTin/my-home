const parsesJson = (node) =>
  node.type === 'CallExpression' &&
  node.callee.type === 'MemberExpression' &&
  node.callee.object.type === 'Identifier' &&
  node.callee.object.name === 'JSON' &&
  node.callee.property.type === 'Identifier' &&
  node.callee.property.name === 'parse';

export const noParseCast = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      cast:
        '`JSON.parse(…) as` trusts stored or received text to have a shape nothing checked. Parse it with a ' +
        'zod schema: a stored key through `readStored` of src/storage/stored.ts with a version literal, ' +
        'an answer or file with its schema of @my-home/shared or of its lazy chunk (docs/escapes.md).',
    },
  },
  create: (context) => {
    const check = (node) => {
      if (!parsesJson(node.expression) || node.typeAnnotation.type === 'TSUnknownKeyword') return;
      context.report({ node, messageId: 'cast' });
    };
    return { TSAsExpression: check, TSTypeAssertion: check };
  },
};
