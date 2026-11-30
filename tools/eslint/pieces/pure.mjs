import path from 'node:path';

const GLOBALS = {
  Date: 'a value of the type, or a value the caller passes in the context',
  window: 'the values and the context the module is given',
  document: 'the values and the context the module is given',
  navigator: 'the values and the context the module is given',
  performance: 'nothing: a piece is the same at any time',
  localStorage: 'a parameter of the type in packages/shared/src/catalog/definitions',
  fetch: 'a parameter of the type in packages/shared/src/catalog/definitions',
  crypto: 'jitter(seed) of apps/web/src/catalog/garden/random.ts',
  setTimeout: 'nothing: a piece is the same at any time',
  requestAnimationFrame: 'nothing: a piece is the same at any time',
};

const INSIDE = ['apps/web/src/catalog/', 'apps/web/src/geom/'];
const PACKAGES = new Set(['@my-home/shared']);

export const pure = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      random:
        'Math.random() in a piece module: the same values must give the same parts, in every test and ' +
        'on every visit. Use jitter(seed) of apps/web/src/catalog/garden/random.ts.',
      global:
        '{{ name }} in a piece module: parts(values, ctx) is pure, so a golden and the property test ' +
        'can hold it. Use {{ use }}.',
      import:
        'A piece module imports "{{ source }}": it is plain data from its values, drawn by ' +
        'apps/web/src/scene/PartsMesh.tsx. It imports the catalogue (catalog/parts.ts, ' +
        'catalog/cabinet.ts, catalog/types.ts), apps/web/src/geom and @my-home/shared, nothing else.',
    },
  },
  create(context) {
    const file = context.filename.split(path.sep).join('/');
    return {
      ImportDeclaration(node) {
        const source = node.source.value;
        if (typeof source !== 'string') return;
        const allowed = source.startsWith('.')
          ? INSIDE.some((folder) =>
              `${path.posix.join(path.posix.dirname(file), source)}/`.includes(`/${folder}`),
            )
          : PACKAGES.has(source);
        if (!allowed) context.report({ node, messageId: 'import', data: { source } });
      },
      MemberExpression(node) {
        if (
          node.object.type === 'Identifier' &&
          node.object.name === 'Math' &&
          !node.computed &&
          node.property.name === 'random'
        )
          context.report({ node, messageId: 'random' });
      },
      'Program:exit'(node) {
        const scope = context.sourceCode.getScope(node);
        const known = Object.keys(GLOBALS).flatMap((name) => {
          const variable = scope.set.get(name);
          return variable && variable.defs.length === 0 ? variable.references : [];
        });
        const seen = new Set();
        for (const reference of [...known, ...scope.through]) {
          const name = reference.identifier.name;
          if (!Object.hasOwn(GLOBALS, name) || seen.has(reference.identifier)) continue;
          seen.add(reference.identifier);
          context.report({
            node: reference.identifier,
            messageId: 'global',
            data: { name, use: GLOBALS[name] },
          });
        }
      },
    };
  },
};
