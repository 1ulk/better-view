/**
 * Download a small file from the camera as bytes (Android app only), over the
 * app's native HTTP: the WebView's own fetch can't read the camera's replies
 * (no CORS headers).
 */
import { CapacitorHttp } from '@capacitor/core';

export async function fetchBytes(url: string): Promise<Uint8Array> {
  const response = await CapacitorHttp.request({ url, method: 'GET', responseType: 'arraybuffer', readTimeout: 30_000 });
  if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status} for ${url}`);
  // Binary bodies arrive base64-encoded, possibly with line breaks.
  const base64 = String(response.data).replace(/\s/g, '');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}
