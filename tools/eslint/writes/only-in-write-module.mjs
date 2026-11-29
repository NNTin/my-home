import { WRITE_MODULE } from './modules.mjs';

const USE = {
  transaction:
    `atomically(db, async (tx) => { … }), or snapshot(db, …) for a read at one point in time; ` +
    `a versioned row is written with versionedWrite(db, { table, row, expected, within, absent, change, record })`,
  lock: `lockRows(tx, table, where); versionedWrite locks the row it writes`,
  conflict:
    `insertIfAbsent(tx, table, values), which returns the rows it inserted; the first write of a versioned ` +
    `row is versionedWrite with absent: 'first write', and the loser of two first writes gets the typed conflict`,
};

export const onlyInWriteModule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      transaction:
        `.transaction( outside ${WRITE_MODULE}: each store that opened its own transaction handled ` +
        `versions and conflicts in its own way. Use ${USE.transaction}.`,
      lock:
        `.for('{{ strength }}') outside ${WRITE_MODULE}: a lock taken by hand locks nothing when the row ` +
        `is not there yet, and two first writes both insert. Use ${USE.lock}.`,
      conflict:
        `.{{ method }}( outside ${WRITE_MODULE}: a conflict clause written by hand is the step that was ` +
        `forgotten before. Use ${USE.conflict}.`,
    },
  },
  create: (context) => ({
    CallExpression(node) {
      const { callee } = node;
      if (callee.type !== 'MemberExpression' || callee.computed) return;
      const method = callee.property.name;
      if (method === 'transaction') {
        context.report({ node: callee.property, messageId: 'transaction' });
      } else if (method === 'for' && typeof node.arguments[0]?.value === 'string') {
        context.report({
          node: callee.property,
          messageId: 'lock',
          data: { strength: node.arguments[0].value },
        });
      } else if (method === 'onConflictDoNothing' || method === 'onConflictDoUpdate') {
        context.report({ node: callee.property, messageId: 'conflict', data: { method } });
      }
    },
  }),
};
