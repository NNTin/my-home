import { API_MODULE, SAVE_MODULE } from './modules.mjs';

const API_SOURCE = /(^|\/)api$/;
const SAVE_SOURCE = /(^|\/)save$/;
const READ_METHODS = new Set([
  'list',
  'get',
  'history',
  'usage',
  'whoami',
  'poseHistory',
  'requests',
  'trash',
  'imageUrl',
  'thumbnailUrl',
  'textureUrl',
]);
const READ_FUNCTIONS = new Set(['fetchHomes', 'fetchHome', 'failureOf']);
const API_OBJECT = /^(api|client)$|Api$/;

const USE =
  `Hand it to the save path (${SAVE_MODULE}): const { saved, failure } = await attempt(() => {{ call }}) ` +
  `for one write from a button, draftQueue({ save }) for a draft that changes while it is saved, ` +
  `saveLoop({ next }) with work({ run, changed, refused }) for a queue of changes. The save path says ` +
  `what the failure means (offline: retried; conflict, gone: reload; refused: keep the draft, show the reason).`;

const objectName = (node) => {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression' && !node.computed) return node.property.name;
  return undefined;
};

const methodOfFetch = (node) => {
  const init = node.arguments[1];
  if (!init) return undefined;
  if (init.type !== 'ObjectExpression') return 'a method that is not known here';
  const method = init.properties.find(
    (p) => p.type === 'Property' && !p.computed && (p.key.name ?? p.key.value) === 'method',
  );
  if (!method) return undefined;
  const value = method.value.type === 'Literal' ? String(method.value.value).toUpperCase() : '?';
  return value === 'GET' || value === 'HEAD' ? undefined : value;
};

export const onlyInSavePath = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      write:
        `{{ call }} writes outside the save path: a component that saves by itself decides by itself what a ` +
        `failed write means, and each one was wrong in its own way. ${USE}`,
      fetch:
        `fetch with {{ method }} outside ${API_MODULE}: a write the api module does not know has no ` +
        `response schema and no failure kind. Add the method to ${API_MODULE} and call it through the save ` +
        `path (${SAVE_MODULE}): attempt(() => …). The page never writes a whole home: it writes the row ` +
        `that changed (homeSettingsApi.put, placementsApi.update).`,
    },
  },
  create: (context) => {
    const api = new Set();
    const save = new Set();
    const inSavePath = (node) => {
      for (let child = node, parent = node.parent; parent; child = parent, parent = parent.parent) {
        if (
          parent.type === 'CallExpression' &&
          parent.callee !== child &&
          parent.callee.type === 'Identifier' &&
          save.has(parent.callee.name)
        ) {
          return true;
        }
      }
      return false;
    };
    return {
      ImportDeclaration(node) {
        if (node.importKind === 'type' || typeof node.source.value !== 'string') return;
        const names = API_SOURCE.test(node.source.value)
          ? api
          : SAVE_SOURCE.test(node.source.value)
            ? save
            : undefined;
        if (!names) return;
        for (const specifier of node.specifiers) {
          if (specifier.importKind !== 'type') names.add(specifier.local.name);
        }
      },
      CallExpression(node) {
        const { callee } = node;
        if (callee.type === 'Identifier' && callee.name === 'fetch') {
          const method = methodOfFetch(node);
          if (method) context.report({ node, messageId: 'fetch', data: { method } });
          return;
        }
        let call;
        if (callee.type === 'Identifier') {
          if (api.has(callee.name) && !READ_FUNCTIONS.has(callee.name)) call = `${callee.name}(…)`;
        } else if (callee.type === 'MemberExpression' && !callee.computed) {
          const object = objectName(callee.object);
          const method = callee.property.name;
          if (object && (api.has(object) || API_OBJECT.test(object)) && !READ_METHODS.has(method)) {
            call = `${object}.${method}(…)`;
          }
        }
        if (call && !inSavePath(node)) context.report({ node, messageId: 'write', data: { call } });
      },
    };
  },
};
