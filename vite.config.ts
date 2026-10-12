import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { cameraProxyPlugin } from './server/cameraProxy';
import { reportSinkPlugin } from './server/reportSink';

/**
 * Web Bluetooth only works on secure pages: https://, or http://localhost.
 * `npm run dev:lan` sets HTTPS=1 to serve over HTTPS with a self-signed
 * certificate, so phones on the local network can use the Bluetooth tab too.
 */
const useHttps = process.env.HTTPS === '1';

export default defineConfig({
  plugins: [react(), cameraProxyPlugin(), reportSinkPlugin(), ...(useHttps ? [basicSsl({ name: 'dashcam-web' })] : [])],
  server: {
    host: useHttps ? '0.0.0.0' : 'localhost',
    port: 5173,
  },
  preview: {
    host: useHttps ? '0.0.0.0' : 'localhost',
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['tests/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts', 'tests/**/*.test.{ts,tsx}'],
  },
});
