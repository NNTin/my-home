import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { inlinedTextures, registeredThree, viewerFile } from './mcp-app-plugin';
import { zodWithoutJsonSchema } from './zod-plugin';

export default defineConfig({
  plugins: [inlinedTextures(), react(), registeredThree(), zodWithoutJsonSchema(), viewerFile()],
  publicDir: false,
  build: {
    outDir: 'mcp-app/dist',
    emptyOutDir: true,
    modulePreload: false,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 4000,
    rolldownOptions: {
      input: 'mcp-app.html',
      output: { codeSplitting: false },
      treeshake: {
        moduleSideEffects: [{ test: /\/packages\/shared\/src\//, sideEffects: false }],
        manualPureFunctions: ['z'],
      },
    },
  },
});
