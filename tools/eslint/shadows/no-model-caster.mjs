import { dirname, resolve } from 'node:path';

const MODEL_MODULE = /\/apps\/web\/src\/models\/(load|piece-load|instance)(\.tsx?)?$/;
const LOADERS = /\/loaders\/GLTFLoader(\.js)?$/;

const PROXY = 'apps/web/src/scene/shadowProxies.ts';

const loadsModels = (source, file) =>
  LOADERS.test(source) ||
  (source.startsWith('.') &&
    MODEL_MODULE.test(resolve(dirname(file), source).replaceAll('\\', '/')));

const usesGltf = (node) =>
  node.source.value === '@react-three/drei' &&
  node.specifiers.some((s) => s.type === 'ImportSpecifier' && s.imported.name === 'useGLTF');

const isFalse = (node) => node?.type === 'Literal' && node.value === false;

const castShadowOf = (node) =>
  node.type === 'MemberExpression' &&
  (node.computed
    ? node.property.type === 'Literal' && node.property.value === 'castShadow'
    : node.property.name === 'castShadow');

export const noModelCaster = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      caster:
        `castShadow set to something but false in a file that loads models: a model's mesh ` +
        `(the cats have 18,672 triangles) would draw all of them into every shadow map. Leave it ` +
        `false; a piece casts by a low-poly copy, its module's \`shadow\` (${PROXY}).`,
    },
  },
  create(context) {
    const file = context.filename.replaceAll('\\', '/');
    const found = [];
    let models = false;
    return {
      ImportDeclaration(node) {
        if (loadsModels(String(node.source.value), file) || usesGltf(node)) models = true;
      },
      AssignmentExpression(node) {
        if (castShadowOf(node.left) && !isFalse(node.right)) found.push(node.left);
      },
      JSXAttribute(node) {
        const element = node.parent;
        if (node.name.name !== 'castShadow' || element.name?.name !== 'primitive') return;
        if (!isFalse(node.value?.expression)) found.push(node);
      },
      'Program:exit'() {
        if (!models) return;
        for (const node of found) context.report({ node, messageId: 'caster' });
      },
    };
  },
};
