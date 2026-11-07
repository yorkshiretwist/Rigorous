// Starts the packaged (or unpacked) app with a DevTools port, waits for the window to draw, and checks the UI is there.
// Usage: node tests/app-smoke.mjs <path to the app executable> [screenshot.png]   (on Linux run it under xvfb-run)
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const [exe, shot] = process.argv.slice(2);
const port = 9444;
const app = spawn(exe, ['--remote-debugging-port=' + port, '--no-sandbox'], { stdio: 'inherit' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let page;
for (let i = 0; i < 60 && !page; i++) {
  await wait(1000);
  try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch { /* not up yet */ }
}
if (!page) { console.error('FAIL: the app window never appeared'); app.kill(); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });

await wait(4000);
const r = await send('Runtime.evaluate', {
  expression: "JSON.stringify({menus:document.querySelectorAll('#menubar .mtop').length,say:document.getElementById('say').textContent,audio:document.getElementById('audtxt').textContent,title:document.title})",
  returnByValue: true,
});
const info = JSON.parse(r.result.result.value);
console.log(info);
if (shot) {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(shot, Buffer.from(s.result.data, 'base64'));
}
ws.close();
app.kill();
const ok = info.menus === 4 && !/Starting/.test(info.say);
console.log(ok ? 'PASS: the window drew and the engine answered' : 'FAIL');
process.exit(ok ? 0 : 1);
