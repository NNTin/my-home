import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { shaderFiles } from '../../../apps/web/src/scene/shaders.ts';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const REGISTRY = 'apps/web/src/scene/shaders.ts';
const REGISTERED = new Set(shaderFiles());

const MATERIALS = new Set(['ShaderMaterial', 'RawShaderMaterial']);
const HOOKS = new Set(['onBeforeCompile', 'customProgramCacheKey']);
const SOURCES = new Set(['fragmentShader', 'vertexShader']);
const ELEMENTS = new Set(['shaderMaterial', 'rawShaderMaterial']);

const nameOf = (node) => {
  if (!node) return undefined;
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression' && !node.computed) return node.property.name;
  return undefined;
};

const keyOf = (node) => {
  if (node.type !== 'MemberExpression' && node.type !== 'Property') return undefined;
  const key = node.type === 'Property' ? node.key : node.property;
  if (key.type === 'Identifier' && !node.computed) return key.name;
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value;
  return undefined;
};

const isChunk = (node) => nameOf(node) === 'ShaderChunk';

export const registeredFile = (filename) =>
  REGISTERED.has(path.relative(ROOT, filename).split(path.sep).join('/'));

export const registered = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      unregistered:
        '{{ what }} outside the registry of shaders: name this file in ' +
        `${REGISTRY} with the warm-up step that compiles its programs, so that no frame waits for it.`,
    },
  },
  create(context) {
    if (registeredFile(context.filename)) return {};
    const report = (node, what) =>
      context.report({ node, messageId: 'unregistered', data: { what } });
    return {
      NewExpression(node) {
        const name = nameOf(node.callee);
        if (MATERIALS.has(name)) report(node, `new ${name}`);
      },
      'ClassDeclaration, ClassExpression'(node) {
        const name = nameOf(node.superClass);
        if (MATERIALS.has(name)) report(node, `A class that extends ${name}`);
      },
      AssignmentExpression(node) {
        const { left } = node;
        if (left.type !== 'MemberExpression') return;
        if (isChunk(left.object)) return report(node, 'A write to ShaderChunk');
        const key = keyOf(left);
        if (HOOKS.has(key) || SOURCES.has(key)) report(node, `An assignment to ${key}`);
      },
      Property(node) {
        const key = keyOf(node);
        if (node.parent.type === 'ObjectExpression' && HOOKS.has(key))
          report(node, `A material's ${key}`);
      },
      CallExpression(node) {
        const { callee } = node;
        if (nameOf(callee) === 'createProgram' && callee.type === 'MemberExpression')
          return report(node, 'A WebGL program');
        if (nameOf(callee) === 'assign' && isChunk(node.arguments[0]))
          report(node, 'A write to ShaderChunk');
      },
      JSXOpeningElement(node) {
        if (node.name.type === 'JSXIdentifier' && ELEMENTS.has(node.name.name))
          report(node, `<${node.name.name}>`);
      },
    };
  },
};
