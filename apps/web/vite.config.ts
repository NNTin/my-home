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
import { objectModels } from './object-models-plugin';
import { sakuga } from './sakuga-plugin';

const VIEWER_PACKAGES =
  /[\\/]node_modules[\\/](?:three[\\/]build[\\/]three\.(?:core|module)\.js$|(?:@react-three|three-stdlib|its-fine|react-use-measure|suspend-react|zustand|use-sync-external-store|react-reconciler)[\\/])/;

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, '../..', ''), ...process.env };
  return {
    plugins: [
      react(),
      sakuga(),
      cameraSurface(),
      handLandmarker(),
      objectModels(),
      firstView(),
      bundleReport(),
      precompressed(),
    ],
    resolve: {
      alias: {
        postprocessing: fileURLToPath(
          new URL('./src/beautiful/postprocessing-stub.ts', import.meta.url),
        ),
      },
    },
    worker: { format: 'es' },
    build: {
      chunkSizeWarningLimit: 1700,
      assetsInlineLimit: (file) => (file.endsWith('.webp') ? false : undefined),
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'vendor', test: /[\\/]node_modules[\\/]/, tags: ['$initial'], priority: 4 },
              { name: 'main', tags: ['$initial'], priority: 3 },
              { name: 'viewer-vendor', test: VIEWER_PACKAGES, priority: 2 },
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
      ...propertyReport(),
    },
  };
});
