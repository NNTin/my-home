const TYPE_ID =
  /^(window|door|gate|furniture|kitchen|appliance|bath|fixture|garden)\.[a-z][a-z-]*$/;
const CONDITIONS = new Set(['skipIf', 'runIf', 'skip', 'only', 'todo', 'fails']);
const NARROWED = /\.(filter|slice|splice|find|at)\(/;
const ALLOWANCE =
  'A reach that is meant is an `allowance` on the type in packages/shared/src/catalog/definitions, ' +
  'with its reason (docs/adding-piece-type.md § Declaring an allowance).';

export const everyType = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      named:
        '"{{ id }}" is named in the property test: it runs every type of catalog.types, and none is ' +
        `listed, left out or treated apart. ${ALLOWANCE}`,
      list:
        'The property test must run describe.each over catalog.types itself, not over a list kept ' +
        `by hand and not over a part of it. ${ALLOWANCE}`,
      condition:
        '.{{ name }} in the property test: no type and no property is left out or expected to fail. ' +
        `Fix the piece, or declare what is meant. ${ALLOWANCE}`,
    },
  },
  create(context) {
    const isTheTest = /(^|[\\/])properties\.test\.ts$/.test(context.filename);
    let overTheCatalogue = false;
    return {
      Literal(node) {
        if (typeof node.value === 'string' && TYPE_ID.test(node.value))
          context.report({ node, messageId: 'named', data: { id: node.value } });
      },
      TemplateElement(node) {
        if (TYPE_ID.test(node.value.cooked ?? ''))
          context.report({ node, messageId: 'named', data: { id: node.value.cooked } });
      },
      MemberExpression(node) {
        if (!node.computed && CONDITIONS.has(node.property.name) && isRunner(node.object))
          context.report({ node, messageId: 'condition', data: { name: node.property.name } });
      },
      CallExpression(node) {
        const callee = node.callee;
        if (
          callee.type !== 'MemberExpression' ||
          callee.property.name !== 'each' ||
          callee.object.type !== 'Identifier' ||
          callee.object.name !== 'describe'
        )
          return;
        const over = context.sourceCode.getText(node.arguments[0] ?? node);
        if (!over.startsWith('catalog.types')) return;
        if (NARROWED.test(over)) context.report({ node, messageId: 'list' });
        else overTheCatalogue = true;
      },
      'Program:exit'(node) {
        if (isTheTest && !overTheCatalogue) context.report({ node, messageId: 'list' });
      },
    };
  },
};

function isRunner(node) {
  let object = node;
  while (object.type === 'MemberExpression' || object.type === 'CallExpression')
    object = object.type === 'MemberExpression' ? object.object : object.callee;
  return object.type === 'Identifier' && ['it', 'test', 'describe'].includes(object.name);
}
