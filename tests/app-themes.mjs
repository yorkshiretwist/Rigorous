// The creative themes in the running app: start-up, changing theme, the separate windows, the accessibility settings, and the way back to Dark.
// Uses its own settings folder, and never opens an audio device or scans your plugin folders.
// node tests/app-themes.mjs <app executable, or Electron> [App folder, with Electron]   (on Linux under xvfb-run)
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { connect, wait } from '../docs/screenshots/lib.mjs';

const [exe, ...rest] = process.argv.slice(2);
const appDir = rest[0] && existsSync(path.join(rest[0], 'package.json')) ? path.resolve(rest.shift()) : null;
const port = 9449;
const dir = mkdtempSync(path.join(os.tmpdir(), 'rigorous-themes-'));
const file = path.join(dir, 'settings.json');
const saved = () => JSON.parse(readFileSync(file, 'utf8'));
const quiet = { scanned: true, autoStartAudio: false, removedDefaults: ['C:\\Program Files\\Common Files\\VST3', 'C:\\Program Files\\Common Files\\CLAP'] };

async function run(settings, fn) {
  if (settings) writeFileSync(file, JSON.stringify({ ...quiet, ...settings }));
  const app = spawn(exe, [...(appDir ? [appDir] : []), '--remote-debugging-port=' + port, '--user-data-dir=' + dir, '--no-sandbox'],
    { stdio: 'ignore', detached: process.platform !== 'win32', env: { ...process.env, RIGOROUS_DATA_DIR: dir } });
  const exited = new Promise((r) => app.on('exit', r));
  let c;
  try {
    for (let i = 0; i < 80 && !c; i++) { await wait(250); try { c = await connect(port); } catch { /* not up yet */ } }
    assert.ok(c, 'the app window never appeared');
    for (let i = 0; i < 100 && !(await c.ev("/^Ready/.test((document.getElementById('msgtext')||{}).textContent)")); i++) await wait(100);
    await fn(c);
  } finally {
    if (c) c.close();
    try { if (process.platform === 'win32') app.kill(); else process.kill(-app.pid, 'SIGKILL'); } catch { /* already gone */ }
    await Promise.race([exited, wait(5000)]);
    await wait(500);
  }
}
const look = (c) => c.ev("(()=>{const d=document.documentElement.dataset,l=document.getElementById('themecss');return {theme:d.theme,skin:d.skin||'',css:l?l.href.split('/').slice(-2).join('/'):'',bg:getComputedStyle(document.documentElement).getPropertyValue('--bg')}})()");
const DARK = { theme: 'dark', skin: '', css: '', bg: '#101216' };
const SPACE = { theme: 'dark', skin: 'deep-space', css: 'deep-space/theme.css', bg: '#06070f' };
const set = (c, t) => c.ev(`window.__rigorous.setTheme('${t}')`);
const css = (c, text) => c.ev(`(()=>{const s=document.createElement('style');s.id='x';s.textContent=${JSON.stringify(text)};document.head.append(s)})()`);
const escape = async (c, modifiers = 3) => { for (const type of ['rawKeyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68, modifiers }); };
const settle = async (f, want) => { let v; for (let i = 0; i < 40; i++) { v = await f(); try { assert.deepEqual(v, want); return; } catch { await wait(50); } } assert.deepEqual(v, want); };

try {
  await run({}, async (c) => {
    assert.deepEqual(await look(c), DARK);
    assert.equal(saved().windowBg, '#101216');
    await escape(c);
    assert.deepEqual(await look(c), DARK);
    await set(c, 'light');
    assert.equal((await look(c)).bg, '#d3d8e0');
    await escape(c);
    assert.equal((await look(c)).theme, 'light', 'Ctrl+Alt+D is only for creative themes');
    await set(c, 'no-such-theme');
    assert.deepEqual(await look(c), DARK, 'an unknown theme is Dark');
    console.log('ok: Dark and Light load no theme');

    await c.ev('void window.__rigorous.openPerf()');
    let p;
    for (let i = 0; i < 40 && !p; i++) { await wait(100); try { p = await connect(port, /^Performance$/); } catch { /* not up yet */ } }
    assert.ok(p, 'the Performance window never appeared');
    await settle(() => look(p), DARK);
    await set(c, 'deep-space');
    assert.deepEqual(await look(c), SPACE);
    await settle(() => look(p), SPACE);
    const fonts = "document.fonts.load('16px \"Exo 2\"').then(f=>f.length>0&&f.every(x=>x.status==='loaded'))";
    assert.equal(await c.ev(fonts), true, 'the font loads');
    assert.equal(await p.ev(fonts), true, 'the font loads in a separate window');
    assert.equal(await c.ev("(async()=>{const u=getComputedStyle(document.getElementById('canvas')).backgroundImage.match(/url\\(\"(.+?)\"/)[1],i=new Image();i.src=u;await i.decode();return i.naturalWidth>1000})()"), true, 'the picture loads');
    assert.equal(saved().windowBg, '#06070f');
    console.log('ok: a theme applies in the main window and in one that is already open');

    // quickly there and back: the last one chosen wins
    await c.ev("(()=>{const r=window.__rigorous;r.setTheme('dark');r.setTheme('deep-space');r.setTheme('dark')})()");
    await wait(400);
    assert.deepEqual(await look(c), DARK);
    await settle(() => look(p), DARK);
    await c.ev("(()=>{const r=window.__rigorous;r.setTheme('deep-space');r.setTheme('light');r.setTheme('deep-space')})()");
    await settle(() => look(c), SPACE);
    await settle(() => look(p), SPACE);
    assert.equal(await c.ev("document.querySelectorAll('link[href*=\"theme.css\"]').length"), 1);
    console.log('ok: changing theme quickly');

    await escape(p);
    await settle(() => look(c), DARK);
    await settle(() => look(p), DARK);
    p.close();
    await set(c, 'deep-space');
    await css(c, '*{display:none!important;pointer-events:none!important}');
    await escape(c, 11);  // with Shift
    await c.ev("document.getElementById('x').remove()");
    assert.deepEqual(await look(c), DARK);
    assert.equal(saved().theme, 'dark');
    assert.equal(await c.ev("document.getElementById('msgtext').textContent"), 'Theme changed to Dark');
    console.log('ok: Ctrl+Alt+D, also from a separate window and with everything hidden');

    await set(c, 'deep-space');
    await c.ev('void window.__rigorous.openPrefs()');
    const box = "(()=>{const s=document.getElementById('pf_theme');return [s.value,[...s.options].map(o=>o.text).join()]})()";
    assert.deepEqual(await c.ev(box), ['deep-space', 'Dark,Light,Follow the system,Deep space']);
    await escape(c);
    assert.equal((await c.ev(box))[0], 'dark');
    console.log('ok: Preferences shows the theme in use');
  });

  // unlocking: five clicks on the logo in the About window
  const groups = (id) => `(()=>{const s=document.getElementById('${id}');return [...s.children].map(o=>o.tagName==='OPTGROUP'?o.label+': '+o.children.length:o.text).join()})()`;
  const LOCKED = 'Dark,Light,Follow the system', OPEN = LOCKED + ',Hidden themes: 12';
  const close = (c) => c.ev("[...document.querySelectorAll('.modal.on .foot button')].find(b=>b.textContent==='Close').click()");
  const about = async (c) => {
    await c.ev("[...document.querySelectorAll('.mtop')].find(e=>e.textContent.trim()==='Help').click()");
    await c.ev("[...document.querySelectorAll('.menu [role=menuitem]')].find(e=>e.textContent==='About Rigorous').click()");
    await settle(() => c.ev("!!document.getElementById('abLogo')"), true);
    assert.equal(await c.ev("getComputedStyle(document.querySelector('#abLogo svg')).cursor"), 'pointer');
  };
  const prefs = async (c, want) => { await c.ev('void window.__rigorous.openPrefs()'); assert.equal(await c.ev(groups('pf_theme')), want); };
  const at = (c, id) => c.ev(`(()=>{const r=document.getElementById('${id}').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  const says = (c) => c.ev("[document.getElementById('abSay').textContent,document.getElementById('abPick').hidden]");
  await run({}, async (c) => {
    await prefs(c, LOCKED);
    await close(c);
    await about(c);
    assert.deepEqual(await says(c), ['', true]);
    await c.ev("for(let i=0;i<4;i++)document.getElementById('abLogo').click()");
    assert.deepEqual(await says(c), ['One more...', true]);
    await close(c);
    await about(c);
    const p = await at(c, 'abLogo');
    const click = async () => { for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1 }); };
    await click();
    assert.deepEqual(await says(c), ['Hm?', true], 'the count starts again when the window is opened again');
    assert.equal(saved().themesUnlocked, undefined);
    for (let i = 0; i < 3; i++) await click();
    await c.ev("document.getElementById('abLogo').focus()");
    for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined });
    assert.deepEqual(await says(c), ['Hidden themes unlocked. They are in View > Preferences too.', false]);
    assert.equal(await c.ev(groups('ab_theme')), OPEN);
    assert.equal(saved().themesUnlocked, true);
    assert.deepEqual(await look(c), DARK, 'unlocking does not change the theme');
    await c.ev("(()=>{const s=document.getElementById('ab_theme');s.value='deep-space';s.dispatchEvent(new Event('change'))})()");
    await settle(() => look(c), SPACE);
    await escape(c);
    assert.equal(await c.ev("document.getElementById('ab_theme').value"), 'dark');
    await close(c);
    console.log('ok: five clicks on the logo unlock the themes');
  });
  await run(null, async (c) => {
    await prefs(c, OPEN);
    await c.ev("(()=>{const s=document.getElementById('pf_theme');s.value='deep-space';s.dispatchEvent(new Event('change'))})()");
    await settle(() => look(c), SPACE);
    assert.equal(saved().theme, 'deep-space');
    await c.ev("[...document.querySelectorAll('.modal.on .foot button')].find(b=>b.textContent==='Reset all preferences').click()");
    await settle(() => c.ev("(document.getElementById('pf_theme')||{}).value"), 'dark');
    await settle(() => look(c), DARK);
    assert.equal(await c.ev(groups('pf_theme')), OPEN);
    assert.equal(saved().themesUnlocked, true);
    console.log('ok: still unlocked after a restart, and after resetting the preferences');
  });

  // the user's own themes
  const mine = path.join(dir, 'My themes'), HELP = path.join(mine, 'How to make a theme.txt');
  mkdirSync(mine);
  const press = (c, id) => c.ev(`document.getElementById('${id}').click()`);
  const row = "(()=>{const g=(i)=>document.getElementById(i);return {dir:g('ctDir').value,acts:!g('ctActs').hidden,copy:!g('ctCopy').disabled,warn:g('ctWarn').textContent,note:g('ctNote').textContent,theme:g('pf_theme').value}})()";
  const noted = (c, text) => settle(async () => (await c.ev(row)).note.includes(text), true);
  const skin = (c) => c.ev("document.documentElement.dataset.skin||''");
  const colour = (c, v) => c.ev(`getComputedStyle(document.documentElement).getPropertyValue('${v}').trim()`);
  await run({ themesUnlocked: true }, async (c) => {
    await prefs(c, OPEN);
    assert.deepEqual([(await c.ev(row)).dir, (await c.ev(row)).acts], ['', false]);
    await c.ev(`window.__rigorous.setThemeFolder(${JSON.stringify(mine)})`);
    let r = await c.ev(row);
    assert.deepEqual([r.dir, r.acts, r.copy, r.warn], [mine, true, false, ''], 'Dark cannot be copied');
    assert.match(r.note, /How to make a theme.*Found 0 themes/);
    assert.ok(existsSync(HELP));
    assert.equal(saved().themeFolder, mine);
    await set(c, 'forest');
    await press(c, 'ctCopy');
    await noted(c, '"Forest copy" is now in this folder');
    assert.equal(await skin(c), 'custom:Forest copy');
    assert.equal(await c.ev(groups('pf_theme')), OPEN + ',Custom themes: 1');
    assert.equal(await c.ev("document.getElementById('pf_theme').value"), 'custom:Forest copy');
    assert.equal(await c.ev("document.fonts.load('16px Fondamento').then(f=>f.length>0&&f.every(x=>x.status==='loaded'))"), true, 'a font from the folder loads');
    const wide = "(async()=>{const u=getComputedStyle(document.getElementById('canvas')).backgroundImage.match(/url\\(\"(.+?)\"/)[1],i=new Image();i.src=u;await i.decode();return [u.split(':')[0],i.naturalWidth]})()";
    assert.deepEqual(await c.ev(wide), ['rigorous-theme', 2000], 'a picture from the folder loads');
    console.log('ok: choosing a folder, and copying a built-in theme to it');

    // an edit shows after Reload: a colour, and a picture that keeps its name; also in a separate window
    await c.ev('void window.__rigorous.openPerf()');
    let p;
    for (let i = 0; i < 40 && !p; i++) { await wait(100); try { p = await connect(port, /^Performance$/); } catch { /* not up yet */ } }
    assert.ok(p, 'the Performance window never appeared');
    await settle(() => skin(p), 'custom:Forest copy');
    const made = path.join(mine, 'Forest copy'), sheet = path.join(made, 'theme.css');
    writeFileSync(sheet, readFileSync(sheet, 'utf8') + '\n:root[data-skin]{--bg:#123456}');
    cpSync(path.join(made, 'bark.webp'), path.join(made, 'forest.webp'));
    await press(c, 'ctLoad');
    await settle(() => colour(c, '--bg'), '#123456');
    await settle(() => colour(p, '--bg'), '#123456');
    assert.deepEqual(await c.ev(wide), ['rigorous-theme', 1000]);
    p.close();
    await press(c, 'ctCopy');
    await noted(c, '"Forest copy 2"');
    console.log('ok: Reload shows an edit, also in a separate window');

    // what a theme must not be able to do
    const evil = path.join(mine, 'evil');
    mkdirSync(evil);
    writeFileSync(path.join(evil, 'theme.json'), '{"name":"<b>Evil","base":"dark"}');
    writeFileSync(path.join(evil, 'x.js'), 'window.owned=1');
    writeFileSync(path.join(evil, 'x.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>window.owned=1</script></svg>');
    const rules = ':root[data-skin]{--bg:#111111}:root[data-skin] .canvas{background:url(http://127.0.0.1:9/a.png),url(x.svg)}:root[data-skin] .side{background:url(../../settings.json)}:root[data-skin] body *{opacity:0!important;pointer-events:none!important}';
    writeFileSync(path.join(evil, 'theme.css'), '@import url(http://127.0.0.1:9/a.css);' + rules);
    mkdirSync(path.join(mine, 'torn'));
    writeFileSync(path.join(mine, 'torn', 'theme.json'), '{"name":');
    writeFileSync(path.join(mine, 'torn', 'theme.css'), '');
    await c.ev("(()=>{window.broke=[];document.addEventListener('securitypolicyviolation',e=>window.broke.push(e.effectiveDirective+' '+e.blockedURI))})()");
    await press(c, 'ctLoad');
    await settle(async () => /"torn" is left out: theme.json has a mistake/.test((await c.ev(row)).warn), true);
    assert.ok(await c.ev("[...document.querySelectorAll('#pf_theme option')].some(o=>o.text==='<b>Evil')"));
    await set(c, 'custom:evil');
    assert.deepEqual(await look(c), DARK, 'a stylesheet from the internet');
    assert.match(await c.ev("document.getElementById('msgtext').textContent"), /Evil.*could not be loaded.*only use files in its own folder/);
    writeFileSync(path.join(evil, 'theme.css'), rules);
    await press(c, 'ctLoad');
    await settle(() => skin(c), 'custom:evil');
    await c.ev("(()=>{const s=document.createElement('script');s.src='rigorous-theme://custom/1/evil/x.js';document.head.append(s)})()");
    await c.ev("fetch('rigorous-theme://custom/1/evil/theme.css').then(()=>window.broke.push('fetched'),()=>0)");
    await wait(400);
    const broke = await c.ev('window.broke');
    for (const want of [/^style-src-elem http:\/\/127/, /^img-src http:\/\/127/, /^script-src-elem rigorous-theme/, /^connect-src/]) assert.ok(broke.some((b) => want.test(b)), want + ' in ' + broke);
    assert.ok(!broke.includes('fetched'));
    assert.equal(await c.ev('window.owned'), undefined);
    assert.equal(await skin(c), 'custom:evil');
    await escape(c);
    assert.deepEqual(await look(c), DARK);
    console.log('ok: a custom theme cannot run scripts or reach the internet, and Ctrl+Alt+D gets out of it');

    await c.ev("document.getElementById('ctHelp').click()");
    await settle(() => c.ev("(document.querySelector('.logview')||{textContent:''}).textContent.startsWith('HOW TO MAKE A THEME')"), true);
    await close(c);
    await set(c, 'custom:Forest copy');
  });
  // after a restart; then with the folder away
  await run(null, async (c) => {
    assert.equal(await skin(c), 'custom:Forest copy');
    assert.equal(saved().windowBg, '#123456');
  });
  renameSync(mine, mine + ' away');
  await run(null, async (c) => {
    assert.deepEqual(await look(c), DARK);
    assert.ok((await c.ev("(()=>{document.getElementById('msgmore').click();const t=document.getElementById('msglist').textContent;document.getElementById('msgmore').click();return t})()")).includes('"Forest copy" is not available, so Rigorous is using Dark. The folder for your themes is not there.'));
    assert.equal(saved().theme, 'custom:Forest copy', 'the choice is kept');
    await prefs(c, OPEN + ',Custom themes: 1');
    await settle(async () => (await c.ev(row)).warn, 'The folder for your themes is not there.');
    assert.equal((await c.ev(row)).theme, 'custom:Forest copy');
    renameSync(mine + ' away', mine);
    await c.ev("window.dispatchEvent(new Event('focus'))");
    await settle(() => skin(c), 'custom:Forest copy');
    await settle(async () => (await c.ev(row)).warn.startsWith('The folder'), false);
    console.log('ok: a folder that is away for a while');

    // a folder that cannot be written to (root, and the account on GitHub's Windows machines, can write anywhere)
    {
      const lock = (on) => (process.platform === 'win32' ? execFileSync('icacls', [mine, ...(on ? ['/deny', '*S-1-1-0:(WD,AD)'] : ['/remove:d', '*S-1-1-0'])], { stdio: 'ignore' }) : chmodSync(mine, on ? 0o555 : 0o755));
      lock(true);
      let locked = true;
      try { writeFileSync(path.join(mine, 'probe'), ''); rmSync(path.join(mine, 'probe')); locked = false; } catch { /* as it should be */ }
      if (locked) try {
        await press(c, 'ctLoad');
        await settle(async () => { const r = await c.ev(row); return [r.copy, r.warn.startsWith('Rigorous cannot save files in this folder, so a theme cannot be copied to it.')]; }, [false, true]);
        assert.equal(await skin(c), 'custom:Forest copy', 'its themes still work');
        lock(false);
        await press(c, 'ctLoad');
        await settle(async () => (await c.ev(row)).copy, true);
      } finally { lock(false); } else lock(false);
      console.log(locked ? 'ok: a folder that cannot be written to' : 'skipped: a folder that cannot be written to (this account can write anywhere)');
    }

    await press(c, 'ctStop');
    await settle(() => look(c), DARK);
    await noted(c, 'left as they are');
    assert.equal(await c.ev(groups('pf_theme')), OPEN);
    assert.deepEqual([saved().themeFolder, saved().theme], [undefined, 'dark']);
    assert.ok(existsSync(path.join(mine, 'Forest copy', 'theme.css')) && existsSync(HELP));
    console.log('ok: Stop using forgets the folder and deletes nothing');
  });

  await run({}, async (c) => {
    // the text colours against the plain colours behind them (what is over a picture has to be checked by eye)
    const contrast = `(()=>{
      const cv=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
      const rgb=(s)=>{cv.clearRect(0,0,1,1);cv.fillStyle=s;cv.fillRect(0,0,1,1);return [...cv.getImageData(0,0,1,1).data].slice(0,3)};
      const lum=(s)=>rgb(s).map(v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
      const ratio=(a,b)=>{const [x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return +((x+.05)/(y+.05)).toFixed(2)};
      const cs=getComputedStyle(document.documentElement),v=(n)=>cs.getPropertyValue(n),out={};
      for(const [t,b] of [['--fg','--panel'],['--fg','--panel2'],['--mute','--panel'],['--mute','--panel2'],['--fg','--inset'],['--fg','--btn'],['--bad','--panel'],['--audio','--panel2'],['--onsel','--sel']])out[t+' on '+b]=ratio(v(t),v(b));
      const items=[...document.querySelectorAll('.menu:not([hidden]) [role=menuitem] span:first-child')];
      items.forEach((e,i)=>{const d=e.closest('[role=menuitem]'),bg=getComputedStyle(d).backgroundColor;out['menu item '+i]=ratio(getComputedStyle(e).color,bg==='rgba(0, 0, 0, 0)'?getComputedStyle(d.closest('.menu')).backgroundColor:bg)});
      out.items=items.length;
      return out})()`;
    const themes = await c.ev('window.host.listThemes()');
    for (const t of themes) {
      await set(c, t.id);
      const now = await look(c);
      assert.deepEqual([now.skin, now.theme], [t.id, t.base]);
      assert.deepEqual(await c.ev("Promise.all([...document.fonts].map(f=>f.load().then(()=>0,()=>f.family))).then(a=>a.filter(Boolean))"), [], t.name + ': a font does not load');
      assert.deepEqual(await c.ev("Promise.all([...document.querySelectorAll('.canvas,.side,.insp,.toolbar,.menubar,.msgbar')].flatMap(e=>[...getComputedStyle(e).backgroundImage.matchAll(/url\\(\"(.+?)\"\\)/g)].map(m=>m[1])).map(u=>{const i=new Image();i.src=u;return i.decode().then(()=>0,()=>u)})).then(a=>a.filter(Boolean))"), [], t.name + ': a picture does not load');
      await c.ev("[...document.querySelectorAll('.mtop')].find(e=>e.textContent.trim()==='View').click()");
      const r = await c.ev(contrast);
      assert.ok(r.items >= 6, t.name + ': the menu is not open');
      delete r.items;
      assert.deepEqual(Object.entries(r).filter(([, x]) => x < 4.5), [], t.name + ': hard to read');
      await c.ev('document.body.click()');
      assert.deepEqual(await c.ev("[...document.querySelectorAll('.menubar *,.toolbar *,.side *,.msgbar *')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).overflowX!=='visible').map(e=>(e.className||e.id||e.tagName)+' '+e.scrollWidth+'>'+e.clientWidth+' '+e.textContent.slice(0,300))"), [], t.name + ': something is cut off');
    }
    console.log('ok: all ' + themes.length + ' themes load their fonts and pictures, can be read, and cut nothing off');
  });

  // a theme that colours its wires itself and animates things: the accessibility settings win
  await run({ theme: 'deep-space', colourBlind: true, reduceMotion: true }, async (c) => {
    assert.deepEqual(await look(c), SPACE);
    await css(c, ':root[data-skin]{--audio:red;--midi:red}:root[data-skin] svg.wires path.audio,:root[data-skin] svg.wires path.midi{stroke:red!important;stroke-dasharray:1 9!important}@keyframes spin{to{rotate:1turn}}:root[data-skin] .toolbar,:root[data-skin] .toolbar::before{content:"";animation:spin 1s infinite}');
    await c.ev("document.getElementById('wires').insertAdjacentHTML('beforeend','<g id=tw><path class=audio /><path class=midi /></g>')");
    const v = "[...document.querySelectorAll('#tw path')].map(p=>getComputedStyle(p).stroke+' '+getComputedStyle(p).strokeDasharray)";
    assert.deepEqual(await c.ev(v), ['rgb(230, 159, 0) none', 'rgb(86, 180, 233) 10px, 4px']);
    assert.deepEqual(await c.ev("[null,'::before'].map(x=>getComputedStyle(document.querySelector('.toolbar'),x).animationName)"), ['none', 'none']);
    await c.ev("document.documentElement.dataset.theme='light'");
    assert.deepEqual(await c.ev(v), ['rgb(154, 88, 0) none', 'rgb(0, 102, 163) 10px, 4px']);
    console.log('ok: a theme survives a restart; colour-blind wires and reduced motion win over it');

    // a stylesheet that cannot be loaded
    await set(c, 'dark');
    await c.send('Network.enable');
    await c.send('Network.setBlockedURLs', { urls: ['*theme.css*'] });
    await set(c, 'deep-space');
    assert.deepEqual(await look(c), DARK);
    assert.match(await c.ev("document.getElementById('msgtext').textContent"), /Deep space.*could not be loaded/);
    console.log('ok: a theme that cannot be loaded');
  });
  console.log('PASS');
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
