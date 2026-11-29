import { calleeName } from './calls.mjs';

const SELECTING = new Set([
  'locator',
  'waitForSelector',
  'querySelector',
  'querySelectorAll',
  '$',
  '$$',
  '$eval',
  '$$eval',
  'click',
  'hover',
  'isVisible',
]);

const startsBare = (node) =>
  (node?.type === 'Literal' && typeof node.value === 'string' && /^\s*canvas/.test(node.value)) ||
  (node?.type === 'TemplateLiteral' && /^\s*canvas/.test(node.quasis[0].value.cooked ?? ''));

export const noBareCanvas = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      canvas:
        "Select the scene with SCENE from scene.mjs: a bare 'canvas' also matches the HUD's effect " +
        'layers (the one over the page and the one in a control).',
    },
  },
  create: (context) => ({
    CallExpression(node) {
      if (SELECTING.has(calleeName(node)) && startsBare(node.arguments[0]))
        context.report({ node: node.arguments[0], messageId: 'canvas' });
    },
  }),
};
