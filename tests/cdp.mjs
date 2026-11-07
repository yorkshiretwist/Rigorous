// Drives the running Electron app over the Chrome DevTools Protocol (start the app with --remote-debugging-port=9222).
// Usage: node tests/cdp.mjs eval "<js expression>"   |   node tests/cdp.mjs shot out.png
import { writeFileSync } from 'node:fs';

const port = process.env.CDP_PORT || 9222;
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page');
if (!page) { console.error('no page target'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });

const [cmd, arg, ...rest] = process.argv.slice(2);
const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });
if (cmd === 'eval') {
  const r = await send('Runtime.evaluate', { expression: arg, awaitPromise: true, returnByValue: true });
  console.log(JSON.stringify(r.result.result.value ?? r.result.exceptionDetails ?? r.result, null, 1));
} else if (cmd === 'drag') {
  const [x1, y1, x2, y2] = [arg, ...rest].map(Number);
  await mouse('mouseMoved', x1, y1, { buttons: 0 });
  await mouse('mousePressed', x1, y1);
  for (let i = 1; i <= 12; i++) await mouse('mouseMoved', x1 + (x2 - x1) * i / 12, y1 + (y2 - y1) * i / 12);
  await mouse('mouseReleased', x2, y2);
  console.log('dragged');
} else if (cmd === 'click') {
  const [x, y] = [arg, ...rest].map(Number);
  await mouse('mouseMoved', x, y, { buttons: 0 });
  await mouse('mousePressed', x, y);
  await mouse('mouseReleased', x, y);
  console.log('clicked');
} else if (cmd === 'shot') {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(arg, Buffer.from(r.result.data, 'base64'));
  console.log('saved', arg);
}
ws.close();
process.exit(0);
