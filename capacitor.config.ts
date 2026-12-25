import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Packaging the web app as an Android app.
 *
 * Inside the app, requests to the camera go through Capacitor's native HTTP
 * (no CORS). The app page itself is served over http://localhost so that
 * <video>/<img> may load the camera's plain-http footage (an https page would
 * block it as mixed content).
 */
const config: CapacitorConfig = {
  appId: 'app.betterview.dash',
  appName: 'Better View Dash',
  webDir: 'dist',
  server: {
    androidScheme: 'http',
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;
