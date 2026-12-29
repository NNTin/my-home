const DOCS = 'docs/security.md';

const stringOf = (node) =>
  node.type === 'Literal' && typeof node.value === 'string'
    ? node.value
    : node.type === 'TemplateLiteral' && node.expressions.length === 0
      ? node.quasis[0].value.cooked
      : undefined;

const literals = (check) => ({
  Literal: check,
  TemplateLiteral: check,
});

export const onlyDeclaredPublicPaths = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      call:
        `publicPath( outside the routes of the edge's public paths: a public path is served without a ` +
        `sign-in and to any origin. Serve the route as signed-in instead; a new public path is the owner's ` +
        `decision, and needs its manifest entry, the edge and the table of ${DOCS}.`,
    },
  },
  create: (context) => ({
    CallExpression(node) {
      if (node.callee.type === 'Identifier' && node.callee.name === 'publicPath')
        context.report({ node: node.callee, messageId: 'call' });
    },
  }),
};

const CORS = /^access-control-allow-/i;

export const noCorsHeader = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      header:
        `"{{ name }}" outside routes/public-path.ts: a CORS header lets another site read the answer. ` +
        `Only a public path answers other origins (${DOCS}).`,
    },
  },
  create: (context) =>
    literals((node) => {
      const name = stringOf(node);
      if (name !== undefined && CORS.test(name))
        context.report({ node, messageId: 'header', data: { name } });
    }),
};

const IDENTITY =
  /^(x-authentik-[a-z-]+|x-forwarded-[a-z-]+|x-real-ip|cf-connecting-ip|x-my-home-actor|forwarded)$/i;

export const identityHeadersInCore = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      header:
        `"{{ name }}" outside apps/api/src/core: who is calling and from where is read in one place. Use ` +
        `resolveActor, signedIn or principalOf (core/actor.ts), or clientIp (core/client-ip.ts).`,
    },
  },
  create: (context) =>
    literals((node) => {
      const name = stringOf(node);
      if (name !== undefined && IDENTITY.test(name))
        context.report({ node, messageId: 'header', data: { name } });
    }),
};

export const noHijack = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      hijack:
        `.hijack() outside the live stream: a hijacked reply skips Fastify's serializer, its response ` +
        `schema and its error handler. Answer with reply.send and a response schema.`,
    },
  },
  create: (context) => ({
    CallExpression(node) {
      const { callee } = node;
      if (
        callee.type === 'MemberExpression' &&
        !callee.computed &&
        callee.property.name === 'hijack'
      )
        context.report({ node: callee.property, messageId: 'hijack' });
    },
  }),
};

const RUNS_CODE = /^(node:)?(child_process|vm|worker_threads)$/;

export const noDynamicCode = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      eval: `{{ what }} runs a string as code: a service never does. Parse the input with its schema instead.`,
      module:
        `"{{ name }}" runs other code or programs: no service of this repository starts one. If a job ` +
        `needs one, it is a separate container with its own network policy.`,
    },
  },
  create: (context) => {
    const module = (node, source) => {
      const name = source && stringOf(source);
      if (name !== undefined && RUNS_CODE.test(name))
        context.report({ node, messageId: 'module', data: { name } });
    };
    return {
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'eval')
          context.report({ node, messageId: 'eval', data: { what: 'eval()' } });
        if (node.callee.type === 'Identifier' && node.callee.name === 'require')
          module(node, node.arguments[0]);
      },
      NewExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'Function')
          context.report({ node, messageId: 'eval', data: { what: 'new Function()' } });
      },
      ImportDeclaration: (node) => module(node, node.source),
      ImportExpression: (node) => module(node, node.source),
      ExportAllDeclaration: (node) => module(node, node.source),
      ExportNamedDeclaration: (node) => node.source && module(node, node.source),
    };
  },
};

const DIRECTIVE = /^\s*eslint-disable(?:-next-line|-line)?(?=\s|$)(.*)$/s;
const HELD = /(?:^|[\s,])security\/([a-z-]+)/;

export const noDisable = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      disable:
        `security/{{ rule }} cannot be disabled: an exception is how a route opens by accident. Do what ` +
        `the rule's message says; if the rule blocks the right code, change its files in ` +
        `tools/eslint/security/index.mjs in the pull request and say why.`,
    },
  },
  create: (context) => ({
    Program() {
      for (const comment of context.sourceCode.getAllComments()) {
        const directive = DIRECTIVE.exec(comment.value);
        if (!directive) continue;
        const held = HELD.exec(directive[1].split(' -- ')[0]);
        if (held)
          context.report({ loc: comment.loc, messageId: 'disable', data: { rule: held[1] } });
      }
    },
  }),
};
