import { MESSAGE, colourIn } from '../hud/colour.mjs';
import { labels } from './hud-labels.mjs';

const texts = (node) => {
  if (!node) return [];
  if (node.type === 'Literal' && typeof node.value === 'string') return [node.value];
  if (node.type === 'TemplateLiteral') return node.quasis.map((quasi) => quasi.value.cooked ?? '');
  if (node.type === 'ConditionalExpression')
    return [...texts(node.consequent), ...texts(node.alternate)];
  if (node.type === 'LogicalExpression') return [...texts(node.left), ...texts(node.right)];
  return [];
};

const noStyleColour = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { colour: `{{ colour }} in a style prop is ${MESSAGE}.` },
  },
  create: (context) => ({
    JSXAttribute(node) {
      if (node.name.name !== 'style' || node.value?.type !== 'JSXExpressionContainer') return;
      const object = node.value.expression;
      if (object.type !== 'ObjectExpression') return;
      for (const property of object.properties) {
        if (property.type !== 'Property') continue;
        for (const text of texts(property.value)) {
          const colour = colourIn(text);
          if (colour)
            context.report({ node: property.value, messageId: 'colour', data: { colour } });
        }
      }
    },
  }),
};

export const hud = { rules: { 'no-style-colour': noStyleColour, ...labels } };
