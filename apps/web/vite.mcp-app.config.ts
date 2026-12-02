import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { tintsOnly, viewerFile } from './mcp-app-plugin';

export default defineConfig({
  plugins: [tintsOnly(), react(), viewerFile()],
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
