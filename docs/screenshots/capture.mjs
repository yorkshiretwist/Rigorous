// Takes the screenshots used by the user guide (../images). Run Rigorous with a debug port and the demo project:
//   electron --inspect=9556 App --remote-debugging-port=9555 --user-data-dir=<empty folder> <full path of docs/screenshots/demo.rigo>
//   node docs/screenshots/capture.mjs [port] [name-filter]
// The demo project needs a MIDI input called "Oxygen 25" and the free Odin2, ChordGenius and BritChannel plugins; see the README here.
//
// Rules every shot follows: no dialog is left open in front of what the picture is meant to show, and a picture of a panel is cropped
// to its content, so there is no empty space under the controls.
import { connect, wait } from './lib.mjs';
import { rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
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
// ---------- plugin tags
const typeIn = (sel, text) => ev(`(()=>{const q=document.querySelector(${JSON.stringify(sel)});q.value=${JSON.stringify(text)};q.dispatchEvent(new Event('input',{bubbles:true}))})()`);
// The row of a plugin in the list, marked so that it can be clicked. Found by its exact name.
const row = async (name) => { await ev(`(()=>{document.querySelectorAll('[data-shot]').forEach(e=>e.removeAttribute('data-shot'));const l=[...document.querySelectorAll('#plist li[data-k]')].find(l=>l.querySelector('.nm').textContent===${JSON.stringify(name)});if(!l)throw new Error('not in the list: '+${JSON.stringify(name)});l.dataset.shot=1;l.scrollIntoView({block:'start'});document.getElementById('plist').scrollTop-=110})()`); return '[data-shot]'; };
const editTags = async (name) => { await click(await row(name) + ' .tagbtn'); await waitFor('.tagpop'); await wait(200); };
const closePop = async () => { await key('Escape'); await wait(200); };
// The plugin pane and the small window beside it, down to the end of the small window. The graph behind it is hidden, and a long list is made shorter.
async function popShot(file) {
  await ev("document.getElementById('stage').style.visibility='hidden';document.querySelector('.tagopts').style.maxHeight='190px'");
  const s = await box('.side'), p = await box('.tagpop');
  await clip(file, { x: 0, y: s.y, w: p.x + p.w + 12, h: p.y + p.h + 14 - s.y });
  await ev("document.getElementById('stage').style.visibility=''");
}
// Real paths have the name of whoever takes the pictures in them.
const DIR = 'C:\\Rigorous';
const hidePath = () => ev(`(()=>{const n=document.querySelector('.twnote'),f=document.getElementById('pf_tagFolder');if(n)n.textContent=n.textContent.replace(/saved in .*/,'saved in '+${JSON.stringify(DIR + '\\plugin-tags.json')});if(f)f.value=${JSON.stringify(DIR)}})()`);
// Answers the next file dialog, through the debug port of the main process (one above the page's).
async function answerDialog(file) {
  const ws = new WebSocket((await (await fetch(`http://127.0.0.1:${port + 1}/json`)).json())[0].webSocketDebuggerUrl);
  await new Promise((ok) => (ws.onopen = ok));
  const r = new Promise((ok) => (ws.onmessage = (e) => ok(JSON.parse(e.data))));
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { includeCommandLineAPI: true, expression: `require('electron').dialog.showOpenDialog=async()=>({canceled:false,filePaths:[${JSON.stringify(file)}]});1` } }));
  const m = await r; ws.close();
  if (m.error || m.result.exceptionDetails) throw new Error('could not answer the file dialog');
}

const selectPlugin = async (id) => { await mouse(`.node[data-id="${id}"] .hd .n`); await wait(600); };

const shots = {
  async window() { await reset(); await selectPlugin('n2'); await shot(out('window')); },
  async 'menu-file'() { await reset(); await menuShot('File', out('menu-file')); },
  async 'menu-view'() { await reset(); await menuShot('View', out('menu-view')); },
  async 'menu-engine'() { await reset(); await menuShot('Engine', out('menu-engine')); },
  async 'menu-help'() { await reset(); await menuShot('Help', out('menu-help')); },
  async toolbar() { await reset(); await shot(out('toolbar'), '.toolbar', 0); },
  async 'plugin-list'() { await reset(); await click('#ptabs [data-t="tag"]'); await wait(300); await shot(out('plugin-list'), '.side', 0); },
  async 'audio-settings'() { await reset(); await menu('Engine', 'Audio and MIDI settings...'); await ev(`(()=>{const w=document.querySelector('.modal.on .win');w.style.height='auto'})()`); await wait(300); await shot(out('audio-settings'), '.modal.on .win', 0); await closeDialogs(); },
  async scan() { await reset(); await menu('Engine', 'Scan for plugins...'); await wait(800); await shot(out('scan'), '.modal.on .win', 0); await closeDialogs(); },
  async prefs() { await reset(); await menu('View', 'Preferences...'); await hidePath(); await shot(out('preferences'), '.modal.on .win', 0); await closeDialogs(); },
  async 'prefs-scrolled'() { await reset(); await menu('View', 'Preferences...'); await ev(`document.querySelector('.modal.on .dlg-body').scrollTop=99999`); await hidePath(); await wait(300); await shot(out('preferences-2'), '.modal.on .win', 0); await closeDialogs(); },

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
    await click('#ptabs [data-t="tag"]'); await wait(300);
    await ev(`(()=>{const q=document.getElementById('q');q.value='odin';q.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(600);
    const s = await box('.side'), row = await ev(`(()=>{const r=[...document.querySelectorAll('.side *')].filter(e=>e.getBoundingClientRect().width>0&&e.children.length===0&&/^Odin2$/.test(e.textContent.trim())).pop().getBoundingClientRect();return r.bottom})()`);
    await clip(out('plugin-list-search'), { x: s.x, y: s.y, w: s.w, h: row - s.y + 22 });
    await ev(`(()=>{const q=document.getElementById('q');q.value='';q.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(300);
  },
  // These change tags, which are saved in the folder given with --user-data-dir. They need Odin2, ChordGenius and BritChannel.
  async 'tag-filter'() {
    await reset(); await click('#ptabs [data-t="tag"]'); await wait(300);
    await click('#addTag'); await waitFor('.tagpop');
    await clickText('Synth', '.tagpop'); await wait(300);
    await popShot(out('tag-filter'));
    await closePop(); await click('#tagchips .tagf'); await wait(200);
  },
  async 'tag-edit'() {
    await reset(); await click('#ptabs [data-t="tag"]'); await wait(300);
    await editTags('Odin2');
    await typeIn('.tagpop>input', 'Live rig'); await key('Enter'); await wait(500);
    await popShot(out('tag-edit')); await closePop();
    // several at once: the first is clicked, the others are added with Ctrl
    await typeIn('#q', 'synth'); await wait(300);
    await row('Odin2');
    const rows = await ev("(()=>{const l=[...document.querySelectorAll('#plist li[data-k]')],i=l.findIndex(x=>x.dataset.shot);return l.slice(i-1,i+2).map(l=>l.dataset.k)})()");
    for (const [i, k] of rows.entries()) await ev(`[...document.querySelectorAll('#plist li[data-k]')].find(l=>l.dataset.k===${JSON.stringify(k)}).dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:${i > 0}}))`);
    await click('#plist li.picked .tagbtn'); await waitFor('.tagpop'); await wait(200);
    await popShot(out('tag-edit-several')); await closePop(); await typeIn('#q', ''); await wait(200);
  },
  // A made-up OwlPlug export with labels for a few of the plugins in the list.
  async 'tag-import'() {
    await reset(); await click('#ptabs [data-t="tag"]'); await wait(300);
    const ps = await ev("[...new Map([...document.querySelectorAll('#plist li[data-k]')].map(l=>[l.dataset.k,l])).values()].filter(l=>/^vst3/.test(l.dataset.k)).map(l=>{const t=l.title.split('\\n');return {name:l.querySelector('.nm').textContent,vendor:(t[0].split(' \u2014 ')[1]||''),path:t[t.length-1]}})");
    const labels = [['Live rig', 'Favorite'], ['Ambient'], ['Live rig'], ['Ambient', 'Favorite'], ['Trial'], ['Live rig'], ['Ambient'], ['Lo-fi']];
    const list = labels.map((l, i) => { const p = i % 2 ? ps[ps.length - 1 - i * 3] : ps[i * 3];  // from both ends, because the plugins with no tag come last
      return { name: p.name, path: p.path.replace(/\\/g, '/'), format: 'VST3', components: [{ name: p.name, manufacturerName: p.vendor }], footprint: { labels: l.map((name) => ({ name })) } }; });
    const file = path.join(os.tmpdir(), 'rigorous-demo-owlplug-' + process.pid + '.json');
    writeFileSync(file, JSON.stringify(list));
    try {
      await answerDialog(file);
      await menu('View', 'Plugin tags...'); await clickText('Import from OwlPlug...'); await wait(400);
      await clickText('Choose file...'); await waitFor('.titags'); await wait(300);
      await dialogShot(out('tag-import'));
      // the Plugin tags window, now that there are some tags to show
      await ev("[...document.querySelectorAll('.modal.on')].pop().querySelector('.foot').lastChild.click()"); await wait(700);
      await ev("(()=>{const s=document.querySelector('.tagscroll'),r=[...s.querySelectorAll('tbody tr')].find(r=>r.firstChild.textContent==='Live rig');s.scrollTop+=r.getBoundingClientRect().top-s.getBoundingClientRect().top-190;r.querySelector('.acts').classList.add('on');document.activeElement.blur();document.querySelector('.twsay').hidden=true})()");
      await hidePath(); await wait(200); await shot(out('tag-window'), '.modal.on .win', 0);
    } finally { rmSync(file, { force: true }); await closeDialogs(); }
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
