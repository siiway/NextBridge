import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    outDir: '../services/webui_assets',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom/client'],
          radix: ['radix-ui'],
          recharts: ['recharts'],
          'config-parsers': ['js-yaml', 'smol-toml'],
          'code-editor': [
            '@codemirror/view',
            '@codemirror/state',
            '@codemirror/commands',
            '@codemirror/language',
            '@codemirror/search',
            '@codemirror/autocomplete',
            '@codemirror/lint',
          ],
          shiki: [
            '@shikijs/core',
            '@shikijs/engine-javascript',
            '@shikijs/langs/json',
            '@shikijs/langs/yaml',
            '@shikijs/langs/toml',
            '@shikijs/themes/github-light-default',
            '@shikijs/themes/github-dark-default',
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/_nextbridge': {
        target: 'http://127.0.0.1:9080',
        changeOrigin: false,
      },
    },
  },
});
