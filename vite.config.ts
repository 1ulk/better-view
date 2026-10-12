import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { cameraProxyPlugin } from './server/cameraProxy';

export default defineConfig({
  plugins: [react(), cameraProxyPlugin()],
  server: {
    // Web Bluetooth only works in a secure context; localhost counts as one.
    host: 'localhost',
    port: 5173,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['tests/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts', 'tests/**/*.test.{ts,tsx}'],
  },
});
