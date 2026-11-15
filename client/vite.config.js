import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // the shipped code carries no console output, debugger statements or comments
  esbuild: mode === 'production' ? { drop: ['console', 'debugger'], legalComments: 'none' } : {},
  server: { port: 5173, proxy: { '/api': { target: process.env.VITE_API_TARGET || 'http://localhost:4000', changeOrigin: true } } },
  build: {
    sourcemap: false, // the original source is never published
    target: 'es2020',
    rollupOptions: { output: { manualChunks: { three: ['three'], react: ['react', 'react-dom', 'react-router-dom'] } } },
  },
}));
