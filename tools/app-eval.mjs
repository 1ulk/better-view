// Run JavaScript inside the Android app's WebView, for debugging on a phone.
//
//   adb forward tcp:9333 localabstract:webview_devtools_remote_$(adb shell pidof app.betterview.dash)
//   node tools/app-eval.mjs "document.title"
//
// Needs a debug build (the WebView is only inspectable there). Promises are awaited.
const [expression, port = '9333'] = process.argv.slice(2);
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((target) => target.type === 'page');
if (!page) throw new Error('No page to inspect: is the app open, and is this a debug build?');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.onopen = resolve;
  socket.onerror = reject;
});
socket.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id !== 1) return;
  const { result, exceptionDetails } = message.result ?? {};
  console.log(exceptionDetails ? `Exception: ${JSON.stringify(exceptionDetails)}` : (result?.value ?? JSON.stringify(result)));
  socket.close();
};
socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
