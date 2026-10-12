// @vitest-environment node
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCameraProxy, isPrivateHost, parseProxyPath } from './cameraProxy';

describe('isPrivateHost', () => {
  it.each(['192.168.0.1', '192.168.1.1:80', '10.0.0.7', '172.20.1.1', '169.254.3.4', 'dashcam.local'])('allows %s', (host) => {
    expect(isPrivateHost(host)).toBe(true);
  });

  it.each(['8.8.8.8', '172.32.0.1', 'garmin.com', '127.0.0.1', '192.168.0', 'localhost'])('refuses %s', (host) => {
    expect(isPrivateHost(host)).toBe(false);
  });
});

describe('parseProxyPath', () => {
  it('splits host and path', () => {
    expect(parseProxyPath('/192.168.0.1:80/DCIM/a.MP4?x=1')).toEqual({ host: '192.168.0.1:80', path: '/DCIM/a.MP4?x=1' });
    expect(parseProxyPath('/192.168.0.1')).toEqual({ host: '192.168.0.1', path: '/' });
    expect(parseProxyPath('')).toBeUndefined();
  });
});

describe('camera proxy', () => {
  let camera: http.Server;
  let proxy: http.Server;
  let cameraHost: string;
  let proxyUrl: string;

  beforeAll(async () => {
    // A stand-in camera that echoes what it received.
    camera = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        if (req.url?.startsWith('/DCIM/')) {
          res.writeHead(206, { 'content-type': 'video/mp4', 'content-range': 'bytes 0-3/10', 'x-secret': 'no' });
          res.end('abcd');
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ result: 1, method: req.method, path: req.url, body: JSON.parse(body || '{}'), range: req.headers.range }));
      });
    });
    await new Promise<void>((resolve) => camera.listen(0, '127.0.0.1', resolve));
    cameraHost = `127.0.0.1:${(camera.address() as AddressInfo).port}`;

    const middleware = createCameraProxy({
      isAllowedHost: (host) => host === cameraHost,
      discover: async () => [{ name: 'Dash Cam', address: '192.168.1.20', port: 80 }],
    });
    proxy = http.createServer((req, res) => {
      req.url = req.url!.replace(/^\/camera/, ''); // what Vite's mount does
      middleware(req, res, () => undefined);
    });
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
    proxyUrl = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}/camera`;
  });

  afterAll(() => {
    camera.close();
    proxy.close();
  });

  it('forwards VIRB commands and returns the reply', async () => {
    const response = await fetch(`${proxyUrl}/${cameraHost}/virb`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ command: 'deviceInfo' }),
    });
    expect(await response.json()).toMatchObject({ method: 'POST', path: '/virb', body: { command: 'deviceInfo' } });
  });

  it('passes byte ranges through for video seeking, and only safe headers back', async () => {
    const response = await fetch(`${proxyUrl}/${cameraHost}/DCIM/GRMN0001.MP4`, { headers: { range: 'bytes=0-3' } });
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 0-3/10');
    expect(response.headers.get('x-secret')).toBeNull();
    expect(await response.text()).toBe('abcd');
  });

  it('refuses hosts outside the allow list', async () => {
    const response = await fetch(`${proxyUrl}/example.com/virb`);
    expect(response.status).toBe(403);
  });

  it('reports cameras that are switched off', async () => {
    const offline = createCameraProxy({ isAllowedHost: () => true });
    const server = http.createServer((req, res) => {
      req.url = '/127.0.0.1:1/virb';
      offline(req, res, () => undefined);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    expect(response.status).toBe(502);
    expect((await response.json()).error).toMatch(/Can't reach the camera/);
    server.close();
  });

  it('serves mDNS discovery results', async () => {
    const response = await fetch(`${proxyUrl}/discover`);
    expect(await response.json()).toEqual({ cameras: [{ name: 'Dash Cam', address: '192.168.1.20', port: 80 }] });
  });
});
