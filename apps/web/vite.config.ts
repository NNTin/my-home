/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { propertyReport } from '../../packages/shared/test-fixtures/property';
import { precompressed } from './brotli-plugin';
import { bundleReport } from './bundle-report-plugin';
import { firstView } from './first-view-plugin';
import { cameraSurface } from './camera-surface-plugin';
import { handLandmarker } from './hand-landmarker-plugin';
import { registeredThree } from './mcp-app-plugin';
import { objectModels } from './object-models-plugin';
import { sakuga } from './sakuga-plugin';
import { WEB_THREE } from './src/controls/elements';
import { zodWithoutJsonSchema } from './zod-plugin';

const VIEWER_PACKAGES =
  /[\\/]node_modules[\\/](?:three[\\/]build[\\/]three\.(?:core|module)\.js$|(?:@react-three|three-stdlib|its-fine|react-use-measure|suspend-react|zustand|use-sync-external-store|react-reconciler)[\\/])/;

const PIECE_HELPERS = /[\\/]web[\\/]src[\\/]catalog[\\/][^\\/]+[\\/](?!size\.ts$)[^\\/]+\.ts$/;

const REGISTRY =
  /(?:[\\/]web[\\/]src[\\/]catalog[\\/](?:registry|parts|cabinet|gate|fence)|[\\/]web[\\/]src[\\/]geom[\\/]plan|[\\/]shared[\\/]src[\\/]catalog[\\/]effective)\.ts$/;

const SHARED_IS_PURE = {
  moduleSideEffects: [{ test: /\/packages\/shared\/src\//, sideEffects: false }],
  manualPureFunctions: ['z'],
};

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, '../..', ''), ...process.env };
  return {
    plugins: [
      react(),
      registeredThree(Object.keys(WEB_THREE), 'src/controls/elements.ts'),
      sakuga(),
      cameraSurface(),
      handLandmarker(),
      objectModels(),
      firstView(),
      bundleReport(),
      zodWithoutJsonSchema(),
      precompressed(),
    ],
    resolve: {
      alias: {
        postprocessing: fileURLToPath(
          new URL('./src/beautiful/postprocessing-stub.ts', import.meta.url),
        ),
      },
    },
    worker: {
      format: 'es',
      plugins: () => [zodWithoutJsonSchema({ required: false })],
      rolldownOptions: { treeshake: SHARED_IS_PURE },
    },
    build: {
      chunkSizeWarningLimit: 1700,
      assetsInlineLimit: (file) => (file.endsWith('.webp') ? false : undefined),
      rolldownOptions: {
        treeshake: SHARED_IS_PURE,
        output: {
          codeSplitting: {
            groups: [
              { name: 'vendor', test: /[\\/]node_modules[\\/]/, tags: ['$initial'], priority: 4 },
              { name: 'main', tags: ['$initial'], priority: 3 },
              { name: 'viewer-vendor', test: VIEWER_PACKAGES, priority: 2 },
              {
                name: 'catalog-pieces-helpers',
                test: PIECE_HELPERS,
                priority: 1,
                includeDependenciesRecursively: false,
              },
              {
                name: 'registry',
                test: REGISTRY,
                priority: 0,
                includeDependenciesRecursively: false,
              },
            ],
          },
        },
      },
    },
    server: {
      port: 5173,
      proxy: { '/api': { target: env.API_URL ?? 'http://localhost:3000', changeOrigin: true } },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test-setup.ts'],
      maxWorkers: 2,
      server: { deps: { inline: ['n8ao'] } },
      ...propertyReport(),
    },
  };
});
