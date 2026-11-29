import { MODULE } from './module.mjs';

const USE = {
  setTimeout: 'scope.after(ms, run), or await scope.sleep(ms)',
  setInterval: 'scope.every(ms, run)',
  requestIdleCallback: 'scope.idle(run, fallbackMs)',
  requestAnimationFrame: 'scope.frame(run)',
};
const HOSTS = new Set(['window', 'globalThis', 'self']);

export const noRawTimers = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      timer:
        `{{ name }} is a timer nobody owns: it fires after its work stopped being wanted. ` +
        `Use {{ use }} on a scope of ${MODULE} (createScope, inScope in an effect, useRuns in a component, ` +
        `latestWins in a class); the scope cancels it when it ends. In a test, vi.useFakeTimers().`,
    },
  },
  create(context) {
    const seen = new Set();
    const report = (node, name) => {
      if (seen.has(node)) return;
      seen.add(node);
      context.report({ node, messageId: 'timer', data: { name, use: USE[name] } });
    };
    return {
      MemberExpression(node) {
        if (node.computed || node.property.type !== 'Identifier') return;
        if (!Object.hasOwn(USE, node.property.name)) return;
        if (node.object.type !== 'Identifier' || !HOSTS.has(node.object.name)) return;
        report(node, node.property.name);
      },
      'Program:exit'(program) {
        const global = context.sourceCode.getScope(program);
        let top = global;
        while (top.upper) top = top.upper;
        const references = [
          ...top.through,
          ...Object.keys(USE).flatMap((name) => top.set.get(name)?.references ?? []),
        ];
        for (const { identifier, resolved } of references) {
          if (!Object.hasOwn(USE, identifier.name)) continue;
          if (resolved && resolved.defs.length > 0) continue;
          if (identifier.parent.type === 'TSTypeQuery') continue;
          report(identifier, identifier.name);
        }
      },
    };
  },
};
