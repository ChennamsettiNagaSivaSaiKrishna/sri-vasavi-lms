import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createRequire } from 'node:module';
import path from 'node:path';

// the face detector's WebAssembly runtime sits in the package's wasm folder, which the package does not export, so it is reached through this alias
const mpWasm = path.join(path.dirname(createRequire(import.meta.url).resolve('@mediapipe/tasks-vision')), 'wasm');

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  resolve: { alias: { '@mp-wasm': mpWasm } },
  optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] }, // the face model ships its own WebAssembly files; let the browser load them as they are
  // the shipped code carries no console output, debugger statements or comments
  esbuild: mode === 'production' ? { drop: ['console', 'debugger'], legalComments: 'none' } : {},
  server: { port: 5173, proxy: { '/api': { target: process.env.VITE_API_TARGET || 'http://localhost:4000', changeOrigin: true } } },
  build: {
    sourcemap: false, // the original source is never published
    target: 'es2020',
    rollupOptions: { output: { manualChunks: { three: ['three'], react: ['react', 'react-dom', 'react-router-dom'] } } },
  },
}));
