/**
 * A tiny reverse proxy, mounted by Vite at /camera, so the web page can reach
 * a dash cam on the local network.
 *
 * Browsers won't let a page read responses from the camera directly (it sends
 * no CORS headers), so the page asks us instead:
 *
 *     POST /camera/192.168.0.1/virb          → POST http://192.168.0.1/virb
 *     GET  /camera/192.168.0.1:80/DCIM/x.MP4 → GET  http://192.168.0.1:80/DCIM/x.MP4
 *     GET  /camera/discover                  → cameras found over mDNS, as JSON
 *
 * Only private-network addresses are proxied, so this can't be used to reach
 * the wider internet.
 */
import http from 'node:http';
import type { Connect, Plugin } from 'vite';
import { discoverCameras, type DiscoveredCamera } from './mdns';

const UPSTREAM_TIMEOUT_MS = 15_000;

/** Headers worth passing along: content negotiation and byte ranges for video seeking. */
const FORWARDED_REQUEST_HEADERS = ['content-type', 'content-length', 'range', 'accept'];
const FORWARDED_RESPONSE_HEADERS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified'];

/** True for 10/8, 172.16/12, 192.168/16, 169.254/16 and `*.local`, with an optional port. */
export function isPrivateHost(hostWithPort: string): boolean {
  const host = hostWithPort.replace(/:\d{1,5}$/, '');
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.local$/i.test(host)) return true;
  const octets = host.split('.').map(Number);
  if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) return false;
  const [a, b] = octets as [number, number, number, number];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

/** Split "/192.168.0.1:80/DCIM/a.mp4?x=1" into host and path. */
export function parseProxyPath(url: string): { host: string; path: string } | undefined {
  const match = /^\/([^/?#]+)(\/[^#]*)?$/.exec(url);
  if (!match) return undefined;
  return { host: decodeURIComponent(match[1]!), path: match[2] ?? '/' };
}

export interface CameraProxyOptions {
  discover?: () => Promise<DiscoveredCamera[]>;
  /** Which hosts may be proxied. Defaults to private-network addresses only. */
  isAllowedHost?: (host: string) => boolean;
}

/** Connect-style middleware; `req.url` is relative to the /camera mount point. */
export function createCameraProxy(options: CameraProxyOptions = {}): Connect.NextHandleFunction {
  const discover = options.discover ?? (() => discoverCameras());
  const isAllowedHost = options.isAllowedHost ?? isPrivateHost;

  return (req, res) => {
    if (req.url === '/discover') {
      discover()
        .then((cameras) => sendJson(res, 200, { cameras }))
        .catch((error: Error) => sendJson(res, 500, { error: error.message }));
      return;
    }

    const target = parseProxyPath(req.url ?? '');
    if (!target || !isAllowedHost(target.host)) {
      sendJson(res, 403, { error: 'Only cameras on the local network can be reached' });
      return;
    }

    const [hostname, port] = target.host.split(':');
    const upstream = http.request(
      {
        hostname,
        port: port ? Number(port) : 80,
        path: target.path,
        method: req.method,
        headers: pickHeaders(req.headers, FORWARDED_REQUEST_HEADERS),
        timeout: UPSTREAM_TIMEOUT_MS,
      },
      (cameraResponse) => {
        res.writeHead(cameraResponse.statusCode ?? 502, pickHeaders(cameraResponse.headers, FORWARDED_RESPONSE_HEADERS));
        cameraResponse.pipe(res);
      },
    );
    upstream.on('timeout', () => upstream.destroy(new Error('timeout')));
    upstream.on('error', (error) => {
      if (res.headersSent) return res.destroy();
      const message = error.message === 'timeout' ? 'The camera took too long to answer' : `Can't reach the camera at ${target.host}`;
      sendJson(res, 502, { error: message });
    });
    req.pipe(upstream);
    // Stop downloading from the camera if the browser gives up (e.g. the user closes a video).
    res.on('close', () => upstream.destroy());
  };
}

/** Vite plugin: serve the proxy from both `vite` (dev) and `vite preview`. */
export function cameraProxyPlugin(options?: CameraProxyOptions): Plugin {
  const proxy = createCameraProxy(options);
  return {
    name: 'garmin-camera-proxy',
    configureServer(server) {
      server.middlewares.use('/camera', proxy);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/camera', proxy);
    },
  };
}

function pickHeaders(headers: http.IncomingHttpHeaders, names: string[]): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const name of names) {
    const value = headers[name];
    if (typeof value === 'string') picked[name] = value;
  }
  return picked;
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}
