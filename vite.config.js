import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In development the client talks to the game server on port 3001 through this proxy.
// In production the server serves the built client itself.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/socket.io': { target: 'http://localhost:3001', ws: true },
    },
  },
})
