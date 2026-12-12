export const parsedColumns = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      jsonb:
        `A schema does not declare a bare jsonb column: its value would be read by cast, unchecked. ` +
        `Declare it with jsonbOf(name, schema) of columnsOf in apps/api/src/db/columns.ts, which parses ` +
        `it on read and checks it on write.`,
      type:
        `A schema does not type a column with .$type<…>(): that only changes the TypeScript type, and a ` +
        `value another api wrote is read as a lie. Declare it with textOf(name, schema) or ` +
        `jsonbOf(name, schema) of columnsOf in apps/api/src/db/columns.ts.`,
    },
  },
  create: (context) => ({
    CallExpression: (node) => {
      const { callee } = node;
      if (callee.type === 'Identifier' && callee.name === 'jsonb') {
        context.report({ node: callee, messageId: 'jsonb' });
      } else if (
        callee.type === 'MemberExpression' &&
        callee.property.type === 'Identifier' &&
        callee.property.name === '$type'
      ) {
        context.report({ node: callee.property, messageId: 'type' });
      }
    },
  }),
};
