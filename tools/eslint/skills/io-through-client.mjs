const PROCESSES = new Set(['child_process', 'node:child_process']);

export const ioThroughClient = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      io:
        'Reach the network and other programs only through the client of my-home-environments/src/client/: ' +
        'SiteClient and Api (site.ts, api.ts) for the site, publicJson and download (public.ts) for public files, ' +
        'ghJson (gh.ts) for gh, runTool, capture and spawnInherit (tool.ts) for any other program.',
    },
  },
  create: (context) => {
    const report = (node) => context.report({ node, messageId: 'io' });
    const named = (source) => source?.type === 'Literal' && PROCESSES.has(source.value);
    return {
      CallExpression(node) {
        const { callee } = node;
        if (callee.type === 'Identifier' && callee.name === 'fetch') report(node);
        else if (
          callee.type === 'MemberExpression' &&
          callee.object.type === 'Identifier' &&
          callee.object.name === 'globalThis' &&
          callee.property.type === 'Identifier' &&
          callee.property.name === 'fetch'
        )
          report(node);
        else if (
          callee.type === 'Identifier' &&
          callee.name === 'require' &&
          named(node.arguments[0])
        )
          report(node);
      },
      ImportDeclaration(node) {
        if (named(node.source)) report(node);
      },
      ImportExpression(node) {
        if (named(node.source)) report(node);
      },
    };
  },
};
