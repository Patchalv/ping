import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In development PORT is the port people open (Vite), and Hono runs on SERVER_PORT.
const serverUrl = `http://localhost:${process.env.SERVER_PORT ?? '3000'}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Maps for Sentry, without a sourceMappingURL comment pointing browsers at them. The image
  // build uploads them and deletes them (Dockerfile), and the server never serves a .map.
  build: { sourcemap: 'hidden' },
  server: {
    port: Number(process.env.PORT ?? '5173'),
    strictPort: true,
    proxy: {
      '/healthz': serverUrl,
      '/api': serverUrl,
    },
  },
});
