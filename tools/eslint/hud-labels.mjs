const EMOJI = /(?![\u2190-\u21FF\u00A9\u00AE\u2122])\p{Extended_Pictographic}/u;
const BOXES = new Set(['alert', 'confirm', 'prompt']);

const noEmojiLabel = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      emoji:
        '{{ emoji }} is an emoji: the HUD draws its icons in ink. Use an icon of the HUD (HudIcon, SkIconButton), a catalogue thumbnail, or words (docs/hud.md).',
    },
  },
  create: (context) => {
    const check = (node, text) => {
      const emoji = typeof text === 'string' ? EMOJI.exec(text)?.[0] : undefined;
      if (emoji) context.report({ node, messageId: 'emoji', data: { emoji } });
    };
    return {
      JSXText: (node) => check(node, node.value),
      Literal: (node) => check(node, node.value),
      TemplateElement: (node) => check(node, node.value.cooked),
    };
  },
};

const noBrowserBox = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      box: '{{ name }}() opens the browser’s own box. Ask on paper with ask() of hud/ask (docs/hud.md).',
    },
  },
  create: (context) => ({
    CallExpression(node) {
      const callee = node.callee;
      const name =
        callee.type === 'Identifier'
          ? callee.name
          : callee.type === 'MemberExpression' &&
              !callee.computed &&
              callee.object.type === 'Identifier' &&
              ['window', 'globalThis', 'self'].includes(callee.object.name)
            ? callee.property.name
            : undefined;
      if (!BOXES.has(name)) return;
      if (callee.type === 'Identifier') {
        const scope = context.sourceCode.getScope(node);
        const found = scope.references.find((reference) => reference.identifier === callee);
        if (found?.resolved && found.resolved.defs.length > 0) return;
      }
      context.report({ node, messageId: 'box', data: { name } });
    },
  }),
};

export const labels = { 'no-emoji-label': noEmojiLabel, 'no-browser-box': noBrowserBox };
