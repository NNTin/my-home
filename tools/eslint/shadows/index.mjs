import { noModelCaster } from './no-model-caster.mjs';

export const shadows = {
  rules: { 'no-model-caster': noModelCaster },
};

const ALONE_ON_ITS_PAGE = ['apps/web/src/piece-page/PetPreview.tsx'];

export const SHADOWS_BLOCKS = [
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: ['apps/web/src/scene/shadowProxies.ts', ...ALONE_ON_ITS_PAGE],
    plugins: { shadows },
    rules: { 'shadows/no-model-caster': 'error' },
  },
];
