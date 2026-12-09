// Takes the screenshots used by the user guide (../images). Run Rigorous with a debug port and the demo project:
//   electron App --remote-debugging-port=9555 --user-data-dir=<empty folder> <full path of docs/screenshots/demo.rigo>
//   node docs/screenshots/capture.mjs [port] [name-filter]
// The demo project needs a MIDI input called "Oxygen 25" and the free Odin2, ChordGenius and BritChannel plugins; see the README here.
//
// Rules every shot follows: no dialog is left open in front of what the picture is meant to show, and a picture of a panel is cropped
// to its content, so there is no empty space under the controls.
import { connect, wait } from './lib.mjs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const port = Number(process.argv[2] || 9555);
const only = process.argv[3];
const out = (n) => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'images', n + '.png');
const c = await connect(port);
const { ev, shot, box, clip, click, clickText, key, mouse, mouseText } = c;

// Engine node ids: the engine numbers nodes itself, so look up the one behind a node on the canvas.
const eid = (id) => ev(`window.__rigorous.nodes().find(n=>n.id===${JSON.stringify(id)}).eid`);
const sendNote = async (id, note, vel) => ev(`engine.call('plugin.sendMidi',{nodeId:${await eid(id)},st:0x90,d1:${note},d2:${vel}})`);
const noteOff = async (id, note) => ev(`engine.call('plugin.sendMidi',{nodeId:${await eid(id)},st:0x80,d1:${note},d2:0})`);

async function closeDialogs() { for (let i = 0; i < 4; i++) { await key('Escape'); await wait(150); } }
async function waitFor(sel, ms = 15000) { for (let t = 0; t < ms; t += 200) { if (await ev(`!!([...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.getBoundingClientRect().width>0))`)) return; await wait(200); } throw new Error('timed out waiting for ' + sel); }
async function menu(top, item) { await clickText(top, '#menubar'); await wait(250); if (item) { await clickText(item, '#menubar'); await waitFor('.modal.on .win'); await wait(500); } }
async function fit() { await ev('window.phFitAll&&window.phFitAll()'); await wait(400); }
// Nothing selected: click empty canvas.
async function deselect() { await mouse('#canvas', { dx: 420, dy: 230 }); await wait(300); }
// A fresh start for each shot: no dialogs, no popup windows, nothing selected, the whole graph in view.
async function reset() { await closeDialogs(); await closePopups(); await fit(); await deselect(); }
async function popupTargets() { return (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === 'page' && !/index\.html$/.test(t.url) && !/Rigorous$/.test(t.title)); }
async function closePopups() { for (const t of await popupTargets()) { try { const w = await connect(port, new RegExp('^' + t.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$')); await w.ev('window.close()').catch(() => {}); w.close(); } catch (e) {} } await wait(300); }
// A popup window (monitor, Performance). `bottomExpr` (optional) is a script giving the page height to keep, to cut off empty space.
async function popupShot(title, file, bottomExpr) {
  const w = await connect(port, title); await w.send('Page.bringToFront'); await wait(400);
  if (bottomExpr) await w.clip(file, { x: 0, y: 0, w: await w.ev('innerWidth'), h: await w.ev(bottomExpr) }); else await w.shot(file, null);
  w.close();
}
// The properties panel, cropped to its content.
async function inspShot(file, maxH = 0) {
  const b = await ev(`(()=>{const i=document.getElementById('insp'),r=i.getBoundingClientRect();let bt=r.top;[...i.children].forEach(c=>{const cr=c.getBoundingClientRect();if(cr.height>0)bt=Math.max(bt,cr.bottom)});return {x:r.left,y:r.top,w:r.width,h:bt-r.top+14}})()`);
  if (maxH) b.h = Math.min(b.h, maxH);
  await clip(file, b);
}
// The top dialog on its own, even when another dialog is open behind it.
async function dialogShot(file) {
  await ev(`(()=>{const w=[...document.querySelectorAll('.modal.on .win')];w.slice(0,-1).forEach(x=>x.style.visibility='hidden')})()`);
  await shot(file, '.modal.on .win', 0);
  await ev(`document.querySelectorAll('.modal .win').forEach(x=>x.style.visibility='')`);
}
async function menuShot(top, file) {
  await clickText(top, '#menubar'); await wait(300);
  const d = await box('.menu.dd');
  await clip(file, { x: 0, y: 0, w: Math.max(d.x + d.w + 16, 260), h: d.y + d.h + 10 });
  await closeDialogs();
}
const selectPlugin = async (id) => { await mouse(`.node[data-id="${id}"] .hd .n`); await wait(600); };

const shots = {
  async window() { await reset(); await selectPlugin('n2'); await shot(out('window')); },
  async 'menu-file'() { await reset(); await menuShot('File', out('menu-file')); },
  async 'menu-view'() { await reset(); await menuShot('View', out('menu-view')); },
  async 'menu-engine'() { await reset(); await menuShot('Engine', out('menu-engine')); },
  async 'menu-help'() { await reset(); await menuShot('Help', out('menu-help')); },
  async toolbar() { await reset(); await shot(out('toolbar'), '.toolbar', 0); },
  async 'plugin-list'() { await reset(); await shot(out('plugin-list'), '.side', 0); },
  async 'audio-settings'() { await reset(); await menu('Engine', 'Audio and MIDI settings...'); await ev(`(()=>{const w=document.querySelector('.modal.on .win');w.style.height='auto'})()`); await wait(300); await shot(out('audio-settings'), '.modal.on .win', 0); await closeDialogs(); },
  async scan() { await reset(); await menu('Engine', 'Scan for plugins...'); await wait(800); await shot(out('scan'), '.modal.on .win', 0); await closeDialogs(); },
  async prefs() { await reset(); await menu('View', 'Preferences...'); await shot(out('preferences'), '.modal.on .win', 0); await closeDialogs(); },
  async 'prefs-scrolled'() { await reset(); await menu('View', 'Preferences...'); await ev(`document.querySelector('.modal.on .dlg-body').scrollTop=99999`); await wait(300); await shot(out('preferences-2'), '.modal.on .win', 0); await closeDialogs(); },

  async wires() {
    await reset();
    await mouse('.wchip[data-c="1"]'); await wait(500);
    await inspShot(out('wire-midi-props'));
    await mouse('.wchip[data-c="3"]'); await wait(500);
    await inspShot(out('wire-audio-props'));
    const b = await box('.wchip.sel');
    await clip(out('wire-chip'), { x: b.x + b.w / 2 - 190, y: b.y + b.h / 2 - 75, w: 380, h: 150 });
  },
  async 'plugin-select'() {
    await reset(); await selectPlugin('n2');
    await inspShot(out('plugin-props'));
    await shot(out('plugin-node'), '.node[data-id="n2"]', 12);
    await shot(out('plugin-node-buttons'), '.node[data-id="n2"]', 12);
  },
  async 'node-device'() { await reset(); await shot(out('device-node'), '.node[data-id="midi:Oxygen 25"]', 12); await shot(out('main-out-node'), '.node[data-id="aout"]', 12); },
  async 'plugin-params'() {
    await reset(); await selectPlugin('n2');
    await mouseText('Parameters', '#insp'); await wait(700);
    await inspShot(out('plugin-params'));
  },
  async triggers() {
    await reset(); await selectPlugin('n1');
    await mouse('#insp .cog'); await wait(800);
    await dialogShot(out('triggers-none'));
    await clickText('Add manually'); await wait(600);
    await dialogShot(out('triggers-added'));
    await clickText('Add trigger'); await wait(700);
    await dialogShot(out('triggers-one'));
    await closeDialogs();
  },
  async 'trigger-list'() { await reset(); await menu('View', 'MIDI triggers...'); await shot(out('trigger-list'), '.modal.on .win', 0); await closeDialogs(); },

  async 'monitor-midi'() {
    await reset();
    // The MIDI monitor listens to the wire from the chord plugin to the synth, which carries the notes the chord plugin makes.
    await mouse('.wchip[data-c="2"]'); await wait(400); await mouse('#wmon'); await wait(1500);
    await sendNote('n1', 60, 90); await wait(500); await noteOff('n1', 60);
    await sendNote('n1', 65, 80); await wait(400); await noteOff('n1', 65);
    await sendNote('n1', 67, 100); await wait(400); await noteOff('n1', 67);
    await wait(800);
    await popupShot(/MIDI monitor/, out('monitor-midi'), "(()=>{const r=[...document.querySelectorAll('.mrow')].pop();return Math.min(innerHeight,r.getBoundingClientRect().bottom+30)})()");
    await closePopups();
  },
  // Needs a graph where the wire from the synth carries sound: see the README (the Rigorous Tone Test plugin is a steady 440 Hz sine).
  async 'monitor-audio'() {
    await reset();
    await mouse('.wchip[data-c="3"]'); await wait(400); await mouse('#wmon'); await wait(12000);
    await popupShot(/Audio monitor/, out('monitor-audio'));
    await closePopups();
  },
  async perf() {
    await reset();
    await ev('window.__rigorous.openPerf()'); await wait(2500);
    await popupShot(/Performance/, out('performance'));
    const w = await connect(port, /Performance/); await w.ev(`(()=>{const t=document.querySelector('.pthr');t.click()})()`); await wait(2500); await w.shot(out('performance-threads'), null); w.close();
    await closePopups();
  },

  async 'list-tabs'() {
    await reset();
    await click('#ptabs [data-t="developer"]'); await wait(500); await shot(out('plugin-list-developer'), '.side', 0, 520);
    await click('#ptabs [data-t="type"]'); await wait(300);
    await ev(`(()=>{const q=document.getElementById('q');q.value='odin';q.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(600);
    const s = await box('.side'), row = await ev(`(()=>{const r=[...document.querySelectorAll('.side *')].filter(e=>e.getBoundingClientRect().width>0&&e.children.length===0&&/^Odin2$/.test(e.textContent.trim())).pop().getBoundingClientRect();return r.bottom})()`);
    await clip(out('plugin-list-search'), { x: s.x, y: s.y, w: s.w, h: row - s.y + 22 });
    await ev(`(()=>{const q=document.getElementById('q');q.value='';q.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(300);
  },
  async tempo() { await reset(); await shot(out('tempo'), '#tempo', 4); },
  async panic() { await reset(); await shot(out('panic'), '#tbPanic', 5); },
  async log() { await reset(); await menu('Help', 'View engine log...'); await ev("[...document.querySelectorAll('.logview + p')].forEach(p=>p.style.display='none')"); await shot(out('log'), '.modal.on .win', 0); await closeDialogs(); },
  // Last: Auto layout moves every node.
  async autolayout() {
    await reset(); await menu('View'); await clickText('Auto layout', '#menubar'); await wait(900); await fit(); await deselect();
    const b = await ev(`(()=>{let l=1e9,t=1e9,r=0,b=0;document.querySelectorAll('#canvas .node').forEach(n=>{const q=n.getBoundingClientRect();if(!q.width)return;l=Math.min(l,q.left);t=Math.min(t,q.top);r=Math.max(r,q.right);b=Math.max(b,q.bottom)});return {x:l-24,y:t-24,w:r-l+48,h:b-t+48}})()`);
    await clip(out('autolayout'), b);
  },
};
for (const [name, fn] of Object.entries(shots)) {
  if (only && !name.includes(only)) continue;
  try { await fn(); } catch (e) { console.error('FAILED', name, e.message); await closeDialogs(); }
}
await closePopups();
c.close();
