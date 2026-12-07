/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The browser only ever talks to its own origin: Vite forwards /api to the API on :3000.
// So the HttpOnly session cookie is first-party, no CORS is needed, and the browser's
// Origin header stays http://localhost:5173, which the API's Origin check allows.
const apiProxy = {
  '/api': { target: 'http://localhost:3000' },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // strictPort: stop with an error instead of moving to 5174, whose requests the API's
  // Origin check would refuse (ALLOWED_ORIGINS defaults to http://localhost:5173).
  server: { port: 5173, strictPort: true, proxy: apiProxy },
  preview: { proxy: apiProxy },
  // Frontend tests (npm test): a simulated browser, no real network (src/test/setup.ts).
  test: {
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
})
