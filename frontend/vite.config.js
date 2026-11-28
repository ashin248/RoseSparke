import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const PROXY_TARGET = process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:5858'

const sharedServerConfig = {
  host: true,
  port: 8956,
  allowedHosts: true,
  cors: true,
  headers: {
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  },
  proxy: {
    '/api': {
      target: PROXY_TARGET,
      changeOrigin: true,
      secure: false,
    },
    '/uploads': {
      target: PROXY_TARGET,
      changeOrigin: true,
      secure: false,
    },
    '/socket.io': {
      target: PROXY_TARGET,
      ws: true,
      changeOrigin: true,
    },
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('react') || id.includes('react-dom') || id.includes('react-router-dom')) {
              return 'vendor-react';
            }
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('socket.io-client')) {
              return 'vendor-socket';
            }
            return 'vendor-libs';
          }
        },
      },
    },
  },
  server: { ...sharedServerConfig },
  preview: { ...sharedServerConfig },
})
