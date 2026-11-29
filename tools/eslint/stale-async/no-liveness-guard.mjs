import { MODULE } from './module.mjs';

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const COMPARISONS = new Set(['===', '!==']);

const functionOf = (node) => {
  let at = node.parent;
  while (at && !FUNCTIONS.has(at.type)) at = at.parent;
  return at ?? null;
};

const returnedFrom = (inner, home) => {
  for (let at = inner; at && at !== home; at = at.parent) {
    const { parent } = at;
    if (!parent) return false;
    if (parent.type === 'ReturnStatement' && functionOf(parent) === home) return true;
    if (parent === home && home.body === at && at.type !== 'BlockStatement') return true;
  }
  return false;
};

const isOne = (node) => node.type === 'Literal' && node.value === 1;

const memberKey = (node, sourceCode) => {
  if (node.type !== 'MemberExpression' || node.computed) return undefined;
  if (node.object.type !== 'ThisExpression' && node.object.type !== 'Identifier') return undefined;
  return sourceCode.getText(node);
};

const steppedTarget = (node) => {
  if (node.type === 'UpdateExpression' && node.operator === '++') return node.argument;
  if (node.type === 'AssignmentExpression' && node.operator === '+=' && isOne(node.right))
    return node.left;
  return undefined;
};

const comparison = (identifier) => {
  const { parent } = identifier;
  return parent.type === 'BinaryExpression' && COMPARISONS.has(parent.operator);
};

export const noLivenessGuard = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      guard:
        `{{ name }} is a hand-made "is this still wanted" guard: the next change forgets to ask it. ` +
        `Let a scope of ${MODULE} own it: useEffect(() => inScope((scope) => { … }), deps) ends the scope ` +
        `in the cleanup, and code after an await or in a callback asks scope.ended; for "the last start ` +
        `wins", const run = runs.start() of latestWins() (useRuns() in a component) and ask run.ended.`,
    },
  },
  create(context) {
    const { sourceCode } = context;
    const firstAwait = new Map();
    const stepped = new Set();
    const compared = [];

    const late = (identifier, home) => {
      const inside = functionOf(identifier);
      if (inside !== home) return true;
      const awaited = firstAwait.get(inside);
      return awaited !== undefined && awaited < identifier.range[0];
    };

    const flag = (variable, home) => {
      const [def] = variable.defs;
      const start = def.node.init.value;
      const writes = variable.references.filter((ref) => ref.isWrite() && !ref.init);
      if (writes.length === 0) return false;
      const flips = writes.every(
        (ref) => ref.writeExpr?.type === 'Literal' && ref.writeExpr.value === !start,
      );
      if (!flips) return false;
      const writers = new Set(writes.map((ref) => functionOf(ref.identifier)));
      if (![...writers].some((writer) => writer !== home && returnedFrom(writer, home)))
        return false;
      return variable.references.some(
        (ref) =>
          ref.isRead() &&
          late(ref.identifier, home) &&
          [...writers].some((writer) => writer !== functionOf(ref.identifier)),
      );
    };

    const counter = (variable, home) => {
      const steps = variable.references.some(
        (ref) => ref.isWrite() && !ref.init && steppedTarget(ref.identifier.parent),
      );
      return (
        steps &&
        variable.references.some(
          (ref) => ref.isRead() && comparison(ref.identifier) && late(ref.identifier, home),
        )
      );
    };

    return {
      AwaitExpression(node) {
        const inside = functionOf(node);
        const known = firstAwait.get(inside);
        if (known === undefined || node.range[0] < known) firstAwait.set(inside, node.range[0]);
      },
      'UpdateExpression, AssignmentExpression'(node) {
        const target = steppedTarget(node);
        const key = target && memberKey(target, sourceCode);
        if (key) stepped.add(key);
      },
      BinaryExpression(node) {
        if (!COMPARISONS.has(node.operator)) return;
        for (const [member, other] of [
          [node.left, node.right],
          [node.right, node.left],
        ]) {
          const key = memberKey(member, sourceCode);
          if (key && other.type === 'Identifier' && other.name !== 'undefined')
            compared.push({ node, key });
        }
      },
      'Program:exit'() {
        for (const { node, key } of compared)
          if (stepped.has(key)) context.report({ node, messageId: 'guard', data: { name: key } });
        for (const scope of sourceCode.scopeManager.scopes) {
          for (const variable of scope.variables) {
            if (variable.defs.length !== 1) continue;
            const [def] = variable.defs;
            if (def.type !== 'Variable' || def.parent?.kind !== 'let') continue;
            if (def.parent.parent.type === 'ForStatement') continue;
            const init = def.node.init;
            if (init?.type !== 'Literal') continue;
            const home = functionOf(def.name);
            const found =
              typeof init.value === 'boolean'
                ? flag(variable, home)
                : typeof init.value === 'number' && counter(variable, home);
            if (found)
              context.report({ node: def.name, messageId: 'guard', data: { name: variable.name } });
          }
        }
      },
    };
  },
};
