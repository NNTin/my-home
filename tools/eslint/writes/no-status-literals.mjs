import { FAILURES_MODULE } from './modules.mjs';

const MEANING = {
  404: `gone(message), notFound(kind, id) or found(value, kind, id), and ...fails.gone in a response schema`,
  409: `conflict(message, { currentVersion, conflicts }), and ...fails.conflict in a response schema`,
  412: `conflict(message, { currentVersion, conflicts }): a stale version is a 409 here, there is no 412`,
};

export const noStatusLiterals = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      status:
        `{{ status }} outside ${FAILURES_MODULE}: a failure written by hand has a body of its own, and the ` +
        `page reads its kind from the body. Throw {{ use }} (${FAILURES_MODULE}).`,
    },
  },
  create: (context) => ({
    Literal(node) {
      if (typeof node.value !== 'number' || !(node.value in MEANING)) return;
      context.report({
        node,
        messageId: 'status',
        data: { status: String(node.value), use: MEANING[node.value] },
      });
    },
  }),
};
