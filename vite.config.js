import { defineConfig } from 'vite';

// Every build gets an id; the game polls /version.json and offers a reload when a newer build is live.
const BUILD = String(Date.now());

export default defineConfig({
  base: './',
  server: { port: 5173, host: true },
  // `vite preview` behind a temporary ngrok tunnel, for sharing a test build
  preview: { port: 4173, allowedHosts: ['.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app', '.ngrok.dev'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  define: { __BUILD__: JSON.stringify(BUILD) },
  plugins: [
    {
      name: 'version-file',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD }) });
      },
    },
  ],
});
