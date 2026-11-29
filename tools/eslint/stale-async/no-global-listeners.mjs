import { MODULE } from './module.mjs';

const TARGETS = new Set(['window', 'document', 'globalThis', 'self']);

const targetName = (node) => {
  if (node.type === 'Identifier') return TARGETS.has(node.name) ? node.name : undefined;
  if (
    node.type === 'MemberExpression' &&
    !node.computed &&
    node.property.name === 'document' &&
    node.object.type === 'Identifier' &&
    TARGETS.has(node.object.name)
  )
    return 'document';
  return undefined;
};

export const noGlobalListeners = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      listener:
        `{{ target }}.addEventListener outlives what added it, or is added again on every render and misses ` +
        `the event in between. Use scope.listen({{ target }}, type, listener) on a scope of ${MODULE} ` +
        `(useEffect(() => inScope((scope) => { … }), deps)): the scope removes it when it ends. ` +
        `A listener that reads props or state is a useEffectEvent (react), so the effect needs no deps for it.`,
    },
  },
  create: (context) => ({
    CallExpression(node) {
      const { callee } = node;
      if (callee.type !== 'MemberExpression' || callee.computed) return;
      if (callee.property.name !== 'addEventListener') return;
      const target = targetName(callee.object);
      if (target) context.report({ node: callee, messageId: 'listener', data: { target } });
    },
  }),
};
