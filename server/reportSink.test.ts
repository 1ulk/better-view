// @vitest-environment node
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createReportSink, safeKind } from './reportSink';

describe('safeKind', () => {
  it('keeps simple names and neutralises everything else', () => {
    expect(safeKind('bluetooth')).toBe('bluetooth');
    expect(safeKind('../../etc/passwd')).toBe('etc-passwd');
    expect(safeKind('')).toBe('report');
    expect(safeKind(null)).toBe('report');
  });
});

describe('report sink', () => {
  let directory: string;
  let server: http.Server;
  let url: string;

  beforeAll(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'reports-'));
    const sink = createReportSink({ directory, now: () => new Date('2026-10-12T21:30:00.000Z') });
    server = http.createServer((req, res) => {
      req.url = req.url!.replace(/^\/reports/, '') || '/';
      sink(req, res, () => undefined);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/reports`;
  });

  afterAll(async () => {
    server.close();
    await fs.rm(directory, { recursive: true, force: true });
  });

  it('saves the posted text under a timestamped name', async () => {
    const response = await fetch(`${url}?kind=bluetooth`, { method: 'POST', body: 'Device: Dash Cam Mini 2' });
    expect(response.status).toBe(201);
    const { file } = await response.json();
    expect(file).toBe('2026-10-12T21-30-00-000Z-bluetooth.txt');
    expect(await fs.readFile(path.join(directory, file), 'utf8')).toBe('Device: Dash Cam Mini 2');
  });

  it('only accepts POST', async () => {
    expect((await fetch(url)).status).toBe(405);
  });

  it('refuses oversized reports', async () => {
    const response = await fetch(url, { method: 'POST', body: 'x'.repeat(1_100_000) }).catch(() => undefined);
    // Either a 413 or a reset connection is acceptable; nothing must be written.
    if (response) expect(response.status).toBe(413);
    const files = await fs.readdir(directory);
    expect(files.every((name) => !name.endsWith('-report.txt'))).toBe(true);
  });
});
