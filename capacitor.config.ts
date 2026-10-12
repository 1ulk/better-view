import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Packaging the web app as an Android app.
 *
 * Inside the app, requests to the camera go through Capacitor's native HTTP
 * (no CORS), and <video>/<img> may load the camera's plain-http URLs.
 */
const config: CapacitorConfig = {
  appId: 'app.dashcam.viewer',
  appName: 'Dash Cam',
  webDir: 'dist',
  android: {
    // The camera serves footage over http://192.168.0.1; the app page itself is https://localhost.
    allowMixedContent: true,
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;
