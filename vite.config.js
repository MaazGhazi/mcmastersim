import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { port: 5173, host: true },
  // `vite preview` behind a temporary ngrok tunnel, for sharing a test build
  preview: { port: 4173, allowedHosts: ['.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app', '.ngrok.dev'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
