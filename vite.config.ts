import path from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@foliate-js': path.resolve(__dirname, 'src/libs/foliate-js'),
      '@pdfjs': path.resolve(__dirname, 'src/libs/foliate-js/vendor/pdfjs'),
    },
  },
  optimizeDeps: {
    exclude: ['@pdfjs/pdf.min.mjs', '@pdfjs/pdf.mjs'],
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ['**/src-tauri/**', '**/folio-data/**', '**/.e2e-data/**'],
    },
  },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
