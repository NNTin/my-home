const TABLES = /(^|\/)db\/(schema|[a-z]+-schema)$/;
const DRIZZLE = /^drizzle-orm(\/|$)/;

export const noTablesInRoutes = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      tables:
        `A route does not import {{ source }}: it would read and write rows without the store's scope check, ` +
        `version check and history row. Call a store of apps/api/src/db (homeStore, placementStore, ` +
        `photoStore, …), and add the query to the store when it is missing.`,
    },
  },
  create: (context) => {
    const check = (node) => {
      const source = node.source?.value;
      if (typeof source !== 'string') return;
      if (TABLES.test(source) || DRIZZLE.test(source)) {
        context.report({ node: node.source, messageId: 'tables', data: { source } });
      }
    };
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: (node) => check({ source: node.source }),
    };
  },
};
