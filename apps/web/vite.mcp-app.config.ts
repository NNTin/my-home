import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { inlinedTextures, viewerFile } from './mcp-app-plugin';

export default defineConfig({
  plugins: [inlinedTextures(), react(), viewerFile()],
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
    },
  },
});
