// Small helpers for driving the Rigorous window over the Chrome DevTools protocol and saving cropped screenshots.
import { writeFileSync } from 'node:fs';

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function connect(port, titleMatch) {
  const pages = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === 'page');
  const page = titleMatch ? pages.find((p) => titleMatch.test(p.title)) : pages.find((p) => /index\.html$/.test(p.url));
  if (!page) throw new Error('no page matching ' + titleMatch);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
    return r.result?.result?.value;
  };
  // Saves a PNG. `sel` is a CSS selector (or an array of them: the shot covers all of them); `pad` is extra margin in CSS pixels.
  const shot = async (file, sel, pad = 8, maxH = 0) => {
    let clip;
    if (sel) {
      const sels = [].concat(sel);
      const r = await ev(`(()=>{let b=null;for(const s of ${JSON.stringify(sels)}){const e=[...document.querySelectorAll(s)].filter(x=>x.getBoundingClientRect().width>0).pop();if(!e)throw new Error('no element '+s);const r=e.getBoundingClientRect();b=b?{l:Math.min(b.l,r.left),t:Math.min(b.t,r.top),r:Math.max(b.r,r.right),b:Math.max(b.b,r.bottom)}:{l:r.left,t:r.top,r:r.right,b:r.bottom}}return b})()`);
      const x = Math.max(0, r.l - pad), y = Math.max(0, r.t - pad);
      clip = { x, y, width: r.r - r.l + 2 * pad, height: maxH ? Math.min(maxH, r.b - r.t + 2 * pad) : r.b - r.t + 2 * pad, scale: 1 };
    }
    const s = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) });
    writeFileSync(file, Buffer.from(s.result.data, 'base64'));
    console.log('saved', file);
  };
  // The box (CSS pixels) of the last visible element matching `sel`.
  const box = (sel) => ev(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].filter(x=>x.getBoundingClientRect().width>0).pop();if(!e)throw new Error('no element '+${JSON.stringify(sel)});const r=e.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()`);
  // Saves a PNG of an exact box {x, y, w, h} in CSS pixels.
  const clip = async (file, b) => {
    const x = Math.max(0, b.x), y = Math.max(0, b.y);
    const s = await send('Page.captureScreenshot', { format: 'png', clip: { x, y, width: b.w - (x - b.x), height: b.h - (y - b.y), scale: 1 } });
    writeFileSync(file, Buffer.from(s.result.data, 'base64'));
    console.log('saved', file);
  };
  // Clicks the first visible element whose own text is exactly `text`, inside `root`.
  const clickText = (text, root = 'body') => ev(`(()=>{const R=document.querySelector(${JSON.stringify(root)});const all=[...R.querySelectorAll('button,span,div,li,a,label,u,b')].filter(e=>e.getClientRects().length&&e.textContent.trim()===${JSON.stringify(text)});if(!all.length)throw new Error('no text '+${JSON.stringify(text)});const e=all[all.length-1];e.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));e.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));e.click();return true})()`);
  const click = (sel) => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)throw new Error('no element '+${JSON.stringify(sel)});e.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));e.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));e.click();return true})()`);
  // A real mouse click (or double click / right click) at the centre of an element, optionally nudged by dx, dy.
  const mouse = async (sel, { button = 'left', count = 1, dx = 0, dy = 0 } = {}) => {
    const r = await ev(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].filter(x=>x.getBoundingClientRect().width>0)[0];if(!e)throw new Error('no element '+${JSON.stringify(sel)});const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()`);
    const x = r.x + dx, y = r.y + dy;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    for (let i = 1; i <= count; i++) {
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: i, buttons: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: i });
    }
  };
  // A real mouse click on the smallest visible element in `root` whose text contains `text` (case-insensitive).
  const mouseText = async (text, root = 'body', opts = {}) => {
    const tag = 'data-mt' + Date.now();
    await ev(`(()=>{const R=document.querySelector(${JSON.stringify(root)});const t=${JSON.stringify(text.toLowerCase())};const c=[...R.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().width>0&&e.textContent.trim().toLowerCase().includes(t));if(!c.length)throw new Error('no text '+t);c.sort((a,b)=>a.textContent.length-b.textContent.length);c[0].setAttribute('${tag}','1')})()`);
    await mouse(`[${tag}]`, opts);
    await ev(`document.querySelector('[${tag}]')?.removeAttribute('${tag}')`);
  };
  const key = (k) => send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k }).then(() => send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k }));
  return { send, ev, shot, box, clip, click, clickText, key, mouse, mouseText, close: () => ws.close() };
}
