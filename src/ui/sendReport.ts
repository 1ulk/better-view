/**
 * Save a text report on the computer running the dev server (see
 * server/reportSink.ts). Handy when the browser is on a phone. Resolves with
 * the file name it was saved under.
 */
export async function sendReport(kind: string, text: string): Promise<string> {
  const response = await fetch(`/reports?kind=${encodeURIComponent(kind)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: text,
  });
  if (!response.ok) throw new Error(`The computer didn't accept the report (HTTP ${response.status})`);
  return ((await response.json()) as { file: string }).file;
}
