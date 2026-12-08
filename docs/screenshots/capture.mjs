// Takes the screenshots used by the user guide (../images). Run Rigorous with a debug port and the demo project:
//   electron App --remote-debugging-port=9555 --user-data-dir=<empty folder> docs/screenshots/demo.rigo
//   node docs/screenshots/capture.mjs [port] [name-filter]
// The demo project needs a MIDI input called "Oxygen 25" and the free Odin2, ChordGenius and BritChannel plugins; see the README here.
import { connect, wait } from './lib.mjs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const port = Number(process.argv[2] || 9555);
const only = process.argv[3];
const out = (n) => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'images', n + '.png');
const c = await connect(port);
const sendNote = (eid, note, vel) => ev(`engine.call('plugin.sendMidi',{nodeId:${eid},st:0x90,d1:${note},d2:${vel}})`);
const noteOff = (eid, note) => ev(`engine.call('plugin.sendMidi',{nodeId:${eid},st:0x80,d1:${note},d2:0})`);
async function windowShot(title, file, sel) { const w = await connect(port, title); await w.send('Page.bringToFront'); await wait(300); await w.shot(file, sel, 0); w.close(); }
const { ev, shot, click, clickText, key, mouse, mouseText } = c;

async function closeDialogs() { for (let i = 0; i < 4; i++) { await key('Escape'); await wait(150); } }
async function waitFor(sel, ms = 15000) { for (let t = 0; t < ms; t += 200) { if (await ev(`!!([...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.getBoundingClientRect().width>0))`)) return; await wait(200); } throw new Error('timed out waiting for ' + sel); }
async function menu(top, item) { await clickText(top, '#menubar'); await wait(250); if (item) { await clickText(item, '#menubar'); await waitFor('.modal.on .win'); await wait(400); } }

const shots = {
  async window() { await ev('window.phFitAll&&window.phFitAll()'); await wait(400); await shot(out('window')); },
  async menubar() { await clickText('File', '#menubar'); await wait(300); await shot(out('menu-file'), ['#menubar', '.menu.dd']); await closeDialogs(); },
  async 'menu-help'() { await clickText('Help', '#menubar'); await wait(300); await shot(out('menu-help'), ['#menubar', '.menu.dd']); await closeDialogs(); },
  async toolbar() { await shot(out('toolbar'), '.toolbar'); },
  async 'plugin-list'() { await shot(out('plugin-list'), '.side'); },
  async 'audio-settings'() { await menu('Engine', 'Audio and MIDI settings...'); await shot(out('audio-settings'), '.modal.on .win'); await closeDialogs(); },
  async scan() { await menu('Engine', 'Scan for plugins...'); await wait(2500); await shot(out('scan'), '.modal.on .win'); await closeDialogs(); },
  async prefs() { await menu('View', 'Preferences...'); await shot(out('preferences'), '.modal.on .win'); await closeDialogs(); },

  async 'wire-select'() {
    await ev('window.phFitAll&&window.phFitAll()'); await wait(300);
    await mouse('.wchip[data-c="1"]'); await wait(500);
    await shot(out('wire-midi-props'), '#insp');
    await shot(out('wire-chip'), '.wchip.sel', 90);
    await mouse('.wchip[data-c="3"]'); await wait(500);
    await shot(out('wire-audio-props'), '#insp');
  },
  async 'plugin-select'() {
    await mouse('.node[data-id="n2"] .hd .n'); await wait(600);
    await shot(out('plugin-props'), '#insp');
    await shot(out('plugin-node'), '.node[data-id="n2"]', 12);
    await shot(out('plugin-node-buttons'), '.node[data-id="n2"] .hd', 6);
  },
  async 'node-device'() { await shot(out('device-node'), '.node[data-id="midi:Oxygen 25"]', 12); await shot(out('main-out-node'), '.node[data-id="aout"]', 12); },

  async 'plugin-params'() {
    await mouse('.node[data-id="n2"] .hd .n'); await wait(500);
    await mouseText('Parameters', '#insp'); await wait(600);
    await shot(out('plugin-params'), '#insp', 0, 760);
  },
  async triggers() {
    await mouse('.node[data-id="n1"] .hd .n'); await wait(500);
    await mouse('#insp .cog'); await wait(700);
    await shot(out('triggers-none'), '.modal.on .win'); 
    await clickText('Add manually'); await wait(500);
    await shot(out('triggers-added'), '.modal.on .win');
    await clickText('Add trigger'); await wait(600);
    await shot(out('triggers-one'), '.modal.on .win');
    await closeDialogs();
  },

  async monitors() {
    await ev('window.phFitAll&&window.phFitAll()'); await wait(300);
    await mouse('.wchip[data-c="2"]'); await wait(400); await mouse('#wmon'); await wait(1500);
    // A MIDI monitor only fills when a real controller plays, so it is not captured here (docs/images/canvas2.png shows one).
    await wait(300); await ev(`window.__closeMon=1`);
    await mouse('.wchip[data-c="3"]'); await wait(400); await mouse('#wmon'); await wait(1500);
    await sendNote(3, 55, 40); await sendNote(3, 62, 40); await wait(2200);
    await windowShot(/Audio monitor/, out('monitor-audio'));
    await noteOff(3, 55); await noteOff(3, 62);
  },
  async perf() { await menu('View', 'Performance...').catch(() => {}); await wait(2500); await windowShot(/Performance/, out('performance')); },

  async 'menu-view'() { await clickText('View', '#menubar'); await wait(300); await shot(out('menu-view'), ['#menubar', '.menu.dd'], 6); await closeDialogs(); },
  async 'menu-engine'() { await clickText('Engine', '#menubar'); await wait(300); await shot(out('menu-engine'), ['#menubar', '.menu.dd'], 6); await closeDialogs(); },
  async 'trigger-list'() { await menu('View', 'MIDI triggers...'); await shot(out('trigger-list'), '.modal.on .win'); await closeDialogs(); },
  async 'list-tabs'() {
    await click('#ptabs [data-t="developer"]'); await wait(500); await shot(out('plugin-list-developer'), '.side', 0, 520);
    await click('#ptabs [data-t="type"]'); await wait(300);
    await ev(`(()=>{const q=document.getElementById('q');q.value='odin';q.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(500);
    await shot(out('plugin-list-search'), '.side', 0, 330);
    await ev(`(()=>{const q=document.getElementById('q');q.value='';q.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(300);
  },
  async 'prefs-scrolled'() { await menu('View', 'Preferences...'); await ev(`document.querySelector('.modal.on .dlg-body').scrollTop=99999`); await wait(300); await shot(out('preferences-2'), '.modal.on .win'); await closeDialogs(); },
  async tempo() { await shot(out('tempo'), '#tempo', 14); },
  async panic() { await shot(out('panic'), '#tbPanic', 14); },
  async autolayout() { await menu('View'); await clickText('Auto layout', '#menubar'); await wait(900); await ev('window.phFitAll&&window.phFitAll()'); await wait(500); await shot(out('autolayout'), '#canvas', 0); },
  async about() { await menu('Help', 'About Rigorous'); await shot(out('about'), '.modal.on .win'); await closeDialogs(); },
  async log() { await menu('Help', 'View engine log...'); await ev("[...document.querySelectorAll('.logview + p')].forEach(p=>p.style.display='none')"); await shot(out('log'), '.modal.on .win'); await closeDialogs(); },
};
for (const [name, fn] of Object.entries(shots)) {
  if (only && !name.includes(only)) continue;
  try { await fn(); } catch (e) { console.error('FAILED', name, e.message); await closeDialogs(); }
}
c.close();
