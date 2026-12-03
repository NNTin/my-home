const ROUTE = /\/purge\b|trash\/empty/;
const REMOVABLE = /\/(?:placements|notes)\//;

const texts = (node) => {
  if (!node) return [];
  if (node.type === 'Literal' && typeof node.value === 'string') return [node.value];
  if (node.type === 'TemplateLiteral')
    return [node.quasis.map((quasi) => quasi.value.cooked ?? '').join('${}')];
  if (node.type === 'ObjectExpression')
    return node.properties.flatMap((property) =>
      property.type === 'Property' ? texts(property.value) : [],
    );
  return [];
};

export const noPhotoDelete = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      route:
        'Agents never purge a photo or a photo request, nor empty the trash: the only removal is Api.remove in ' +
        'my-home-environments/src/client/api.ts, for placements and notes.',
      delete:
        'Agents never delete a photo or a photo request: the only removal is Api.remove in ' +
        'my-home-environments/src/client/api.ts, for placements and notes.',
    },
  },
  create: (context) => {
    const guarded = (node) => {
      for (let child = node, parent = node.parent; parent; child = parent, parent = parent.parent)
        if (
          parent.type === 'IfStatement' &&
          parent.consequent === child &&
          context.sourceCode.getText(parent.test).includes('REMOVABLE.test(')
        )
          return true;
      return false;
    };
    return {
      Literal(node) {
        if (typeof node.value === 'string' && ROUTE.test(node.value))
          context.report({ node, messageId: 'route' });
      },
      TemplateElement(node) {
        if (ROUTE.test(node.value.cooked ?? '')) context.report({ node, messageId: 'route' });
      },
      CallExpression(node) {
        const given = node.arguments.flatMap(texts);
        const { callee } = node;
        const deletes =
          given.includes('DELETE') ||
          (callee.type === 'MemberExpression' &&
            callee.property.type === 'Identifier' &&
            callee.property.name === 'delete' &&
            given.some((text) => text.includes('/')));
        if (!deletes || given.some((text) => REMOVABLE.test(text)) || guarded(node)) return;
        context.report({ node, messageId: 'delete' });
      },
    };
  },
};
