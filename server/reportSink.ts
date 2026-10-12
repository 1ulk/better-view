/**
 * Lets a phone hand a text report (e.g. a Bluetooth explorer dump) to the
 * computer running the dev server:
 *
 *     POST /reports   body: plain text   →   reports/<timestamp>-<kind>.txt
 *
 * Reports are capped in size and written under fixed names, so nothing a
 * client sends can choose where the file goes.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Connect, Plugin } from 'vite';

const MAX_REPORT_BYTES = 1_000_000;

export interface ReportSinkOptions {
  directory: string;
  /** Injectable for tests. */
  now?: () => Date;
}

/** "bluetooth explorer!" → "bluetooth-explorer"; anything odd becomes "report". */
export function safeKind(kind: string | null): string {
  const cleaned = (kind ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return cleaned || 'report';
}

export function createReportSink({ directory, now = () => new Date() }: ReportSinkOptions): Connect.NextHandleFunction {
  return (req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST' }).end();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_REPORT_BYTES) {
        res.writeHead(413).end('Report too large');
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', async () => {
      if (res.writableEnded) return;
      const kind = safeKind(new URL(req.url ?? '/', 'http://localhost').searchParams.get('kind'));
      const stamp = now().toISOString().replace(/[:.]/g, '-');
      const file = path.join(directory, `${stamp}-${kind}.txt`);
      try {
        await fs.mkdir(directory, { recursive: true });
        await fs.writeFile(file, Buffer.concat(chunks));
        console.log(`[reports] saved ${path.relative(process.cwd(), file)}`);
        res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ file: path.basename(file) }));
      } catch (error) {
        res.writeHead(500).end((error as Error).message);
      }
    });
  };
}

/** Vite plugin: accept reports in both `vite` (dev) and `vite preview`. */
export function reportSinkPlugin(directory = path.resolve('reports')): Plugin {
  const sink = createReportSink({ directory });
  return {
    name: 'dashcam-report-sink',
    configureServer(server) {
      server.middlewares.use('/reports', sink);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/reports', sink);
    },
  };
}
