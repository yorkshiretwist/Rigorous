// Rigorous renderer. The plugin canvas, inspector, monitors and layout started as the approved mockups
// (see /mockups) and are now driven by the audio engine through window.engine.
(function(){
  'use strict';
  var api=window.engine,host=window.host;
  function $(id){return document.getElementById(id)}

  // ---------- messages ----------
  // The bar along the bottom shows the last message, and "Recent messages" lists the ones before it.
  // say(text): something routine. note(level, label, text): something that needs noticing, with a coloured label that pulses.
  // level: 'good', 'warn' or 'bad'. Options: keep: it is still going on, so it comes back after other messages until msgOver();
  // key: replaces the last message with the same key in the list, for progress and other things that repeat.
  var MSG_HOLD=8000,MSG_MAX=50;
  var msgs=[],msgShown=null,msgKept=null,msgNext=null,msgTimer=0;
  function say(m,o){msgAdd({level:'',label:'',text:String(m)},o)}
  function note(level,label,m,o){msgAdd({level:level,label:label,text:String(m)},o)}
  function fail(m){note('bad','Error',m)}
  function msgAdd(x,o){
    o=o||{};x.key=o.key;x.quiet=!!o.quiet;x.at=new Date();
    var last=msgs[msgs.length-1];
    if(x.key)msgs=msgs.filter(function(y){return y.key!==x.key});
    else if(last&&last.text===x.text&&last.label===x.label)msgs.pop();
    msgs.push(x);if(msgs.length>MSG_MAX)msgs.shift();
    if(o.keep)msgKept=x;
    // a routine message waits until one that needs noticing has been up for a while
    if(!x.level&&msgTimer&&msgShown&&msgShown.level)msgNext=x;
    else msgShow(x,true);
    msgList();
  }
  function msgShow(x,isNew){
    var lb=$('msglabel');
    clearTimeout(msgTimer);msgTimer=0;msgNext=null;msgShown=x;
    $('msgsay').setAttribute('aria-live',x&&x.quiet?'off':'polite');
    lb.hidden=!x||!x.level;lb.textContent=x?x.label:'';lb.className='mb-label'+(x&&x.level?' lv-'+x.level:'');
    $('msgtext').textContent=x?x.text:'';$('msgtext').title=x?x.text:'';
    $('msgtime').textContent=x?msgTime(x):'';
    if(!isNew)return;
    if(x.level){void lb.offsetWidth;lb.classList.add('pulse')}
    if(x.level||msgKept)msgTimer=setTimeout(function(){
      msgTimer=0;
      if(msgNext)msgShow(msgNext,true);
      else if(msgKept&&msgShown!==msgKept)msgShow(msgKept);
    },MSG_HOLD);
  }
  // what a kept message was about is over
  function msgOver(){var k=msgKept;msgKept=null;if(k&&msgShown===k)msgShow(msgNext)}
  function msgTime(x){return x.at.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
  function msgList(){
    $('msgmore').hidden=!msgs.length;
    if($('msglist').hidden)return;
    $('msglist').innerHTML=msgs.slice().reverse().map(function(x){
      return '<li'+(x.level?' class="lv-'+x.level+'"':'')+'><time>'+escapeHtml(msgTime(x))+'</time><span class="dot" aria-hidden="true"></span><span>'+(x.label?'<b>'+escapeHtml(x.label)+'</b> ':'')+escapeHtml(x.text)+'</span></li>'}).join('');
  }
  function msgOpen(on){
    $('msglist').hidden=!on;$('msgmore').setAttribute('aria-expanded',on);
    if(on){msgList();$('msglist').scrollTop=0}
  }
  $('msgmore').addEventListener('click',function(){msgOpen($('msglist').hidden)});
  document.addEventListener('pointerdown',function(e){if(!$('msglist').hidden&&!e.target.closest('#msglist,#msgmore'))msgOpen(false)},true);
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&!$('msglist').hidden){e.preventDefault();e.stopImmediatePropagation();msgOpen(false);$('msgmore').focus()}},true);

  // ---------- state ----------
  var T={bpm:120,taps:[]},G={learn:{}};
  var nodes=[],conns=[],cid=1,nid=1;
  var DEVS=[];                       // names of the enabled MIDI input devices
  var DEVS_OUT=[];                   // names of the MIDI output devices that are open
  // Every MIDI device has a node. ENAB_* is what the user switched on (kept even while a device is unplugged), AVAIL_* what is plugged in now,
  // EXTRA_* devices a loaded project mentions. DEVS / DEVS_OUT are the ones actually open.
  var ENAB_IN=[],ENAB_OUT=[],AVAIL_IN=[],AVAIL_OUT=[],EXTRA_IN=[],EXTRA_OUT=[],audioDevs=[];
  var project={path:null,dirty:false,loading:false};
  var scanData={plugins:[],failed:[]},plugTags=[];  // plugTags[i]: the tags of scanData.plugins[i]
  function setScanData(d){scanData={plugins:d.plugins,failed:d.failed};retag()}
  var settings={};
  // preferences live in the app settings file, so they are the same for every project
  var PREF_DEF={centerGuis:true,confirmDelete:true,confirmExit:true,reopenLast:false,autosaveMin:0,snapGrid:false,wireStyle:'curved',chipsHover:false,defaultZoom:100,rememberWinPos:true,autoStartAudio:true,autoReconnect:true,uiScale:100,theme:'dark',colourBlind:false,reduceMotion:false,rescanOnStart:false,recentCount:10,logDays:14};
  function pref(k){return settings[k]!==undefined?settings[k]:PREF_DEF[k]}
  var audioState={running:false,inputs:0,outputs:0};
  var engineInfo={platform:'windows',pluginWindows:true};
  function ch(prefix,labels,type,off){return labels.map(function(l,i){var p={id:prefix+i,label:l,type:type,on:!(off&&off.indexOf(i)>-1)};if(type==='audio')p.pg=Math.floor(i/2);return p})}
  function dflt(){return {ch:'any',lo:0,hi:127,tr:0,allow:{pc:true,cc:true,pb:true,notes:true}}}
  function link(a,pa,b,pb,type,f){var c={id:cid++,a:a,pa:pa,b:b,pb:pb,type:type,en:true,gain:0,learn:{}};if(type==='midi')c.filter=f||dflt();conns.push(c);return c}
  var stage=$('stage'),svg=$('wires'),insp=$('insp');
  var zoom=1,selNode='',selWire=null,els={},delId=null,multi=[];
  var ro=window.ResizeObserver?new ResizeObserver(function(){drawWires()}):null;
  function dispName(n){return (n.name&&n.name.trim())||n.t}
  function byId(id){return nodes.filter(function(x){return x.id===id})[0]}
  function byEid(e){return nodes.filter(function(x){return x.eid===e})[0]}
  function wireById(id){return conns.filter(function(c){return c.id===id})[0]}
  function baseName(p){return String(p||'').split(/[\\/]/).pop()}
  function updateTitle(){
    var t=(project.path?baseName(project.path):'Untitled')+(project.dirty?' *':'')+' - Rigorous';
    if(host){host.setTitle(t);host.setDirty(project.dirty&&pref('confirmExit'))}document.title=t;
  }
  var editSeq=0;  // counts edits, so the crash-recovery snapshot is only retaken when something changed
  function markDirty(){if(project.loading)return;editSeq++;if(!project.dirty){project.dirty=true;updateTitle()}}

  // ---------- tempo ----------
  $('tempo').innerHTML='<span class="mute">Tempo</span><input class="bpm" type="number" min="20" max="300" step="0.1" data-bpm aria-label="Tempo in BPM"><span class="mute">BPM</span><button class="btn" data-t="tap" title="Tap to set the tempo. Right-click to set MIDI triggers.">Tap</button>';
  function syncT(){document.querySelectorAll('[data-bpm]').forEach(function(e){if(document.activeElement!==e)e.value=T.bpm.toFixed(1)})}
  function setBpm(v){v=parseFloat(v);if(isNaN(v))return;T.bpm=Math.max(20,Math.min(300,v));api.call('transport.tempo',{bpm:T.bpm}).catch(function(){});markDirty()}
  function tapTempo(){
    var now=Date.now();T.taps=T.taps.filter(function(t){return now-t<2000});T.taps.push(now);T.taps=T.taps.slice(-5);
    if(T.taps.length>1)setBpm(60000/((T.taps[T.taps.length-1]-T.taps[0])/(T.taps.length-1)));
    syncT();
  }
  document.addEventListener('click',function(e){if(e.target.closest('[data-t="tap"]'))tapTempo()});
  document.addEventListener('contextmenu',function(e){if(e.target.closest('[data-t="tap"]')){e.preventDefault();openTrig(G,'tap')}});
  document.addEventListener('input',function(e){if(e.target.matches('[data-bpm]')){setBpm(e.target.value);syncT()}});
  syncT();

  // ---------- keep the engine's wiring in step with the canvas ----------
  var lastGraph='';
  function eref(id){var n=byId(id);return n&&n.eid!==undefined?n.eid:null}
  function syncGraph(){
    var g={wires:conns.map(function(c){
      var w={id:c.id,a:eref(c.a),b:eref(c.b),pa:c.pa,pb:c.pb,type:c.type,en:c.en};
      if(c.type==='midi'){var f=c.filter;w.filter={ch:f.ch==='any'?0:+f.ch,lo:f.lo,hi:f.hi,tr:f.tr,pc:f.allow.pc,cc:f.allow.cc,pb:f.allow.pb,notes:f.allow.notes}}
      return w})};
    var s=JSON.stringify(g);
    if(s!==lastGraph){lastGraph=s;markDirty();g.wires.forEach(function(w,i){if(w.type==='audio')w.gain=conns[i].gain||0});api.call('graph.set',g).catch(function(){})}
  }
  function portHtml(p,side,arr,idx){
    var partner=null;if(p.pg!==undefined)for(var k=0;k<arr.length;k++)if(arr[k]!==p&&arr[k].type===p.type&&arr[k].pg===p.pg)partner=arr[k];var first=!partner||arr.indexOf(p)<arr.indexOf(partner),paired=!!(partner&&p.on&&partner.on),grip='',ids='';
    if(paired){ids=first?p.id+','+partner.id:partner.id+','+p.id;
      if(first)grip='<b class="pgrip" data-p="'+p.id+'" data-p2="'+partner.id+'" title="Drag to wire both ports"></b>'}
    return '<div class="port '+p.type+(paired?' inpair '+(first?'pfirst':'psecond'):'')+'" data-p="'+p.id+'" data-t2="'+p.type+'"'+(paired?' data-pair="'+ids+'"':'')+'>'+grip+'<i data-side="'+side+'"></i><span class="lb">'+p.label+'</span></div>';
  }
  function chList(arr,side){
    var on=arr.filter(function(p){return p.on});if(!on.length)return '';
    var au=on.filter(function(p){return p.type==='audio'}).length;
    return '<div class="chcount"><span>'+(side==='in'?'IN':'OUT')+'</span><span>'+(au?au+' ch':'MIDI')+'</span></div><div class="chs'+(on.length>4?' sc':'')+'">'+arr.map(function(p,i){return p.on?portHtml(p,side,arr,i):''}).join('')+'</div>';
  }
  var P_PWR='<path d="M12 3v9M6.3 6.8a8 8 0 1 0 11.4 0"/>',P_BYP='<path d="M3 12h5M16 12h5M8 12l3-4M13 8l3 4"/>',P_GUI='<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',P_DEL='<path d="M5 5l14 14M19 5L5 19"/>';
  function wbtn(n,k,label,svgp,cls){
    var on=(k==='power'&&n.power)||(k==='bypass'&&n.bypass),m=trigs(n,k).length;
    var title=k==='delete'?'Delete plugin...':(k==='power'?'Power: turn the plugin off completely':'Bypass: pass audio and MIDI straight through')+'. Right-click to set MIDI triggers.';
    return '<button class="wb '+cls+(on?' on':'')+'" data-k="'+k+'" data-n="'+n.id+'" title="'+title+'" aria-label="'+label+'"'+(k!=='delete'?' aria-pressed="'+on+'"':'')+'><svg viewBox="0 0 24 24">'+svgp+'</svg>'+(m?'<span class="map"></span>':'')+'</button>';
  }
  function guiBtn(n){return '<button class="gear'+(n.guiOpen?' on':'')+'" data-k="gui" data-n="'+n.id+'" title="'+(n.guiOpen?'Close':'Open')+' plugin window" aria-label="Plugin window" aria-pressed="'+n.guiOpen+'"><svg viewBox="0 0 24 24">'+P_GUI+'</svg></button>'}
  // For themes: each plugin gets its own small tilt (--tilt, 1.5 to 4.5 either way) and place in a texture (--gx, --gy), always the same for the same plugin.
  function nodeLook(d,id){
    var h=7;for(var i=0;i<id.length;i++)h=(h*31+id.charCodeAt(i))%233280;
    function r(){h=(h*9301+49297)%233280;return h/233280}
    r();d.style.setProperty('--tilt',((r()<.5?-1:1)*(1.5+r()*3)).toFixed(2));
    d.style.setProperty('--gx',-Math.round(r()*400)+'px');d.style.setProperty('--gy',-Math.round(r()*400)+'px');
  }
  function renderNode(n){
    var d=els[n.id];
    if(!d){d=document.createElement('div');d.dataset.id=n.id;d.style.left=n.x+'px';d.style.top=n.y+'px';stage.appendChild(d);els[n.id]=d;front(d);nodeLook(d,n.id)}
    d.className='node'+(n.io?' io':'')+(n.missing?' missing':'')+(!n.power?(n.io?' devoff':' off'):'')+(n.bypass&&n.power?' byp':'')+(selNode===n.id||multi.indexOf(n.id)>-1?' sel':'');
    var btns=n.io?((n.id==='ain'||n.id==='aout'||n.id.indexOf('midi')===0)?'<div class="winbtns"><button class="wb pw'+(n.power?' on':'')+'" data-k="devpower" data-n="'+n.id+'" title="'+(n.power?'Turn this device off':'Turn this device on')+'" aria-label="Power" aria-pressed="'+!!n.power+'"><svg viewBox="0 0 24 24">'+P_PWR+'</svg></button><button class="wb" data-k="monitor" data-n="'+n.id+'" title="'+(n.id.indexOf('midi')===0?'MIDI':'Audio')+' monitor: watch this signal in its own window, even if nothing is wired to it" aria-label="'+(n.id.indexOf('midi')===0?'MIDI':'Audio')+' monitor"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8M12 18v3"/></svg></button></div>':''):'<div class="winbtns">'+(n.missing?'':wbtn(n,'power','Power',P_PWR,'pw')+wbtn(n,'bypass','Bypass',P_BYP,'by'))+wbtn(n,'delete','Delete',P_DEL,'x')+'</div>';
    var ctl='';
    var ft=n.io&&n.dn?'<div class="ft"><span class="status-warn">'+escapeHtml(n.dn)+'</span></div>':'';
    if(n.f){ft='<div class="ft">'+(n.gui&&!n.missing?'<span class="ftl">':'<span>')+(n.missing?'<span class="status-warn">'+(n.crashed?'Crashed: switched off':'Missing: not installed')+'</span>':n.rescan?'<span class="status-warn">Rescanning channels...</span>':!n.power?'<span>Powered off</span>':n.bypass?'<span class="status-warn">Bypassed</span>':'<span class="dot"></span>Running')+'</span>'+(n.gui&&!n.missing?guiBtn(n):'')+'</div>'}
    d.innerHTML='<div class="hd"><span class="n"></span>'+(n.f?'<span class="tag f-'+n.f+'">'+n.f+'</span>':'')+btns+'</div>'+ctl+'<div class="bd"><div class="col l">'+chList(n.ins,'in')+'</div><div class="col r">'+chList(n.outs,'out')+'</div></div>'+ft;
    d.querySelector('.n').textContent=dispName(n);d.querySelector('.n').title=n.name?'Plugin: '+n.t:'';
    d.style.setProperty('--sh',(n.sh||92)+'px');
    if(d.querySelector('.chs.sc')){var rz=document.createElement('div');rz.className='nresize';rz.title='Drag to resize this box (the port lists scroll)';d.appendChild(rz)}
  }
  function findPort(id,pid){var n=byId(id);if(!n)return null;return n.ins.concat(n.outs).filter(function(p){return p.id===pid})[0]||null}
  function pt(id,pid){
    var dot=els[id].querySelector('.port[data-p="'+pid+'"] i');if(!dot)return null;
    var r=dot.getBoundingClientRect(),s=stage.getBoundingClientRect(),box=dot.closest('.chs'),y=r.top+r.height/2;
    if(box&&box.classList.contains('sc')){var b=box.getBoundingClientRect();y=Math.max(b.top+8,Math.min(b.bottom-8,y))}
    return [(r.left-s.left+r.width/2)/zoom,(y-s.top)/zoom];
  }
  function cubic(a,b,ya,yb){if(pref('wireStyle')==='straight')return 'M'+a[0]+','+ya+' L'+b[0]+','+yb;var dx=Math.max(60,Math.abs(b[0]-a[0])/2);return 'M'+a[0]+','+a[1]+' C'+(a[0]+dx)+','+ya+' '+(b[0]-dx)+','+yb+' '+b[0]+','+b[1]}
  function nn(v){return ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'][v%12]+(Math.floor(v/12)-1)}
  function fsum(f){if(!f)return '';var p=[];if(f.ch!=='any')p.push('Ch '+f.ch);if(f.lo>0||f.hi<127)p.push(nn(f.lo)+'-'+nn(f.hi));if(f.tr)p.push((f.tr>0?'+':'')+f.tr);
    var s=[];if(!f.allow.pc)s.push('PC');if(!f.allow.cc)s.push('CC');if(!f.allow.pb)s.push('bend');if(!f.allow.notes)s.push('notes');if(s.length)p.push('no '+s.join('/'));return p.join(' · ')}
  function mk(tag,cls,d,id){var p=document.createElementNS('http://www.w3.org/2000/svg',tag);p.setAttribute('d',d);p.setAttribute('class',cls);if(id)p.setAttribute('data-c',id);svg.appendChild(p);return p}
  var tmp=null,GAP=2.6;
  // the end handles of the selected wire live in their own svg above the panes (the panes would cover them in the wire layer)
  var hsvg=document.createElementNS('http://www.w3.org/2000/svg','svg');hsvg.setAttribute('class','wires whs');stage.appendChild(hsvg);
  function wireEnds(c){
    var A=c.pa.map(function(p){return pt(c.a,p)}),B=c.pb.map(function(p){return pt(c.b,p)});
    if(A.some(function(x){return !x})||B.some(function(x){return !x}))return null;
    var ma=A.reduce(function(s,x){return s+x[1]},0)/A.length,mb=B.reduce(function(s,x){return s+x[1]},0)/B.length;
    if(A.length===2&&B.length===2)return {s:[A[0][0],ma],e:[B[0][0],mb]};
    if(A.length===1&&B.length===2)return {s:A[0],e:[B[0][0],mb]};
    return {s:A[0],e:B[0]};
  }
  function mkHandle(pos,end,c){var h=document.createElementNS('http://www.w3.org/2000/svg','circle');h.setAttribute('cx',pos[0]);h.setAttribute('cy',pos[1]);h.setAttribute('r',7);h.setAttribute('class','wh '+c.type);h.setAttribute('data-c',c.id);h.setAttribute('data-end',end);var t=document.createElementNS('http://www.w3.org/2000/svg','title');t.textContent=end==='a'?'Drag to change the source of this wire':'Drag to change the target of this wire';h.appendChild(t);hsvg.appendChild(h)}
  function isOff(c){return !c.en||!byId(c.a).power||!byId(c.b).power}
  var SLID='<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>';
  function drawWires(){syncGraph();
    svg.innerHTML='';hsvg.innerHTML='';stage.querySelectorAll('.wchip').forEach(function(c){c.remove()});
    conns.forEach(function(c){
      var A=c.pa.map(function(p){return pt(c.a,p)}),B=c.pb.map(function(p){return pt(c.b,p)});
      if(A.some(function(x){return !x})||B.some(function(x){return !x}))return;
      var moving=tmp&&tmp.re===c.id,cls=c.type+(isOff(c)?' off':'')+(c.id===selWire?' sel':'')+(moving?' ghost':'');
      var ma=A.reduce(function(s,x){return s+x[1]},0)/A.length,mb=B.reduce(function(s,x){return s+x[1]},0)/B.length;
      if(A.length===2&&B.length===2){
        /* a stereo pair is one thick wire between the centres of the two L/R bars, with a dividing line down the middle */
        var d=cubic([A[0][0],ma],[B[0][0],mb],ma,mb);
        mk('path','hit',d,c.id);mk('path',cls+' pair',d,c.id);mk('path','div',d);
      }else if(A.length===1&&B.length===2){
        /* mono into a stereo pair: one thin wire that ends at the centre of the pair box */
        var bm=[B[0][0],mb],dm=cubic(A[0],bm,A[0][1],mb);
        mk('path','hit',dm,c.id);mk('path',cls,dm,c.id);ma=A[0][1];
      }else{
        mk('path','hit',cubic(A[0],B[0],A[0][1],B[0][1]),c.id);
        A.forEach(function(a,k){var b=B[Math.min(k,B.length-1)];mk('path',cls,cubic(a,b,a[1],b[1]),c.id)});
        ma=A[0][1];mb=B[0][1];
      }
      if(c.id===selWire&&!tmp){var we=wireEnds(c);if(we){mkHandle(we.s,'a',c);mkHandle(we.e,'b',c)}}
      var cx=(A[0][0]+B[0][0])/2,cy=(ma+mb)/2,chip=document.createElement('button');
      chip.className='wchip '+c.type+(c.id===selWire?' sel':'')+(!c.en?' dis':'')+(c.type==='midi'&&fsum(c.filter)?' act':'');
      chip.dataset.c=c.id;chip.style.left=cx+'px';chip.style.top=cy+'px';chip.innerHTML=SLID;
      chip.setAttribute('aria-label','Wire properties');chip.title='Wire properties'+(c.type==='midi'&&fsum(c.filter)?': '+fsum(c.filter):'');stage.appendChild(chip);
    });
    if(tmp){var ta=tmp.rev?tmp.b:tmp.a,tb=tmp.rev?tmp.a:tmp.b,td=cubic(ta,tb,ta[1],tb[1]);mk('path','tmp '+tmp.t+(tmp.ps.length===2?' pair':''),td);if(tmp.ps.length===2)mk('path','div',td)}
  }
  stage.addEventListener('pointerover',function(e){var p=pref('chipsHover')&&e.target.closest&&e.target.closest('path[data-c]');if(!p)return;var ch=stage.querySelector('.wchip[data-c="'+p.getAttribute('data-c')+'"]');if(ch)ch.classList.add('hov')});
  stage.addEventListener('pointerout',function(e){if(e.target.closest&&e.target.closest('path[data-c]'))stage.querySelectorAll('.wchip.hov').forEach(function(c){c.classList.remove('hov')})});
  function selectWire(id){selWire=id;selNode='';multi=[];Object.keys(els).forEach(function(k){els[k].classList.remove('sel')});inspect();drawWires()}
  function flashDot(el,pid){var i=el.querySelector('.port[data-p="'+pid+'"] i');if(!i)return;i.classList.add('fl');clearTimeout(i._fl);i._fl=setTimeout(function(){i.classList.remove('fl')},160)}
  // a selected or dragged pane comes to the front (panes stay below the monitor windows, which start at z-index 60)
  var nodeZ=3;
  function front(el){
    if(!el)return;
    if(++nodeZ>50){var all=Object.keys(els).map(function(k){return els[k]}).sort(function(a,b){return (+a.style.zIndex||2)-(+b.style.zIndex||2)});all.forEach(function(e,i){e.style.zIndex=3+i});nodeZ=3+all.length}
    el.style.zIndex=nodeZ;
  }
  function refresh(n){renderNode(n);if(selNode===n.id)inspect();drawWires()}

  // ---------- node actions ----------
  function toggleGui(n,fromMidi){
    if(n.missing||n.eid===undefined)return Promise.resolve();
    if(n.guiOpen){return api.call('plugin.guiClose',{nodeId:n.eid}).then(function(){n.guiOpen=false;refresh(n)})}
    var p={nodeId:n.eid,title:dispName(n),selfScale:!!n.selfDpi};if(fromMidi&&pref('centerGuis'))p.center=2;else if(n.guiPos&&pref('rememberWinPos')){p.x=n.guiPos[0];p.y=n.guiPos[1]}
    return api.call('plugin.guiOpen',p).then(function(r){n.guiOpen=true;
      if(r&&r.selfScale&&!n.selfDpi){n.selfDpi=true;settings.selfDpi=settings.selfDpi||{};settings.selfDpi[n.uid]=true;saveSettings();markDirty();say(dispName(n)+' scales its own window: remembered for next time')}
      refresh(n)}).catch(function(e){fail(e.message)});
  }
  // Parameters changed in the plugin's own window arrive as param.changed events: keep the list, the sliders and Bypass up to date.
  function setBypassFromParam(n,v){var b=v>=0.5;if(!!n.bypass===b)return;n.bypass=b;markDirty();renderNode(n);if(selNode===n.id)inspect();drawWires()}
  function paramsChanged(n,p){
    if(p.all){syncParams(n);return}
    (p.params||[]).forEach(function(c){
      var q=parOf(n,c.id);if(q){q.value=c.value;if(c.text)q.text=c.text}
      if(String(c.id)===String(n.bypId)){setBypassFromParam(n,c.value);return}
      var r=parRow(n,c.id);if(r){var rg=r.querySelector('input[type=range]');if(rg&&document.activeElement!==rg)rg.value=Math.round(c.value*1000);if(c.text)r.querySelector('output').textContent=c.text}
    });
    markDirty();
  }
  // read every parameter again (after the plugin window closes, or when the plugin says many changed)
  function syncParams(n){
    if(n.missing||n.eid===undefined)return;
    api.call('plugin.params',{nodeId:n.eid}).then(function(ps){
      n.params=ps;
      if(n.bypId!==undefined){var b=parOf(n,n.bypId);if(b)setBypassFromParam(n,b.value)}
      if(selNode===n.id&&$('paramlist')){var f=$('pfilter');renderParams(n,f?f.value.toLowerCase():'')}
    }).catch(function(){});
  }
  // want: true / false sets the state (an On or Off trigger); undefined flips it
  function act(n,k,fromMidi,want){
    if(k==='gui'){if(want!==undefined&&!!n.guiOpen===want)return;toggleGui(n,fromMidi);return}
    if(want!==undefined&&((k==='power'&&!!n.power===want)||(k==='bypass'&&!!n.bypass===want)))return;

    if(k==='power'){n.power=!n.power;if(n.eid!==undefined)api.call('plugin.flags',{nodeId:n.eid,power:n.power}).catch(function(){})}
    else if(k==='bypass'&&n.bypId!==undefined){
      n.bypass=!n.bypass;var bp=parOf(n,n.bypId);if(bp)bp.value=n.bypass?1:0;markDirty();say(dispName(n)+': '+(n.bypass?'bypassed':'bypass off'));
      api.call('plugin.setParam',{nodeId:n.eid,id:n.bypId,value:n.bypass?1:0}).catch(function(){}).then(function(){refresh(n)});return;
    }
    else if(k==='bypass'){n.bypass=!n.bypass;if(n.eid!==undefined)api.call('plugin.flags',{nodeId:n.eid,bypass:n.bypass}).catch(function(){})}
    markDirty();
    say(dispName(n)+': '+(k==='power'?(n.power?'powered on':'powered off, audio and MIDI stopped'):(n.bypass?'bypassed':'bypass off')));
    refresh(n);
  }
  api.on(function(name,p){
    if(name==='gui.closed'){var n=byEid(p.nodeId);if(n){n.guiOpen=false;n.guiPos=[p.x,p.y];refresh(n);syncParams(n)}}
    if(name==='param.changed'){var pn=byEid(p.nodeId);if(pn)paramsChanged(pn,p)}
    if(name==='midi.activity')p.nodes.forEach(function(a){
      var n=a.id!==undefined?byEid(a.id):nodes.filter(function(x){return x.id===a.ref})[0],el=n&&els[n.id];if(!el)return;
      // a plugin has its MIDI input port 'm0' and its MIDI output port 'mo0'; a MIDI device node has the one port 'm0'
      if(a.in)flashDot(el,'m0');
      if(a.out)flashDot(el,n.io?'m0':'mo0');
    });
  });

  // ---------- MIDI learn: a window waits for a message, then offers every version of it ----------
  function fmtB(m,k){
    var d=m.dev==='any'?'Any device':devLabel(m.dev,DEVS),c=m.ch==='any'?'any channel':'Ch '+m.ch,t;
    if(m.type==='cc')t='CC '+m.num+(m.val==='any'?'':' = '+m.val);
    else if(m.type==='note')t='Note '+nn(m.num);
    else if(m.type==='pc')t='Program change '+m.num;
    else t='Pitch bend';
    if(m.act)t+=' → '+actWord(k,m.act);
    return d+' · '+c+' · '+t;
  }
  var LB={gain:'Gain',power:'Power',bypass:'Bypass',gui:'Open GUI',enable:'Enable/disable',tap:'Set tempo (tap tempo)',closeall:'Close all plugin windows'};
  function ownName(o){return o===G?'Global':o.pa?'Wire '+(byId(o.a)?dispName(byId(o.a)):'?')+' → '+(byId(o.b)?dispName(byId(o.b)):'?'):dispName(o)}
  function ownerOf(kind,id){return kind==='g'?G:kind==='w'?wireById(+id):byId(id)}
  // Every action or parameter (a key) of an owner has a list of triggers. Old projects stored one trigger per key.
  function trigs(o,k){var v=o.learn&&o.learn[k];return !v?[]:Array.isArray(v)?v:[v]}
  function normL(l){var o={};Object.keys(l||{}).forEach(function(k){var v=(Array.isArray(l[k])?l[k]:[l[k]]).filter(function(t){return t&&!t.w}).map(function(t){var c={};Object.keys(t).forEach(function(x){if(x[0]!=='_')c[x]=t[x]});return c});if(v.length)o[k]=v});return o}
  function trigLabel(k,t){return LB[k]||(t&&t.lb)||k}
  function trigMiss(t){return t.dev!=='any'&&DEVS.indexOf(t.dev)<0}
  function sameTrig(a,b){return a.dev===b.dev&&a.ch===b.ch&&a.type===b.type&&a.num===b.num&&a.val===b.val&&(a.act||'')===(b.act||'')}
  // the cog button that opens an action's or parameter's triggers: grey with none, coloured with some
  function cogBtn(o,k,lb){
    var ok=o===G?'g':o.pa?'w':'n',oid=o===G?'g':o.id,c=trigs(o,k).length;
    return '<button class="cog'+(c?' has':'')+'" data-a="trig" data-k="'+escapeHtml(k)+'" data-o="'+ok+'" data-n="'+escapeHtml(oid)+'" data-lb="'+escapeHtml(lb)+'" title="MIDI triggers'+(c?' ('+c+')':': none set')+'" aria-label="MIDI triggers for '+escapeHtml(lb)+(c?', '+c+' set':', none set')+'"><svg viewBox="0 0 24 24">'+P_GUI+'</svg></button>';
  }
  function trigChanged(o,k){
    document.querySelectorAll('.cog[data-a="trig"]').forEach(function(b){var ow=ownerOf(b.dataset.o,b.dataset.n);if(!ow)return;var c=trigs(ow,b.dataset.k).length;b.classList.toggle('has',c>0);b.title='MIDI triggers'+(c?' ('+c+')':': none set')});
    if(o!==G&&!o.pa&&!o.io&&els[o.id])renderNode(o);
    if(trigDlg)trigDlg.render();
  }
  var LS=null,ldlg=null,trigDlg=null;
  // option lists for the trigger fields
  function isBoolKey(k){return k==='power'||k==='bypass'||k==='enable'||k==='gui'}
  function actWord(k,a){return k==='gui'?(a==='on'?'Open':'Close'):(a==='on'?'On':'Off')}
  function trigDevs(extra){var devs=[];[DEVS,ENAB_IN,AVAIL_IN,EXTRA_IN].forEach(function(a){(a||[]).forEach(function(d){if(devs.indexOf(d)<0)devs.push(d)})});if(extra&&extra!=='any'&&devs.indexOf(extra)<0)devs.push(extra);return devs}
  function opts(list,cur){return list.map(function(p){return '<option value="'+escapeHtml(String(p[0]))+'"'+(String(p[0])===String(cur)?' selected':'')+'>'+escapeHtml(String(p[1]))+'</option>'}).join('')}
  function devOpts(cur){var d=trigDevs(cur);return opts([['any','Any device']].concat(d.map(function(x){return [x,devLabel(x,d)]})),cur)}
  function chOpts(cur){var a=[['any','Any channel']];for(var c=1;c<=16;c++)a.push([c,c]);return opts(a,cur)}
  function valOpts(cur){var a=[['any','Any']];for(var v=0;v<=127;v++)a.push([v,v]);return opts(a,cur)}
  var TYPE_OPTS=[['note','Note'],['cc','Controller (CC)'],['pc','Program change'],['pb','Pitch bend']];
  var NUM_LABEL={note:'Note number',cc:'Controller number',pc:'Program number'};
  // the window for one action or parameter: its triggers, each with a Delete button, and a button to learn another
  function openTrig(o,k,lb){
    lb=lb||trigLabel(k,trigs(o,k)[0]);
    if(trigDlg)trigDlg.close();
    var d=dialog('MIDI triggers: '+ownName(o)+' — '+lb,1120,'<div id="tlist" style="padding:12px 16px"></div>',[{label:'Learn a new trigger',id:'tnew',action:function(){learn(o,k,lb)}},{label:'Add manually',id:'tman',action:function(){openManual(o,k,lb)}},{label:'Close',primary:true}]);
    trigDlg=d;d.onclose=function(){if(trigDlg===d)trigDlg=null};
    d.render=function(){
      var a=trigs(o,k),box=d.body.querySelector('#tlist');
      var isB=isBoolKey(k),W=function(x){return actWord(k,x)},items=[],used=[];
      // the On and Off triggers of one controller (same source, channel and number) are shown as one row
      a.forEach(function(t){
        if(used.indexOf(t)>-1)return;
        var u=null;
        if(isB&&t.type==='cc'&&t.act==='on')u=a.filter(function(x){return x!==t&&x.act==='off'&&x.type==='cc'&&x.dev===t.dev&&x.ch===t.ch&&x.num===t.num&&used.indexOf(x)<0})[0]||null;
        if(u)used.push(u);
        items.push({t:t,u:u});
      });
      box.innerHTML=items.length?items.map(function(it,i){
        var t=it.t,begin=isB&&t.type==='cc'&&(it.u||!t.act);
        return '<div class="trow ed" data-i="'+i+'">'+
          '<label class="tf"><span>Source</span><select class="f-dev">'+devOpts(t.dev)+'</select></label>'+
          '<label class="tf"><span>Channel</span><select class="f-ch">'+chOpts(t.ch)+'</select></label>'+
          '<label class="tf"><span>Event</span><select class="f-type">'+opts(TYPE_OPTS,t.type)+'</select></label>'+
          '<label class="tf f-numw"><span class="f-numl"></span><input class="f-num" type="number" min="0" max="127" step="1" value="'+(t.num===null||t.num===undefined?'':t.num)+'"></label>'+
          (begin?'<label class="tf"><span>Behaviour</span><select class="f-beh">'+opts([['tog','Toggle'],['onoff','On and Off values']],it.u?'onoff':'tog')+'</select></label>':'')+
          (it.u?'<label class="tf"><span>'+W('on')+' value</span><select class="f-on">'+valOpts(t.val)+'</select></label><label class="tf"><span>'+W('off')+' value</span><select class="f-off">'+valOpts(it.u.val)+'</select></label>':
            '<label class="tf f-valw"><span>Value</span><select class="f-val">'+valOpts(t.val)+'</select></label>')+
          (isB&&!begin?'<label class="tf"><span>Action</span><select class="f-act">'+opts([['','Toggle'],['on',W('on')],['off',W('off')]],t.act||'')+'</select></label>':'')+
          '<button class="btn danger" data-del="'+i+'">Delete</button>'+
          (trigMiss(t)?'<span class="miss tmiss">device not connected</span>':'')+'</div>'}).join(''):'<p class="mute" style="margin:0">No triggers yet. Choose Learn a new trigger, then move a control or press a key on your controller, or choose Add manually. Every field of a trigger can be changed here.</p>';
      function save(){o.learn[k]=trigs(o,k);pushBindings();markDirty()}
      box.querySelectorAll('[data-del]').forEach(function(b){b.addEventListener('click',function(){
        var it=items[+b.dataset.del],arr=trigs(o,k);
        [it.t,it.u].forEach(function(x){var j=x?arr.indexOf(x):-1;if(j>-1)arr.splice(j,1)});
        if(arr.length)o.learn[k]=arr;else delete o.learn[k];
        pushBindings();markDirty();trigChanged(o,k);say('Trigger deleted')})});
      box.querySelectorAll('.trow.ed').forEach(function(row){
        var it=items[+row.dataset.i],t=it.t,u=it.u,g=function(c){return row.querySelector(c)};
        function vis(){var ty=g('.f-type').value;g('.f-numw').hidden=ty==='pb';var v=g('.f-valw');if(v)v.hidden=ty!=='cc';g('.f-numl').textContent=NUM_LABEL[ty]||''}
        function put(x,c){Object.keys(x).forEach(function(y){delete x[y]});Object.keys(c).forEach(function(y){x[y]=c[y]})}
        function change(){
          var ty=g('.f-type').value,nv=g('.f-num').value,num=ty==='pb'?null:(/^\d+$/.test(nv)&&+nv<=127?+nv:undefined);
          g('.f-num').setAttribute('aria-invalid',num===undefined?'true':'false');
          if(num===undefined)return;
          var base={dev:g('.f-dev').value,ch:g('.f-ch').value==='any'?'any':+g('.f-ch').value,type:ty,num:num};
          if(t.lb)base.lb=t.lb;
          var arr=trigs(o,k),keep=ty===t.type,c1,c2=null,pv=function(sel){var v=g(sel).value;return v==='any'?'any':+v};
          if(u&&ty==='cc'){
            var on=pv('.f-on'),off=pv('.f-off');
            if(on==='any'&&off==='any'||on===off){say('The '+W('on')+' and '+W('off')+' values must differ, and cannot both be Any');d.render();return}
            c1=Object.assign({},base,{val:on,act:'on'});c2=Object.assign({},base,{val:off,act:'off'});
          }else{
            c1=Object.assign({},base,{val:ty==='cc'?(g('.f-val')?pv('.f-val'):'any'):ty==='pc'?null:'any'});
            var ac=g('.f-act');if(ac&&ac.value)c1.act=ac.value;
          }
          if(arr.some(function(x){return x!==t&&x!==u&&(sameTrig(x,c1)||(c2&&sameTrig(x,c2)))})){say('That trigger already exists');d.render();return}
          put(t,c1);
          if(u){if(c2)put(u,c2);else{var j=arr.indexOf(u);if(j>-1)arr.splice(j,1)}}
          save();say('Trigger changed: '+fmtB(t,k));
          if(!keep||(u&&!c2))d.render();else vis();
        }
        // switching between Toggle and On and Off values makes or removes the second trigger of the pair
        function behave(){
          var arr=trigs(o,k),b=g('.f-beh').value;
          if(b==='onoff'&&!u){
            var onv=t.val==='any'?127:t.val,offv=onv===0?127:0,uu=Object.assign({},t,{val:offv,act:'off'});
            t.val=onv;t.act='on';delete t._prev;arr.splice(arr.indexOf(t)+1,0,uu);
          }else if(b==='tog'&&u){
            var j=arr.indexOf(u);if(j>-1)arr.splice(j,1);t.val=u.val==='any'?'any':t.val;delete t.act;
          }
          o.learn[k]=arr;save();d.render();
        }
        vis();
        row.querySelectorAll('select,input').forEach(function(e){
          if(e.classList.contains('f-beh')){e.addEventListener('change',behave);return}
          e.addEventListener('change',change);if(e.type==='number')e.addEventListener('input',change)});
      });
    };
    d.render();d.tnew.focus();
  }
  // add a trigger by choosing its source, event type, number and value. Power, Bypass and Enable can use an On value and an Off value of one controller.
  // Only the fields that matter for the chosen event are shown; for a controller on those three, the values appear once a behaviour is chosen.
  function openManual(o,k,lb){
    var isB=isBoolKey(k);
    function sel(id,label,o2){return '<div class="row" id="r_'+id+'"><label for="'+id+'">'+label+'</label><select id="'+id+'">'+o2+'</select></div>'}
    var h='<div style="padding:12px 16px;display:grid;gap:2px">'+
      sel('mdev','Source',devOpts('any'))+sel('mch','Channel',chOpts('any'))+sel('mtype','Event',opts(TYPE_OPTS,'note'))+
      '<div class="row" id="r_mnum"><label for="mnum" id="mnuml">Note number</label><span><input type="number" id="mnum" min="0" max="127" step="1" value="60" style="width:90px"> <span id="mnote" class="mono"></span></span></div>'+
      '<div class="row" id="r_mbeh"><label id="mbehl">Behaviour</label><div role="radiogroup" aria-labelledby="mbehl" style="display:flex;gap:16px"><label><input type="radio" name="mbeh" value="tog"> Toggle</label><label><input type="radio" name="mbeh" value="onoff"> '+actWord(k,'on')+' and '+actWord(k,'off')+' values</label></div></div>'+
      sel('mval','Value',valOpts('any'))+
      sel('mon',actWord(k,'on')+' value',valOpts(127))+sel('moff',actWord(k,'off')+' value',valOpts(0))+
      '<p class="mute" id="mhelp" style="font-size:11.5px;margin:6px 0 0"></p><p class="status-warn" id="merr" style="margin:4px 0 0" role="alert"></p></div>';
    var d=dialog('Add a MIDI trigger: '+ownName(o)+' — '+lb,520,h,[{label:'Cancel'},{label:'Add trigger',id:'madd',primary:true,action:function(){add()}}]);
    var q=function(id){return d.body.querySelector('#'+id)};
    function show(id,on){q('r_'+id).hidden=!on}
    function beh(){var r=d.body.querySelector('input[name="mbeh"]:checked');return r?r.value:''}
    function upd(){
      var t=q('mtype').value,cc=t==='cc',b=beh();
      show('mnum',t!=='pb');q('mnuml').textContent=NUM_LABEL[t]||'';q('mnote').textContent=t==='note'?nn(+q('mnum').value||0):'';
      show('mbeh',cc&&isB);
      show('mval',cc&&(!isB||b==='tog'));
      show('mon',cc&&isB&&b==='onoff');show('moff',cc&&isB&&b==='onoff');
      q('mhelp').textContent=
        t==='note'?'Fires whenever this note is pressed, whatever the velocity.':
        t==='pc'?'Fires when this program change arrives.':
        t==='pb'?'Fires when the bend moves up through the middle.':
        isB&&!b?'Toggle flips the state with one value. On and Off values set it, with a value for each.':
        b==='onoff'?'The On value turns it on and the Off value turns it off, both on the same controller number. "Any" means every other value.':
        q('mval').value==='any'?'Fires once when the value reaches 64 or more, so a button\'s press and release count as one.':'Fires only when exactly this value arrives.';
      q('merr').textContent='';
    }
    d.body.addEventListener('input',upd);d.body.addEventListener('change',upd);
    upd();
    function rng(id){var v=q(id).value;return v==='any'?'any':+v}
    function add(){
      var t=q('mtype').value,base={dev:q('mdev').value,ch:q('mch').value==='any'?'any':+q('mch').value,type:t},list=[],err='';
      if(k.indexOf('p:')===0)base.lb=lb;
      var nv=q('mnum').value,n=t==='pb'?null:(/^\d+$/.test(nv)&&+nv<=127?+nv:undefined);
      if(n===undefined)err='The number must be between 0 and 127.';
      else if(t==='note')list.push(Object.assign({},base,{num:n,val:'any'}));
      else if(t==='pc')list.push(Object.assign({},base,{num:n,val:null}));
      else if(t==='pb')list.push(Object.assign({},base,{num:null,val:'any'}));
      else if(isB&&!beh())err='Choose a behaviour: Toggle, or On and Off values.';
      else if(isB&&beh()==='onoff'){
        var on=rng('mon'),off=rng('moff');
        if(on==='any'&&off==='any')err='The On and Off values cannot both be Any.';
        else if(on===off)err='The On and Off values must be different.';
        else{list.push(Object.assign({},base,{num:n,val:on,act:'on'}));list.push(Object.assign({},base,{num:n,val:off,act:'off'}))}
      }else list.push(Object.assign({},base,{num:n,val:rng('mval')}));
      if(err){q('merr').textContent=err;return}
      var arr=trigs(o,k),added=0;
      list.forEach(function(b){if(!arr.some(function(x){return sameTrig(x,b)})){arr.push(b);added++}});
      o.learn[k]=arr;d.close();
      say(added?ownName(o)+': '+lb+' trigger added: '+list.map(function(x){return fmtB(x,k)}).join('; '):'That trigger is already set');
      pushBindings();markDirty();trigChanged(o,k);if(trigDlg&&trigDlg.tman)trigDlg.tman.focus();
    }
    q('mdev').focus();
  }
  function learn(o,k,lb){
    if(LS)endLearn(true);
    LS={o:o,k:k,lb:lb||trigLabel(k),got:null,anyCh:false,sel:0};
    say('MIDI learn: waiting for a MIDI message...');
    api.call('midi.setLearn',{on:true}).catch(function(){});
    openLearn();
  }
  function endLearn(cancel){
    if(!LS)return;LS=null;
    api.call('midi.setLearn',{on:false}).catch(function(){});
    if(cancel)say('MIDI learn cancelled');
    if(ldlg)ldlg.classList.remove('on');
    if(trigDlg&&trigDlg.tnew)trigDlg.tnew.focus();
  }
  function variants(g){
    var out=[],devs=[g.dev,'any'];
    if(g.type==='note')devs.forEach(function(d){out.push({dev:d,type:'note',num:g.num,val:'any'})});
    else if(g.type==='cc')devs.forEach(function(d){[g.val,'any'].forEach(function(v){out.push({dev:d,type:g.type,num:g.num,val:v})})});
    else if(g.type==='pc')devs.forEach(function(d){out.push({dev:d,type:'pc',num:g.num,val:null})});
    else devs.forEach(function(d){out.push({dev:d,type:'pb',num:null,val:'any'})});
    return out;
  }
  function openLearn(){
    if(!ldlg){ldlg=document.createElement('div');ldlg.className='modal';ldlg.id='ldlg';ldlg.setAttribute('role','dialog');ldlg.setAttribute('aria-modal','true');ldlg.setAttribute('aria-labelledby','ltitle');document.body.appendChild(ldlg)}
    ldlg.classList.add('on');renderLearn();
  }
  function bindingOf(v){return {dev:v.dev,ch:LS.anyCh?'any':LS.got.ch,type:v.type,num:v.num,val:v.val}}
  function renderLearn(){
    var head='<div class="win" style="width:min(480px,100%)"><div class="title"><span id="ltitle"></span></div><div class="body" style="padding:16px">',tail='</div></div>';
    var h;
    if(!LS.got){
      h=head+'<div class="lwait"><span class="dot"></span><b>Waiting for a MIDI message...</b></div><p class="mute" style="margin:0">Move a control or press a key on your controller. Existing MIDI triggers are paused while this window is open. MIDI clock and other background messages are ignored.</p>'+
        (DEVS.length?'<p class="mute" style="font-size:12px;margin:12px 0 0">Listening on: '+DEVS.map(escapeHtml).join(', ')+'</p>':'<p class="status-warn" style="margin:12px 0 0">No MIDI input device is enabled. Turn one on in Engine &gt; Audio and MIDI settings.</p>')+
        '<div class="foot" style="display:flex;justify-content:flex-end;gap:8px;padding-top:14px"><button class="btn" id="lcancel">Cancel</button></div>'+tail;
    }else{
      var g=LS.got,vs=variants(g),b0={dev:g.dev,ch:g.ch,type:g.type,num:g.num,val:g.val};
      h=head+'<div class="mute" style="font-size:11.5px;margin-bottom:4px">Received</div><div class="lrx">'+escapeHtml(fmtB(b0))+'</div>'+
        '<fieldset style="margin-bottom:10px"><legend>Use as the trigger</legend><div style="display:grid;gap:6px">'+
        vs.map(function(v,i){return '<label class="lopt"><input type="radio" name="lv" value="'+i+'"'+(i===LS.sel?' checked':'')+'><span id="lv'+i+'"></span></label>'}).join('')+'</div></fieldset>'+
        '<label style="display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" id="lany"'+(LS.anyCh?' checked':'')+'> Any channel</label>'+
        '<p class="mute" id="lnote" style="font-size:11.5px;margin:10px 0 0"></p>'+
        '<div class="foot" style="display:flex;justify-content:flex-end;gap:8px;padding-top:14px"><button class="btn" id="lagain">Listen again</button><button class="btn" id="lcancel">Cancel</button><button class="btn pri" id="luse">Use this trigger</button></div>'+tail;
    }
    ldlg.innerHTML=h;$('ltitle').textContent='MIDI learn: '+ownName(LS.o)+' — '+LS.lb;
    $('lcancel').addEventListener('click',function(){endLearn(true)});
    if(!LS.got){$('lcancel').focus();return}
    var vs2=variants(LS.got);
    function labels(){vs2.forEach(function(v,i){$('lv'+i).textContent=fmtB(bindingOf(v))});
      var v=vs2[LS.sel],t=v.type==='note'?'Fires whenever this note is pressed, whatever the velocity.':v.val==='any'&&v.type==='cc'?'"Any value" fires once when the value reaches 64 or more, so a button\'s press and release count as one.':v.type==='pb'?'Pitch bend uses "any value": it fires when the bend moves up through the middle.':'Fires only when exactly this message arrives.';
      $('lnote').textContent=t}
    labels();
    ldlg.querySelectorAll('input[name="lv"]').forEach(function(r){r.addEventListener('change',function(){LS.sel=+r.value;labels()})});
    $('lany').addEventListener('change',function(e){LS.anyCh=e.target.checked;labels()});
    $('lagain').addEventListener('click',function(){LS.got=null;LS.anyCh=false;renderLearn()});
    $('luse').addEventListener('click',function(){
      var q=LS,bd=bindingOf(vs2[q.sel]);if(q.k.indexOf('p:')===0)bd.lb=q.lb;
      var arr=trigs(q.o,q.k);
      if(arr.some(function(t){return sameTrig(t,bd)}))say('That trigger is already set')
      else{arr.push(bd);q.o.learn[q.k]=arr;say(ownName(q.o)+': '+q.lb+' trigger added: '+fmtB(bd))}
      LS=null;api.call('midi.setLearn',{on:false}).catch(function(){});ldlg.classList.remove('on');
      pushBindings();markDirty();trigChanged(q.o,q.k);if(trigDlg&&trigDlg.tnew)trigDlg.tnew.focus();
    });
    ldlg.querySelector('input[name="lv"]:checked').focus();
  }
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&LS){e.stopImmediatePropagation();endLearn(true)}});

  // every trigger, as the engine needs it (it reports matching messages to us; they still flow on to the graph)
  function allOwners(){var o=[G];nodes.forEach(function(n){o.push(n)});conns.forEach(function(c){o.push(c)});return o}
  function pushBindings(){
    var b=[];
    allOwners().forEach(function(o){Object.keys(o.learn||{}).forEach(function(k){trigs(o,k).forEach(function(m){b.push({device:m.dev,ch:m.ch,type:m.type,num:m.num})})})});
    api.call('midi.setBindings',{bindings:b}).catch(function(){});
  }
  // every trigger in the project, one row each, with a button that opens the window for that action or parameter
  function openTrigList(){
    var rows=[];
    allOwners().forEach(function(o){Object.keys(o.learn||{}).forEach(function(k){trigs(o,k).forEach(function(t){rows.push({o:o,k:k,t:t,lb:trigLabel(k,t)})})})});
    var h='<div style="padding:12px 16px">'+(rows.length?'<table class="ttab"><thead><tr><th>Target</th><th>Action or parameter</th><th>Trigger</th><th></th></tr></thead><tbody>'+rows.map(function(r,i){return '<tr><td>'+escapeHtml(ownName(r.o))+'</td><td>'+escapeHtml(r.lb)+'</td><td class="mono'+(trigMiss(r.t)?' miss':'')+'">'+escapeHtml(fmtB(r.t,r.k))+(trigMiss(r.t)?' (device not connected)':'')+'</td><td><button class="btn" data-e="'+i+'">Edit</button></td></tr>'}).join('')+'</tbody></table>':'<p class="mute" style="margin:0">No MIDI triggers are set. Use the cog next to an action or parameter to add one.</p>')+'</div>';
    var d=dialog('MIDI triggers',760,h,[{label:'Close',primary:true}]);
    d.body.querySelectorAll('[data-e]').forEach(function(b){b.addEventListener('click',function(){var r=rows[+b.dataset.e];d.close();openTrig(r.o,r.k,r.lb)})});
  }
  // ---------- wire gain: -inf up to +12 dB, 0 dB (unchanged) at 75% of the slider's travel ----------
  var G_OFF=-200;  // stored for -inf; the engine treats anything at or below -100 dB as silence
  function gOff(db){return db<=-100}
  function gToX(db){return gOff(db)?0:db>=0?0.75+0.25*Math.min(db,12)/12:0.01+0.74*(1-Math.sqrt(Math.max(-72,db)/-72))}
  function gFromX(x){x=Math.max(0,Math.min(1,x));return x<0.01?G_OFF:x<=0.75?-72*Math.pow((0.75-x)/0.74,2):12*(x-0.75)/0.25}
  function gText(db){return gOff(db)?'-inf dB':(Math.round(db*10)/10).toFixed(1)+' dB'}
  function gShow(c){
    mons.forEach(function(m){if(m.c===c&&m.gs){m.gs.value=Math.round(gToX(c.gain||0)*1000);m.gs.setAttribute('aria-valuetext',gText(c.gain||0));m.go.textContent=gText(c.gain||0).replace(' dB','')}});
    if(selWire!==c.id)return;var r=document.getElementById('wgain'),o=document.getElementById('wgaino');
    if(r)r.value=Math.round(gToX(c.gain||0)*1000);if(o)o.textContent=gText(c.gain||0);if(r)r.setAttribute('aria-valuetext',gText(c.gain||0));
  }
  function setGain(c,db){
    db=gOff(db)?G_OFF:Math.round(Math.max(-72,Math.min(12,db))*10)/10;
    if(c.gain===db)return;c.gain=db;gShow(c);markDirty();
    api.call('wire.setGain',{id:c.id,db:db}).catch(function(){});
  }
  // a controller or pitch bend on "any value" sets the gain along the slider's curve; any other trigger mutes or restores it
  function fireGain(c,b,m){
    if((b.type==='cc'||b.type==='pb')&&b.val==='any'){setGain(c,gFromX(b.type==='cc'?m.val/127:(m.val+8192)/16383));return}
    if(!edge(b,m))return;
    if(gOff(c.gain||0)){setGain(c,c._pre===undefined?0:c._pre);say('Wire unmuted')}
    else{c._pre=c.gain||0;setGain(c,G_OFF);say('Wire muted')}
  }
  function fire(o,k,want){
    if(o===G){if(k==='tap')tapTempo();else if(k==='closeall')closeAllGuis();return}
    if(o.pa){if(k==='enable'){if(want!==undefined&&!!o.en===want)return;o.en=want===undefined?!o.en:want;say('Wire '+(o.en?'enabled':'disabled'));if(selWire===o.id)inspect();drawWires()}return}
    if(k==='power'||k==='bypass'||k==='gui')act(o,k,true,want);
  }
  function closeAllGuis(){api.call('gui.closeAll').then(function(){nodes.forEach(function(n){n.guiOpen=false;if(!n.io)refresh(n)})}).catch(function(){})}
  // does this message trigger b? A press fires once: a note on, a program change, an exact controller value, or an "any value" controller crossing 64.
  function edge(b,m){
    if(b.type==='pc')return true;
    if(b.type==='note')return m.val>0;  // a note press, whatever its velocity (a release arrives as velocity 0)
    if(b.act&&b.val==='any')return true;  // On/Off with "any": every value, except one the other trigger of the pair uses (see shadowed)
    if(b.val!=='any')return m.val===b.val;
    var prev=b._prev===undefined?(b.type==='pb'?-1:0):b._prev;b._prev=m.val;
    return b.type==='pb'?(m.val>=0&&prev<0):(m.val>=64&&prev<64);
  }
  // Parameters: a controller or pitch bend on "any value" sets the parameter to the value it sends; any other trigger flips it between 0 and 1.
  var parQ={};
  function parRow(n,id){if(selNode!==n.id)return null;var rs=document.querySelectorAll('#paramlist .prm[data-pid]');for(var i=0;i<rs.length;i++)if(rs[i].dataset.pid===String(id))return rs[i];return null}
  function parOf(n,id){return (n.params||[]).filter(function(p){return String(p.id)===String(id)})[0]}
  function parSet(n,id,v){
    v=Math.max(0,Math.min(1,v));var key=n.id+'|'+id,first=!parQ[key];parQ[key]={v:v};
    var r=parRow(n,id),p=parOf(n,id);
    if(r){var rg=r.querySelector('input[type=range]');if(rg)rg.value=Math.round(v*1000)}
    if(p)p.value=v;
    markDirty();
    if(first)requestAnimationFrame(function(){var q=parQ[key];delete parQ[key];
      api.call('plugin.setParam',{nodeId:n.eid,id:id,value:q.v}).then(function(res){var rr=parRow(n,id),pp=parOf(n,id);if(pp)pp.text=res.text;if(rr)rr.querySelector('output').textContent=res.text}).catch(function(){})});
  }
  function parToggle(n,id){
    (n.params?Promise.resolve(n.params):api.call('plugin.params',{nodeId:n.eid}).then(function(ps){n.params=ps;return ps})).then(function(){var p=parOf(n,id);parSet(n,id,p&&p.value>=0.5?0:1)}).catch(function(){});
  }
  function firePar(n,id,b,m){
    if(n.eid===undefined||n.missing)return;
    if((b.type==='cc'||b.type==='pb')&&b.val==='any'){parSet(n,id,b.type==='cc'?m.val/127:(m.val+8192)/16383);return}
    if(edge(b,m))parToggle(n,id);
  }
  function shadowed(arr,b,m){return !!b.act&&b.val==='any'&&arr.some(function(x){return x!==b&&x.act&&x.act!==b.act&&x.type===b.type&&x.num===b.num&&x.val===m.val})}
  function dispatchMidi(msgs){
    msgs.forEach(function(m){
      allOwners().forEach(function(o){Object.keys(o.learn||{}).forEach(function(k){trigs(o,k).forEach(function(b,_i,arr){
        if(b.type!==m.type)return;
        if(b.dev!=='any'&&b.dev!==m.device)return;
        if(b.ch!=='any'&&b.ch!==m.ch)return;
        if(b.type!=='pb'&&b.num!==m.num)return;
        if(k.indexOf('p:')===0){firePar(o,k.slice(2),b,m);return}
        if(o.pa&&k==='gain'){fireGain(o,b,m);return}
        if(shadowed(arr,b,m))return;
        if(edge(b,m))fire(o,k,b.act==='on'?true:b.act==='off'?false:undefined);
      })})});
    });
  }
  api.on(function(name,p){
    if(name!=='midi.messages')return;
    if(LS){
      if(!LS.got&&p.messages.length){var m=p.messages[0];LS.got={dev:m.device,ch:m.ch,type:m.type,num:m.type==='pb'?null:m.num,val:m.type==='pc'?null:m.val};LS.sel=0;renderLearn()}
      return;
    }
    dispatchMidi(p.messages);
  });
  function escapeHtml(s){return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}

  // ---------- inspector ----------
  function inspect(){
    var c=selWire&&wireById(selWire),n=byId(selNode);
    Object.keys(els).forEach(function(k){els[k].classList.toggle('sel',k===selNode||multi.indexOf(k)>-1)});
    if(c){inspectWire(c);return}
    if(!n){insp.innerHTML='<h3>Nothing selected</h3><p class="mute">Click a node or a wire chip to see its properties.</p><h3 style="margin-top:14px">MIDI triggers</h3><div class="mute" style="font-size:11.5px;margin-bottom:4px">Global actions</div><table>'+lrow(G,'tap','Set tempo (tap tempo)')+lrow(G,'closeall','Close all plugin windows')+'</table>';
      return}
    if(n.io){insp.innerHTML='<h3>Device node</h3><h2></h2><p class="mute">Hardware connection. Change devices and channels in Audio and MIDI settings.</p><button class="btn" id="opensettings">Audio and MIDI settings...</button>';insp.querySelector('h2').textContent=n.t;$('opensettings').addEventListener('click',openSettings);return}
    var h='<div style="display:flex;gap:6px;align-items:center;margin-bottom:12px"><input type="text" id="pname" class="nameinput" maxlength="40" autocomplete="off" aria-label="Plugin name">'+(n.gui&&!n.missing?guiBtn(n):'')+'</div><div style="margin:-4px 0 12px"><button class="btn" id="dupbtn" title="Add a copy of this plugin with the same settings, name suffix and wires">Duplicate plugin</button></div>';
    if(n.crashed){h+='<p class="status-warn">This plugin crashed the audio engine, so Rigorous switched it off. Its wires and its last saved settings are kept when you save. Restart Rigorous and open the project again to try loading it again, or delete it.</p><p class="mono mute" style="font-size:11.5px;word-break:break-all">'+escapeHtml(n.path||'')+'</p>'}
    else if(n.missing){h+='<p class="status-warn">This plugin could not be loaded. Its wires and settings are kept when you save.</p><p class="mono mute" style="font-size:11.5px;word-break:break-all">'+escapeHtml(n.path||'')+'</p><p class="mute" style="font-size:12px">'+escapeHtml(n.error||'')+'</p>'}
    else{
      if(n.ob&&n.ob.length>1){var cur=n.osh||n.auto;
        h+='<h3>Outputs</h3><div class="row"><label for="oshow">Outputs shown</label><select id="oshow">'+n.ob.map(function(end,i){return '<option value="'+end+'"'+(end===cur?' selected':'')+'>'+(i+1)+(i?' outputs':' output')+' ('+end+' ch)</option>'}).join('')+'</select></div><p class="mute" style="font-size:11.5px;margin-top:0">A plugin cannot tell Rigorous which outputs it has switched on, so choose here the same number as in the plugin. Wires to hidden outputs are kept.</p>';
      }
      if(n.gui)h+='<h3 style="margin-top:12px">MIDI triggers</h3><table>'+lrow(n,'gui','Open GUI')+'</table>';
      h+='<h3 id="phdr" role="button" tabindex="0" aria-expanded="'+!!n.pOpen+'" style="margin-top:12px;cursor:pointer;user-select:none"></h3><div id="pbody"'+(n.pOpen?'':' hidden')+'><input type="search" id="pfilter" placeholder="Filter parameters" aria-label="Filter parameters" style="margin-bottom:6px"><div id="paramlist"><p class="mute" style="font-size:12px">Loading...</p></div></div>';
    }
    insp.innerHTML=h;
    var pn=$('pname');
    pn.value=dispName(n);pn.placeholder=n.t;pn.title='Plugin: '+n.t;
    pn.addEventListener('focus',function(){pn.select()});
    pn.addEventListener('input',function(){var v=pn.value.trim();n.name=(v===''||v===n.t)?'':pn.value;var t=els[n.id].querySelector('.n');t.textContent=dispName(n);t.title=n.name?'Plugin: '+n.t:'';markDirty()});
    pn.addEventListener('blur',function(){if(pn.value.trim()==='')pn.value=n.t});
    $('dupbtn').addEventListener('click',function(){duplicatePlugin(n)});
    var osel=$('oshow');
    if(osel)osel.addEventListener('change',function(){
      var v=+osel.value;n.osh=v===n.auto?0:v;
      var k=0;n.outs.forEach(function(p){if(p.type==='audio')p.on=k++<v});
      markDirty();refresh(n);
    });
    var ph=$('phdr');
    if(ph){
      var setHdr=function(){ph.textContent=(n.pOpen?'\u25BE ':'\u25B8 ')+'Parameters'+(n.params?' ('+paramItems(n).length+')':'');ph.setAttribute('aria-expanded',!!n.pOpen);$('pbody').hidden=!n.pOpen};
      n.setHdr=setHdr;setHdr();
      var tog=function(){n.pOpen=!n.pOpen;setHdr()};
      ph.addEventListener('click',tog);ph.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();tog()}});
    }
    if(!n.missing)loadParams(n);
  }
  function loadParams(n){
    api.call('plugin.params',{nodeId:n.eid}).then(function(ps){
      if(selNode!==n.id||!$('paramlist'))return;
      n.params=ps;
      if(n.bypId!==undefined){var bp=parOf(n,n.bypId);if(bp&&(bp.value>=0.5)!==!!n.bypass){n.bypass=bp.value>=0.5;renderNode(n)}}  // the plugin's window may have changed it
      if(n.setHdr)n.setHdr();renderParams(n,'');
      $('pfilter').addEventListener('input',function(e){renderParams(n,e.target.value.toLowerCase())});
    }).catch(function(e){if($('paramlist'))$('paramlist').innerHTML='<p class="status-warn">'+escapeHtml(e.message)+'</p>'});
  }
  // Power and Bypass come first. The Bypass switch sets the plugin's own Bypass parameter when it has one (which is then not listed twice).
  // A parameter that picks a preset or program gets no trigger button: a controller sweeping it would load presets one after another.
  function isProgramPar(p){return !!p.program||/^s*(program|preset)s?s*$/i.test(p.name)}
  function isBypassPar(p){return /^\s*bypass\s*$/i.test(p.name)}
  function paramItems(n){
    var a=[{key:'power',name:'Power',tog:'power'},{key:'bypass',name:'Bypass',tog:'bypass'}];
    (n.params||[]).forEach(function(p){if(!isBypassPar(p))a.push({key:'p:'+p.id,name:p.name,p:p})});
    return a;
  }
  function renderParams(n,q){
    var box=$('paramlist');if(!box)return;
    var list=paramItems(n).filter(function(it){return !q||it.name.toLowerCase().indexOf(q)>-1});
    if(!list.length){box.innerHTML='<p class="mute" style="font-size:12px">No parameters match.</p>';return}
    var shown=list.slice(0,150);
    box.innerHTML=shown.map(function(it,i){
      if(it.tog)return '<div class="prm tg"><label for="pp'+i+'"><input id="pp'+i+'" type="checkbox"'+(n[it.tog]?' checked':'')+'> '+it.name+'</label><output>'+(n[it.tog]?'On':'Off')+'</output>'+cogBtn(n,it.key,it.name)+'</div>';
      var p=it.p;return '<div class="prm" data-pid="'+escapeHtml(String(p.id))+'"><label for="pp'+i+'" title="'+escapeHtml(p.name)+'">'+escapeHtml(p.name)+'</label><output id="po'+i+'">'+escapeHtml(p.text||'')+'</output>'+(isProgramPar(p)?'<span></span>':cogBtn(n,it.key,p.name))+'<input id="pp'+i+'" type="range" min="0" max="1000" value="'+Math.round(p.value*1000)+'"></div>'}).join('')+(list.length>shown.length?'<p class="mute" style="font-size:11.5px">'+(list.length-shown.length)+' more: use the filter.</p>':'');
    shown.forEach(function(it,i){
      if(it.tog){$('pp'+i).addEventListener('change',function(){act(n,it.tog)});return}
      var p=it.p,r=$('pp'+i),busy=false;
      r.addEventListener('input',function(){p.value=r.value/1000;if(busy)return;busy=true;requestAnimationFrame(function(){busy=false;
        api.call('plugin.setParam',{nodeId:n.eid,id:p.id,value:p.value}).then(function(res){p.text=res.text;var o=$('po'+i);if(o)o.textContent=res.text}).catch(function(){});markDirty()})})});
  }

  // ---------- add, remove and place plugins ----------
  function freePos(){
    var rects=nodes.map(function(n){var e=els[n.id];return {x:n.x,y:n.y,w:(e&&e.offsetWidth)||180,h:(e&&e.offsetHeight)||160}});
    for(var y=40;y<4000;y+=60)for(var x=240;x<4000;x+=230){
      var ok=rects.every(function(r){return x+190<r.x||x>r.x+r.w+20||y+170<r.y||y>r.y+r.h+20});
      if(ok)return [x,y];
    }
    return [240,40];
  }
  function newNode(o){
    o.power=o.power!==false;o.bypass=!!o.bypass;o.guiOpen=false;o.learn=normL(o.learn);
    if(/^n\d+$/.test(o.id||''))nid=Math.max(nid,+o.id.slice(1)+1);  // a placeholder keeps its saved id: new nodes must not reuse it
    nodes.push(o);renderNode(o);return o;
  }
  // A plugin may have many output buses (a router has up to 16 stereo ones). A host cannot be told which the plugin has switched
  // on, so by default only the buses the plugin declares as on by default are shown; "Outputs shown" in the inspector changes it.
  function pluginPorts(info,shown){
    var ins=ch('i',info.inLabels||[],'audio'),labels=info.outLabels||[];
    if(info.acceptsMidi)ins.unshift({id:'m0',label:'MIDI',type:'midi',on:true});
    var lim=shown||info.autoOut||labels.length,off=[];
    labels.forEach(function(l,i){if(i>=lim)off.push(i)});
    var outs=ch('o',labels,'audio',off);
    if(info.producesMidi)outs.unshift({id:'mo0',label:'MIDI',type:'midi',on:true});  // not 'm0': a port's dot is found by its id within the node, and the MIDI input is 'm0'
    return {ins:ins,outs:outs};
  }
  function dpiSetting(desc,info,saved){
    if(saved&&saved.selfDpi!==undefined)return !!saved.selfDpi;
    var m=settings.selfDpi||{};if(m[desc.uid]!==undefined)return !!m[desc.uid];
    return /soundtoys/i.test(info.vendor||desc.vendor||'');
  }
  // adding one plugin by hand shows the spinner too (a project load already has its own)
  function addPlugin(desc,x,y,saved){
    var own=!project.loading;if(own)busy(true,'Loading plugin '+(desc.name||'')+'...');
    if(!saved&&own)addRecentPlugin(desc);
    return addPluginRaw(desc,x,y,saved).then(function(r){if(own)busy(false);return r},function(e){if(own)busy(false);throw e});
  }
  function addPluginRaw(desc,x,y,saved){
    // a plugin that crashed the engine (just now, or while loading earlier this session) is not loaded again: it stays as a placeholder
    if(saved&&!saved.dup&&(saved.crashed||quarantine[desc.path]))return Promise.resolve(crashedPlaceholder(saved,desc));
    var p0={format:desc.format,path:desc.path,uid:desc.uid};
    return api.call('plugin.add',p0).then(function(info){
      var ports=pluginPorts(info,saved&&saved.outShown),pos=x===undefined?freePos():[x,y];
      var n=newNode({id:(saved&&saved.id)||('n'+(nid++)),eid:info.nodeId,t:info.name||desc.name,f:desc.format,gui:info.hasGui,path:desc.path,uid:desc.uid,x:Math.round(pos[0]),y:Math.round(pos[1]),ins:ports.ins,outs:ports.outs,sh:(saved&&saved.chH)||0,ob:info.outBusEnds||[],auto:info.autoOut||0,osh:(saved&&saved.outShown)||0,vendor:info.vendor||'',selfDpi:dpiSetting(desc,info,saved),
        name:saved&&saved.name||'',power:saved?saved.power!==false:true,bypass:saved&&saved.bypass,learn:saved&&saved.learn||{},guiPos:saved&&saved.guiPos});
      if(n.id.match(/^n\d+$/))nid=Math.max(nid,+n.id.slice(1)+1);
      var st=saved&&saved.state?api.call('plugin.setState',{nodeId:n.eid,state:saved.state}).catch(function(){}):Promise.resolve();
      // A plugin with its own Bypass parameter does its own bypassing: Bypass in Rigorous then sets that parameter and the engine's pass-through stays off.
      return st.then(function(){return api.call('plugin.params',{nodeId:n.eid}).then(function(ps){n.params=ps;var b=ps.filter(isBypassPar)[0];if(b){n.bypId=b.id;n.bypass=b.value>=0.5}}).catch(function(){})}).then(function(){
        if(!n.power||(n.bypass&&n.bypId===undefined))api.call('plugin.flags',{nodeId:n.eid,power:n.power,bypass:n.bypId===undefined&&!!n.bypass}).catch(function(){});
        if(els[n.id])renderNode(n);
        markDirty();return n});
    }).catch(function(e){
      if(saved&&!saved.dup&&/engine stopped/.test(e.message))return crashedPlaceholder(saved,desc);  // the engine crashed while loading it
      if(saved&&!saved.dup){
        var n=newNode({id:saved.id,t:saved.title||desc.name,f:desc.format,gui:false,missing:1,path:desc.path,uid:desc.uid,error:e.message,x:saved.x,y:saved.y,ins:(saved.ports&&saved.ports.ins)||[],outs:(saved.ports&&saved.ports.outs)||[],name:saved.name||'',power:saved.power!==false,learn:saved.learn||{},state:saved.state});
        return n;
      }
      fail('Could not load '+desc.name+': '+e.message);return null;
    });
  }
  // The next free "Name (2)" among the plugin names on the canvas.
  function copyName(n){
    var base=dispName(n).replace(/\s+\(\d+\)$/,''),used={};
    nodes.forEach(function(x){used[dispName(x)]=1});
    for(var k=2;;k++){var c=base+' ('+k+')';if(!used[c])return c}
  }
  // Duplicate: the copy has the same plugin state, power, bypass and output setting, a numbered name, and the same wires as the
  // original (inputs and outputs). MIDI triggers are not copied: two plugins answering one controller is rarely wanted.
  function duplicatePlugin(n){
    if(n.io||n.missing)return;
    var btn=$('dupbtn');if(btn)btn.disabled=true;
    var desc={format:n.f,path:n.path,uid:n.uid,name:n.t};
    busy(true,'Duplicating '+dispName(n)+'...');
    api.call('plugin.getState',{nodeId:n.eid}).catch(function(){return {}}).then(function(r){
      var saved={dup:1,state:(r&&r.state)||'',name:copyName(n),power:n.power,bypass:n.bypass,outShown:n.osh,chH:n.sh,selfDpi:n.selfDpi,learn:{}};
      var h=els[n.id]?els[n.id].offsetHeight:150;
      return addPluginRaw(desc,n.x,n.y+h+28,saved);
    }).then(function(c){
      busy(false);
      if(!c){if(btn)btn.disabled=false;return}
      var from=conns.filter(function(w){return w.a===n.id||w.b===n.id});
      from.forEach(function(w){
        var f=w.filter?JSON.parse(JSON.stringify(w.filter)):undefined;
        var k=w.b===n.id?link(w.a,w.pa.slice(),c.id,w.pb.slice(),w.type,f):link(c.id,w.pa.slice(),w.b,w.pb.slice(),w.type,f);
        k.en=w.en;k.gain=w.gain||0;
      });
      selNode=c.id;multi=[];selWire=null;
      drawWires();inspect();markDirty();
      say('Duplicated '+dispName(n)+' as '+dispName(c)+(from.length?' with '+from.length+' wire'+(from.length>1?'s':''):''));
    }).catch(function(e){busy(false);if(btn)btn.disabled=false;fail('Could not duplicate '+dispName(n)+': '+e.message)});
  }
  function crashedPlaceholder(saved,desc){
    return newNode({id:saved.id,t:saved.title||desc.name,f:desc.format,gui:false,missing:1,crashed:1,path:desc.path,uid:desc.uid,error:'',x:saved.x,y:saved.y,ins:(saved.ports&&saved.ports.ins)||[],outs:(saved.ports&&saved.ports.outs)||[],name:saved.name||'',power:saved.power!==false,learn:saved.learn||{},state:saved.state});
  }
  function removeNodeUi(n){
    if(n.guiOpen&&n.eid!==undefined)api.call('plugin.guiClose',{nodeId:n.eid}).catch(function(){});
    if(!n.io&&n.eid!==undefined)api.call('plugin.remove',{nodeId:n.eid}).catch(function(){});
    if(els[n.id]){els[n.id].remove();delete els[n.id]}
    nodes=nodes.filter(function(x){return x!==n});
    conns=conns.filter(function(c){return c.a!==n.id&&c.b!==n.id});
    if(selNode===n.id)selNode='';multi=multi.filter(function(i){return i!==n.id});if(selWire&&!wireById(selWire))selWire=null;
    purgeMons();markDirty();
  }

  // delete confirmation (in-page modal)
  var cdlg=$('cdlg');
  // a plugin with no wires and no MIDI triggers has nothing to lose, so it goes without asking
  function isBare(n){
    if(conns.some(function(c){return c.a===n.id||c.b===n.id}))return false;
    return !Object.keys(n.learn||{}).some(function(k){return trigs(n,k).length>0});
  }
  function askDelete(n){if(!pref('confirmDelete')||isBare(n)){removeNodeUi(n);say(dispName(n)+' deleted');inspect();drawWires();return}delId=n.id;$('cmsg').textContent='Delete "'+dispName(n)+'" and its wires? Its settings and state are lost unless you reopen a saved project.';cdlg.classList.add('on');$('ccancel').focus()}
  function closeC(){cdlg.classList.remove('on');delId=null}
  $('ccancel').addEventListener('click',closeC);
  cdlg.addEventListener('click',function(e){if(e.target===cdlg)closeC()});
  $('cok').addEventListener('click',function(){
    var n=byId(delId);if(!n)return closeC();
    removeNodeUi(n);say(dispName(n)+' deleted');closeC();inspect();drawWires();
  });
  document.addEventListener('click',function(e){
    var b=e.target.closest('.wb[data-k],.gear[data-k],[data-a]');if(!b||!b.dataset.n)return;var n=ownerOf(b.dataset.o||'n',b.dataset.n);if(!n)return;
    if(b.dataset.a==='trig')openTrig(n,b.dataset.k,b.dataset.lb);
    else if(b.dataset.k==='delete')askDelete(n);else if(b.dataset.k==='devpower')toggleDevice(n);else if(b.dataset.k==='monitor')openMonitor(n.id.indexOf('midi')===0?'midi':'audio',devMon(n));else act(n,b.dataset.k);
  });
  document.addEventListener('contextmenu',function(e){var b=e.target.closest('.wb[data-k],.gear[data-k]');if(b&&(b.dataset.k==='power'||b.dataset.k==='bypass'||b.dataset.k==='gui')){e.preventDefault();openTrig(byId(b.dataset.n),b.dataset.k)}});
  function lrow(n,k,label){
    return '<tr><td>'+label+'</td><td style="text-align:right;white-space:nowrap">'+cogBtn(n,k,label)+'</td></tr>';
  }
  function midiPorts(id,side){var n=byId(id);return n?(side==='out'?n.outs:n.ins).filter(function(p){return p.type==='midi'}).length:0}
  function chName(id,pid){var p=findPort(id,pid);return p?p.label:pid}
  function nopt(){var s='';for(var q=0;q<128;q++)s+='<option value="'+q+'">'+nn(q)+' · '+q+'</option>';return s}
  function inspectWire(c){
    var h='<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px"><span class="tag" style="color:var(--'+(c.type==='midi'?'midi':'audio')+')">'+(c.type==='midi'?'MIDI':'Audio')+'</span><span style="display:flex;align-items:center;gap:10px"><label style="display:flex;align-items:center;gap:6px;cursor:pointer">Enabled<input type="checkbox" id="wen" aria-label="Wire enabled"'+(c.en?' checked':'')+'></label><button class="btn monbtn" id="wmon" title="'+(c.type==='midi'?'MIDI monitor':'Audio monitor')+' (opens in its own window)" aria-label="'+(c.type==='midi'?'MIDI monitor':'Audio monitor')+'" style="padding:3px 6px">'+MONI+'</button></span></div><h2 style="margin:0 0 6px"><span id="wt" style="font-size:14px"></span></h2>';
    h+='<p class="mono mute" id="wch" style="margin:0 0 10px"></p>';
    if(c.type==='midi'){
      h+='<fieldset style="margin-top:10px"><legend>MIDI filters</legend>'+
        '<div class="row inl"><label for="fch">MIDI channel</label><select id="fch"><option value="any">Any</option>'+[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16].map(function(i){return '<option value="'+i+'">'+i+'</option>'}).join('')+'</select></div>'+
        '<div class="nrange"><label for="flo">Lowest<select id="flo">'+nopt()+'</select></label><label for="fhi">Highest<select id="fhi">'+nopt()+'</select></label></div>'+
        '<div class="piano" id="piano"><span class="pdim l" id="pdl"></span><span class="pdim r" id="pdr"></span><span class="phd" id="phl" role="slider" tabindex="0" aria-label="Lowest note" aria-valuemin="0" aria-valuemax="127"></span><span class="phd" id="phh" role="slider" tabindex="0" aria-label="Highest note" aria-valuemin="0" aria-valuemax="127"></span></div>'+
        '<div class="row"><label for="ftr">Transpose <output id="ftro" class="mono"></output></label><input id="ftr" type="range" min="-24" max="24" value="0" style="width:100%;accent-color:var(--sel)"></div>'+
        '<div class="mute" style="font-size:12px;margin:6px 0">Allow MIDI events</div><div class="supp"><label><input type="checkbox" id="s-pc"> Program changes</label><label><input type="checkbox" id="s-cc"> Controllers (CC)</label><label><input type="checkbox" id="s-pb"> Pitch bend</label><label><input type="checkbox" id="s-notes"> Notes</label></div>'+
        '<button class="btn" id="freset" style="margin-top:10px">Reset filters</button></fieldset>';
    }
    if(c.type==='audio')h+='<div class="row" style="margin-top:14px"><label for="wgain">Gain <output id="wgaino" class="mono"></output></label><input id="wgain" type="range" min="0" max="1000" value="750" aria-valuetext="0.0 dB" title="Gain: -inf to +12 dB. Double-click to reset to 0 dB." style="width:100%;accent-color:var(--sel)"></div>';
    h+='<h3 style="margin-top:14px">MIDI triggers</h3><table>'+lrow(c,'enable','Enable/disable')+(c.type==='audio'?lrow(c,'gain','Gain'):'')+'</table>';
    h+='<button class="btn danger" id="wdel" style="margin-top:12px;width:100%">Delete wire</button>';
    insp.innerHTML=h;
    document.getElementById('wt').textContent=dispName(byId(c.a))+' → '+dispName(byId(c.b));
    var wchEl=document.getElementById('wch');
    document.getElementById('wch').textContent=c.type==='midi'?(midiPorts(c.a,'out')>1||midiPorts(c.b,'in')>1?c.pa.map(function(p){return chName(c.a,p)}).join(', ')+' → '+c.pb.map(function(p){return chName(c.b,p)}).join(', '):''):(c.pa.length===1&&c.pb.length===2)?chName(c.a,c.pa[0])+' → '+c.pb.map(function(q){return chName(c.b,q)}).join(' + ')+' (mono signal sent to both)':c.pa.map(function(p,i){return chName(c.a,p)+' → '+chName(c.b,c.pb[Math.min(i,c.pb.length-1)])}).join(',  ');
    wchEl.hidden=!wchEl.textContent;
    if(c.type==='audio'){var wg=document.getElementById('wgain');gShow(c);
      wg.addEventListener('input',function(){setGain(c,gFromX(+wg.value/1000))});
      wg.addEventListener('dblclick',function(){setGain(c,0)})}
    document.getElementById('wmon').addEventListener('click',function(){openMonitor(c.type==='midi'?'midi':'audio',c)});
    document.getElementById('wen').addEventListener('change',function(e){c.en=e.target.checked;say('Wire '+(c.en?'enabled':'disabled'));drawWires()});
    document.getElementById('wdel').addEventListener('click',function(){conns=conns.filter(function(x){return x!==c});selWire=null;say('Wire deleted');purgeMons();inspect();drawWires()});
    if(c.type==='midi'){
      var fch=document.getElementById('fch'),flo=document.getElementById('flo'),fhi=document.getElementById('fhi'),ftr=document.getElementById('ftr'),f=c.filter;
      function show(){fch.value=f.ch;flo.value=f.lo;fhi.value=f.hi;ftr.value=f.tr;['pc','cc','pb','notes'].forEach(function(k){document.getElementById('s-'+k).checked=f.allow[k]});keys()}
      function keys(){pianoShow(f);document.getElementById('ftro').textContent=(f.tr>0?'+':'')+f.tr+' semitones'}
      pianoInit(f,function(lo,hi){f.lo=lo;f.hi=hi;show();drawWires();say('MIDI filters: '+(fsum(f)||'none'),{key:'filters'})});
      function save(){f.ch=fch.value;f.lo=+flo.value;f.hi=+fhi.value;if(f.lo>f.hi){if(this===flo)f.hi=f.lo;else f.lo=f.hi}f.tr=+ftr.value;
        ['pc','cc','pb','notes'].forEach(function(k){f.allow[k]=document.getElementById('s-'+k).checked});show();drawWires();say('MIDI filters: '+(fsum(f)||'none'),{key:'filters'})}
      [fch,flo,fhi,ftr].forEach(function(e){e.addEventListener('input',save)});
      ['pc','cc','pb','notes'].forEach(function(k){document.getElementById('s-'+k).addEventListener('change',save)});
      document.getElementById('freset').addEventListener('click',function(){c.filter=dflt();inspect();drawWires()});
      show();
    }
  }
  function inspectPlaceholder(){}
  stage.addEventListener('click',function(e){var c=e.target.closest('.wchip');if(c&&e.detail===0)selectWire(+c.dataset.c)}); /* keyboard activation; mouse uses pointerdown */
  stage.addEventListener('scroll',drawWires,true);
  /* resizable layout: splitters, fluid stage */
  (function(){
    var app=document.getElementById('app'),cv=document.getElementById('canvas'),zm=document.getElementById('zoomer'),ZMIN=0.25,ZMAX=2;
    function fit(){
      var mx=0,my=0;
      nodes.forEach(function(n){var e=els[n.id];if(!e)return;mx=Math.max(mx,n.x+e.offsetWidth);my=Math.max(my,n.y+e.offsetHeight)});
      // The stage covers the nodes, or the whole canvas if that is bigger. "The whole canvas" is left to CSS (min-width and min-height of
      // 100% on the zoomer, and 100% / zoom on the stage) and not measured here: clientWidth and clientHeight are rounded and change when
      // a scrollbar appears, so sizing from them made the stage a fraction of a pixel too big, which showed a scrollbar, which changed the
      // size, which removed it again: the scrollbars flickered on every frame.
      stage.style.width='max('+(mx+40)+'px, calc(100% / '+zoom+'))';stage.style.height='max('+(my+40)+'px, calc(100% / '+zoom+'))';stage.style.transform='scale('+zoom+')';
      zm.style.width=(mx+40)*zoom+'px';zm.style.height=(my+40)*zoom+'px';
      document.getElementById('zval').textContent=Math.round(zoom*100)+'%';
      document.getElementById('zout').disabled=zoom<=ZMIN+1e-6;document.getElementById('zin').disabled=zoom>=ZMAX-1e-6;
    }
    function setZoom(z,keepView){
      z=Math.max(ZMIN,Math.min(ZMAX,z));
      var cx=(cv.scrollLeft+cv.clientWidth/2)/zoom,cy=(cv.scrollTop+cv.clientHeight/2)/zoom;
      zoom=z;fit();
      if(keepView){cv.scrollLeft=cx*zoom-cv.clientWidth/2;cv.scrollTop=cy*zoom-cv.clientHeight/2}
      drawWires();
    }
    function fitAll(){
      var x0=1e9,y0=1e9,x1=0,y1=0;
      nodes.forEach(function(n){var e=els[n.id];if(!e)return;x0=Math.min(x0,n.x);y0=Math.min(y0,n.y);x1=Math.max(x1,n.x+e.offsetWidth);y1=Math.max(y1,n.y+e.offsetHeight)});
      if(x1<=x0)return;
      var pad=30,bw=x1-x0+pad*2,bh=y1-y0+pad*2;
      zoom=Math.max(ZMIN,Math.min(1,cv.clientWidth/bw,cv.clientHeight/bh));
      fit();cv.scrollLeft=Math.max(0,(x0-pad)*zoom);cv.scrollTop=Math.max(0,(y0-pad)*zoom);drawWires();
    }
    document.getElementById('zin').addEventListener('click',function(){setZoom(zoom*1.25,true)});
    document.getElementById('zout').addEventListener('click',function(){setZoom(zoom/1.25,true)});
    document.getElementById('zfit').addEventListener('click',fitAll);window.phFitAll=fitAll;
    window.phFit=fit;
    function split(id,v,sign,min,max,def){
      var el=document.getElementById(id);
      function set(px){px=Math.max(min,Math.min(max,px));app.style.setProperty(v,px+'px');fit();drawWires()}
      function cur(){return parseFloat(getComputedStyle(app).getPropertyValue(v))||def}
      el.addEventListener('pointerdown',function(e){var x0=e.clientX,w0=cur();el.classList.add('on');el.setPointerCapture(e.pointerId);
        function mv(ev){set(w0+sign*(ev.clientX-x0))}
        function up(){el.classList.remove('on');el.removeEventListener('pointermove',mv);el.removeEventListener('pointerup',up);el.removeEventListener('pointercancel',up)}
        el.addEventListener('pointermove',mv);el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);e.preventDefault()});
      el.addEventListener('keydown',function(e){var d=e.key==='ArrowLeft'?-16:e.key==='ArrowRight'?16:0;if(d){set(cur()+sign*d);e.preventDefault()}});
      el.addEventListener('dblclick',function(){set(def)});
    }
    split('sp1','--sw',1,236,460,250);split('sp2','--iw',-1,200,520,270);
    // remember pane layout between runs
    var LK='rigorous.layout',lay={};
    try{lay=JSON.parse(localStorage.getItem(LK)||'{}')||{}}catch(e){lay={}}
    function saveLay(){
      lay.sw=parseFloat(app.style.getPropertyValue('--sw'))||lay.sw;lay.iw=parseFloat(app.style.getPropertyValue('--iw'))||lay.iw;
      lay.hs=app.classList.contains('hs');lay.hi=app.classList.contains('hi');
      try{localStorage.setItem(LK,JSON.stringify(lay))}catch(e){}
    }
    function applyLay(){
      if(lay.sw)app.style.setProperty('--sw',lay.sw+'px');if(lay.iw)app.style.setProperty('--iw',lay.iw+'px');
      app.classList.toggle('hs',!!lay.hs);app.classList.toggle('hi',!!lay.hi);
      var ts=document.getElementById('tglSide'),ti=document.getElementById('tglInsp');
      ts.setAttribute('aria-pressed',lay.hs?'false':'true');ti.setAttribute('aria-pressed',lay.hi?'false':'true');
      ts.textContent=lay.hs?'▶':'◀';ti.textContent=lay.hi?'◀':'▶';
      sbw();
    }
    function sbw(){app.style.setProperty('--sbw',(cv.offsetWidth-cv.clientWidth)+'px')}
    window.addEventListener('resize',sbw);
    applyLay();
    function tgl(id,cls){document.getElementById(id).addEventListener('click',function(){app.classList.toggle(cls);saveLay();applyLay();fit();drawWires()})}
    tgl('tglSide','hs');tgl('tglInsp','hi');
    ['sp1','sp2'].forEach(function(id){document.getElementById(id).addEventListener('pointerup',saveLay);document.getElementById(id).addEventListener('keyup',saveLay);document.getElementById(id).addEventListener('dblclick',saveLay)});
    if(window.ResizeObserver)new ResizeObserver(function(){fit();drawWires();sbw()}).observe(cv);else window.addEventListener('resize',function(){fit();drawWires()});
    fit();
  })();

  stage.addEventListener('dblclick',function(e){var h=e.target.closest('.hd .n');if(!h)return;var n=byId(h.closest('.node').dataset.id);if(!n||n.io)return;
    selNode=n.id;selWire=null;inspect();drawWires();var i=document.getElementById('pname');if(i){i.focus();i.select()}});

  // dragging nodes + drawing wires (a single channel from a dot or row, a stereo pair from the bracket around both dots)
  var drag=null,hint=document.createElement('div');hint.className='hint';hint.hidden=true;stage.appendChild(hint);
  function lab(id,ps){return ps.map(function(p){return chName(id,p)}).join(' + ')}
  function targetAt(x,y){
    var t=document.elementFromPoint(x,y);if(!t||!t.closest)return null;
    var nd=t.closest('.node');if(!nd)return null;var g=t.closest('.pgrip'),pe=t.closest('.port');
    var dotEl=t.closest('.port i,.port .lb');
    if(!dotEl&&pe&&pe.dataset.pair)return {nd:nd.dataset.id,side:pe.closest('.col').classList.contains('l')?'in':'out',kind:'pair',ports:pe.dataset.pair.split(','),type:pe.dataset.t2};
    if(g&&!dotEl)return {nd:nd.dataset.id,side:g.closest('.col').classList.contains('l')?'in':'out',kind:'pair',ports:[g.dataset.p,g.dataset.p2],type:g.parentNode.dataset.t2};
    if(pe)return {nd:nd.dataset.id,side:pe.closest('.col').classList.contains('l')?'in':'out',kind:'dot',inPair:!!pe.dataset.pair,ports:[pe.dataset.p],type:pe.dataset.t2};
    return null;
  }
  function judge(tg){
    if(!tg||tg.nd===tmp.from)return null;
    if(tg.side!==(tmp.rev?'out':'in'))return {ok:false,msg:tmp.rev?'Drop on an output port':'Drop on an input port'};
    if(tg.type!==tmp.t)return {ok:false,msg:'An '+(tmp.t==='audio'?'audio':'MIDI')+' output port can only join an '+(tmp.t==='audio'?'audio':'MIDI')+' input port'};
    if(tmp.rev&&tmp.ps.length===1&&tg.ports.length===2)return {ok:false,msg:'A stereo pair cannot join a mono port: wire L or R on its own'};
    if(tmp.rev)return {ok:true,msg:'Release to connect '+lab(tg.nd,tg.ports)+' → '+lab(tmp.from,tmp.ps)+(tmp.ps.length===2&&tg.ports.length===1?' (mono signal to both ports)':'')};
    if(tmp.ps.length===2&&tg.kind==='dot')return {ok:false,msg:tg.inPair?'Drop on the box (not a dot) to connect '+lab(tmp.from,tmp.ps)+' as a stereo pair':'A stereo pair cannot join a mono port: wire L or R on its own'};
    var to=lab(tg.nd,tg.ports);
    return {ok:true,msg:'Release to connect '+lab(tmp.from,tmp.ps)+' \u2192 '+to+(tmp.ps.length===1&&tg.ports.length===2?' (mono signal to both ports)':'')};
  }
  function paint(tg,cls){
    stage.querySelectorAll('.hot,.drop-ok,.drop-bad,.sib').forEach(function(e){e.classList.remove('hot','drop-ok','drop-bad','sib')});
    if(!tg||!cls)return;
    if(tg.kind==='pair'){var g=els[tg.nd].querySelector('.port[data-p="'+tg.ports[0]+'"] .pgrip');if(g)g.classList.add(cls);return}
    tg.ports.forEach(function(p){var r=els[tg.nd].querySelector('.port[data-p="'+p+'"]');if(r){r.classList.add(cls);var pr=r.dataset.pair;if(pr){var g2=els[tg.nd].querySelector('.port[data-p="'+pr.split(',')[0]+'"] .pgrip');if(g2)g2.classList.add('sib')}}});
  }
  function say2(msg,cls,e){
    hint.hidden=!msg;if(!msg)return;hint.textContent=msg;hint.className='hint '+(cls||'');
    var s=stage.getBoundingClientRect();hint.style.left=((e.clientX-s.left)/zoom+16)+'px';hint.style.top=((e.clientY-s.top)/zoom+18)+'px';
  }
  function markCands(){
    var col=tmp.rev?'.col.r':'.col.l';
    nodes.forEach(function(n){if(n.id===tmp.from)return;
      els[n.id].querySelectorAll(col+' .port[data-t2="'+tmp.t+'"]').forEach(function(r){if(tmp.rev||tmp.ps.length===1||r.dataset.pair)r.classList.add('cand')});
      if(tmp.t==='audio')els[n.id].querySelectorAll(col+' .pgrip').forEach(function(g){g.classList.add('cand');if(tmp.ps.length===2){g.parentNode.classList.add('cand');if(g.parentNode.nextElementSibling)g.parentNode.nextElementSibling.classList.add('cand')}});
    });
  }
  function endWire(){
    tmp=null;drag=null;paint(null);stage.querySelectorAll('.cand').forEach(function(e){e.classList.remove('cand')});
    hint.hidden=true;stage.classList.remove('bad');delete stage.dataset.drag;drawWires();
  }
  // A wire that is being dragged is only a picture until it is dropped on a port. If the drag ends any way other than a release (the pointer
  // is cancelled, the window loses focus, Escape is pressed), nothing was connected, so the picture must go: it used to stay behind.
  function cancelWire(){if(tmp){endWire();say('Wire cancelled')}}
  stage.addEventListener('pointercancel',cancelWire);
  stage.addEventListener('lostpointercapture',function(){if(drag&&drag.wire)cancelWire()});  // after a normal release the drag is already over, so this does nothing
  window.addEventListener('blur',cancelWire);
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&tmp){cancelWire();e.preventDefault()}});
  stage.addEventListener('pointerdown',function(e){
    if(tmp)cancelWire();  // a button went down while a wire was still "being dragged": that drag never ended
    if(e.button!==0)return;  // middle button pans the canvas (below), right button does nothing
    var wh=e.target.closest&&e.target.closest('.wh'),wc=e.target.closest('.wchip'),wp=e.target.closest('path[data-c]');
    if(wh){
      var rc=wireById(+wh.getAttribute('data-c')),re=wh.getAttribute('data-end'),we=rc&&wireEnds(rc);
      if(!we)return;
      var fixed=re==='b';  // dragging the target end keeps the source end where it is
      tmp={from:fixed?rc.a:rc.b,ps:(fixed?rc.pa:rc.pb).slice(),t:rc.type,a:fixed?we.s:we.e,b:fixed?we.e:we.s,rev:!fixed,re:rc.id,end:re};
      drag={wire:1};stage.dataset.drag=tmp.ps.length===2?'pair':'single';markCands();paint(null);say2(re==='b'?'Move the target of this wire':'Move the source of this wire','',e);
      stage.setPointerCapture(e.pointerId);e.preventDefault();drawWires();return;
    }
    if(wc){selectWire(+wc.dataset.c);e.preventDefault();return}
    if(wp){selectWire(+wp.getAttribute('data-c'));e.preventDefault();return}
    if(e.target.closest('.gear')||e.target.closest('.wb'))return;
    var rzh=e.target.closest('.nresize');
    if(rzh){var rn=byId(rzh.parentNode.dataset.id);drag={rs:rn,y0:e.clientY,h0:rn.sh||92};stage.setPointerCapture(e.pointerId);e.preventDefault();return}
    var grip=e.target.closest('.pgrip'),row=e.target.closest('.port'),hd=e.target.closest('.hd'),nd=e.target.closest('.node');
    var isOut=row&&row.closest('.col').classList.contains('r'),rev=!!row&&!isOut,onDot=!!e.target.closest('.port i,.port .lb');
    if(nd&&row){
      var id=nd.dataset.id,ps=(!onDot&&row.dataset.pair)?row.dataset.pair.split(','):(grip&&!onDot?[grip.dataset.p,grip.dataset.p2]:[row.dataset.p]),a=pt(id,ps[0]);
      if(ps.length>1){var a2=pt(id,ps[1]);a=[a[0],(a[1]+a2[1])/2]}
      tmp={from:id,ps:ps,t:row.dataset.t2,a:a,b:a,rev:rev};
      drag={wire:1};stage.dataset.drag=ps.length===2?'pair':'single';markCands();paint(null);say2((ps.length===2?'Stereo pair ':'Port ')+lab(id,ps),'',e);
      stage.setPointerCapture(e.pointerId);e.preventDefault();return;
    }
    var inGroup=!!nd&&multi.length>1&&multi.indexOf(nd.dataset.id)>-1;
    if(nd){if(inGroup)multi.forEach(function(id){front(els[id])});else front(nd)}
    if(nd&&!inGroup&&(selNode!==nd.dataset.id||selWire||multi.length)){multi=[];selNode=nd.dataset.id;selWire=null;inspect();drawWires()}
    if(hd&&inGroup){var sr0=stage.getBoundingClientRect();drag={group:multi.map(function(id){var m=byId(id);return {n:m,x:m.x,y:m.y}}),cx:(e.clientX-sr0.left)/zoom,cy:(e.clientY-sr0.top)/zoom};stage.setPointerCapture(e.pointerId)}
    else if(hd){var n=byId(nd.dataset.id),sr0=stage.getBoundingClientRect();drag={n:n,ox:(e.clientX-sr0.left)/zoom-n.x,oy:(e.clientY-sr0.top)/zoom-n.y};stage.setPointerCapture(e.pointerId)}
    else if(!nd&&!e.target.closest('.wchip')){
      // empty canvas: drag a box around nodes to select them (a plain click just clears the selection)
      var sr=stage.getBoundingClientRect(),bx=(e.clientX-sr.left)/zoom,by=(e.clientY-sr.top)/zoom,bel=document.createElement('div');bel.className='marq';bel.hidden=true;stage.appendChild(bel);
      drag={box:1,x0:bx,y0:by,sx:e.clientX,sy:e.clientY,el:bel,moved:false};stage.setPointerCapture(e.pointerId);e.preventDefault()}
  });
  (function(){
    var cv=$('canvas'),pan=null;
    cv.addEventListener('mousedown',function(e){if(e.button===1)e.preventDefault()});  // no autoscroll circle
    cv.addEventListener('pointerdown',function(e){
      if(e.button!==1)return;
      pan={x:e.clientX,y:e.clientY,l:cv.scrollLeft,t:cv.scrollTop};cv.setPointerCapture(e.pointerId);cv.style.cursor='grabbing';e.preventDefault();
    });
    cv.addEventListener('pointermove',function(e){if(!pan)return;cv.scrollLeft=pan.l-(e.clientX-pan.x);cv.scrollTop=pan.t-(e.clientY-pan.y)});
    function end(e){if(!pan)return;pan=null;cv.style.cursor='';if(cv.hasPointerCapture(e.pointerId))cv.releasePointerCapture(e.pointerId)}
    cv.addEventListener('pointerup',end);cv.addEventListener('pointercancel',end);
  })();
  // dragging a pane, a group, a wire or a selection box to the edge of the canvas scrolls it that way
  var lastPt=null,scrollRaf=0;
  function edgeScroll(){
    scrollRaf=0;
    if(!drag||!lastPt||drag.rs||(drag.box&&!drag.moved))return;
    var cv=$('canvas'),r=cv.getBoundingClientRect(),Z=40;
    function sp(p,lo,hi){var v=p<lo+Z?-(lo+Z-p):p>hi-Z?p-(hi-Z):0;return v?Math.sign(v)*Math.max(2,Math.round(Math.min(1,Math.abs(v)/Z)*20)):0}
    var sx=sp(lastPt.x,r.left,r.right),sy=sp(lastPt.y,r.top,r.bottom);
    if(!sx&&!sy)return;
    var l0=cv.scrollLeft,t0=cv.scrollTop;cv.scrollLeft=l0+sx;cv.scrollTop=t0+sy;
    var adx=cv.scrollLeft-l0,ady=cv.scrollTop-t0;
    if(adx||ady){
    }
    scrollRaf=requestAnimationFrame(edgeScroll);
    if(adx||ady)stage.dispatchEvent(new PointerEvent('pointermove',{clientX:lastPt.x,clientY:lastPt.y,pointerId:1,bubbles:false}));
  }
  stage.addEventListener('pointermove',function(e){
    if(drag){lastPt={x:e.clientX,y:e.clientY};if(!scrollRaf)scrollRaf=requestAnimationFrame(edgeScroll)}
    if(!drag){
      var tg=targetAt(e.clientX,e.clientY);paint(tg,'hot');
      if(!tg){hint.hidden=true;return}
      var l=lab(tg.nd,tg.ports),m;
      if(tg.side==='out')m=tg.kind==='pair'?'Drag to wire '+l+' together as a stereo pair':'Drag to wire '+(tg.inPair?l+' only':'port '+l);
      else m=tg.kind==='pair'?'Drag from '+l+' (stereo pair) to an output port, or drop an output here':'Drag from input port '+l+' to an output port, or drop an output here';
      say2(m,'',e);return;
    }
    if(drag.group){
      var sr1=stage.getBoundingClientRect(),dx=(e.clientX-sr1.left)/zoom-drag.cx,dy=(e.clientY-sr1.top)/zoom-drag.cy;
      if(pref('snapGrid')){dx=Math.round(dx/20)*20;dy=Math.round(dy/20)*20}
      drag.group.forEach(function(g){dx=Math.max(dx,-g.x);dy=Math.max(dy,-g.y)});
      drag.group.forEach(function(g){g.n.x=g.x+dx;g.n.y=g.y+dy;els[g.n.id].style.left=g.n.x+'px';els[g.n.id].style.top=g.n.y+'px'});
      if(window.phFit)window.phFit();drawWires();return;
    }
    if(drag.box){
      if(!drag.moved&&Math.abs(e.clientX-drag.sx)+Math.abs(e.clientY-drag.sy)<4)return;
      drag.moved=true;var sr2=stage.getBoundingClientRect(),x1=(e.clientX-sr2.left)/zoom,y1=(e.clientY-sr2.top)/zoom;
      var L=Math.min(drag.x0,x1),T=Math.min(drag.y0,y1),R=Math.max(drag.x0,x1),B=Math.max(drag.y0,y1);
      drag.el.hidden=false;drag.el.style.left=L+'px';drag.el.style.top=T+'px';drag.el.style.width=(R-L)+'px';drag.el.style.height=(B-T)+'px';
      multi=nodes.filter(function(m){var d=els[m.id];return d&&m.x<R&&m.x+d.offsetWidth>L&&m.y<B&&m.y+d.offsetHeight>T}).map(function(m){return m.id});
      Object.keys(els).forEach(function(k){els[k].classList.toggle('sel',multi.indexOf(k)>-1)});return;
    }
    if(drag.rs){
      drag.rs.sh=Math.round(Math.max(46,Math.min(1200,drag.h0+(e.clientY-drag.y0)/zoom)));
      els[drag.rs.id].style.setProperty('--sh',drag.rs.sh+'px');drawWires();return;
    }
    if(drag.wire){
      var s=stage.getBoundingClientRect(),tg2=targetAt(e.clientX,e.clientY),j=judge(tg2);
      tmp.b=[(e.clientX-s.left)/zoom,(e.clientY-s.top)/zoom];
      if(j&&j.ok){var P=tg2.ports.map(function(p){return pt(tg2.nd,p)});tmp.b=[P[0][0],P.reduce(function(a,q){return a+q[1]},0)/P.length]}
      paint(j?tg2:null,j?(j.ok?'drop-ok':'drop-bad'):'');stage.classList.toggle('bad',!!(j&&!j.ok));
      say2(j?j.msg:(tmp.ps.length===2?'Stereo pair ':'Port ')+lab(tmp.from,tmp.ps),j?(j.ok?'ok':'bad'):'',e);
      drawWires();return;
    }
    var sr3=stage.getBoundingClientRect();drag.n.x=Math.max(0,(e.clientX-sr3.left)/zoom-drag.ox);drag.n.y=Math.max(0,(e.clientY-sr3.top)/zoom-drag.oy);
    if(pref('snapGrid')){drag.n.x=Math.round(drag.n.x/20)*20;drag.n.y=Math.round(drag.n.y/20)*20}
    els[drag.n.id].style.left=drag.n.x+'px';els[drag.n.id].style.top=drag.n.y+'px';if(window.phFit)window.phFit();drawWires();
  });
  stage.addEventListener('pointerleave',function(){if(!drag){paint(null);hint.hidden=true}});
  function dup(a,pa,b,pb){return conns.some(function(c){return c.a===a&&c.b===b&&c.pa.join()===pa.join()&&c.pb.join()===pb.join()})}
  stage.addEventListener('pointerup',function(e){
    if(drag&&drag.wire){
      var tg=targetAt(e.clientX,e.clientY),j=judge(tg);
      if(tmp.re){
        // re-end an existing wire: only its source or target changes; its filter, enable switch and MIDI triggers stay
        var rw=wireById(tmp.re);
        if(rw&&j&&j.ok){
          var same=function(x){return x!==rw&&x.a===(tmp.rev?tg.nd:rw.a)&&x.b===(tmp.rev?rw.b:tg.nd)&&x.pa.join()===(tmp.rev?tg.ports:rw.pa).join()&&x.pb.join()===(tmp.rev?rw.pb:tg.ports).join()};
          if(conns.some(same))say('That connection already exists');
          else{if(tmp.rev){rw.a=tg.nd;rw.pa=tg.ports.slice()}else{rw.b=tg.nd;rw.pb=tg.ports.slice()}markDirty();say(tmp.rev?'Wire source changed':'Wire target changed')}
        }else if(j)say(j.msg);
        endWire();inspect();return;
      }
      if(j&&j.ok){
        var oa=tmp.rev?tg.ports:tmp.ps,ia=tmp.rev?tmp.ps:tg.ports,on=tmp.rev?tg.nd:tmp.from,inn=tmp.rev?tmp.from:tg.nd;
        if(!dup(on,oa,inn,ia)){var c=link(on,oa,inn,ia,tmp.t);selWire=c.id;selNode='';say(ia.length===2?(oa.length===1?'Mono wire created (sent to both ports of the pair)':'Stereo wire created (L+R)'):'Wire created');endWire();inspect();return}
      }else if(j)say(j.msg);
      endWire();return;
    }
    var had=drag;drag=null;
    if(had&&had.box){
      had.el.remove();
      if(had.moved&&multi.length){selNode='';selWire=null;if(multi.length===1){selNode=multi[0];multi=[]}inspect();say(selNode?'Selected '+dispName(byId(selNode)):multi.length+' nodes selected. Drag one by its title bar to move them all.',{key:'selected'});drawWires();return}
      multi=[];selNode='';selWire=null;inspect();drawWires();return;
    }
    if(had){if(had.n||had.rs||had.group)markDirty();drawWires()}
  });
  document.addEventListener('keydown',function(e){
    if(e.key==='Escape')closeC();
    if((e.key==='Delete'||e.key==='Backspace')&&selWire&&true&&!/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)){conns=conns.filter(function(c){return c.id!==selWire});selWire=null;inspect();drawWires()}
  });

  // ---------- piano range control ----------
  var PK=(function(){var W=[0,2,4,5,7,9,11],g=[],w=0;for(var n=0;n<128;n++){var black=W.indexOf(n%12)<0;if(!black){g.push({b:false,l:w,r:w+1,c:w+.5});w++}else{g.push({b:true,l:w-.3,r:w+.3,c:w})}}return {g:g,w:w}})();
  function PNOTE(xu){var best=0,bd=1e9;for(var n=0;n<128;n++){var d=Math.abs(PK.g[n].c-xu);if(d<bd){bd=d;best=n}}return best}
  function pianoSvg(){var wk='',bk='',W=PK.w;PK.g.forEach(function(k,i){if(!k.b)wk+='<rect class="pk w" data-n="'+i+'" x="'+k.l+'" y="0" width="1" height="40"/>';else bk+='<rect class="pk b" data-n="'+i+'" x="'+k.l+'" y="0" width=".6" height="24"/>'});
    return '<svg viewBox="0 0 '+W+' 40" preserveAspectRatio="none" aria-hidden="true">'+wk+bk+'</svg>'}
  var pcur=null,pset=null;
  function pianoInit(f,setter){
    var pi=document.getElementById('piano');pcur=f;pset=setter;pi.insertAdjacentHTML('afterbegin',pianoSvg());
    function drag(el,isLo){
      el.addEventListener('pointerdown',function(e){el.classList.add('on');if(el.setPointerCapture)el.setPointerCapture(e.pointerId);e.preventDefault();
        function mv(ev){var r=pi.getBoundingClientRect(),xu=Math.max(0,Math.min(PK.w,(ev.clientX-r.left)/(r.width||1)*PK.w)),n=PNOTE(xu);
          if(isLo)pset(Math.min(n,pcur.hi),pcur.hi);else pset(pcur.lo,Math.max(n,pcur.lo))}
        function up(){el.classList.remove('on');el.removeEventListener('pointermove',mv);el.removeEventListener('pointerup',up);el.removeEventListener('pointercancel',up)}
        el.addEventListener('pointermove',mv);el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up)});
      el.addEventListener('keydown',function(e){var d=e.key==='ArrowLeft'||e.key==='ArrowDown'?-1:e.key==='ArrowRight'||e.key==='ArrowUp'?1:0;if(!d)return;d*=e.shiftKey?12:1;
        if(isLo)pset(Math.max(0,Math.min(pcur.hi,pcur.lo+d)),pcur.hi);else pset(pcur.lo,Math.min(127,Math.max(pcur.lo,pcur.hi+d)));e.preventDefault()});
    }
    drag(document.getElementById('phl'),true);drag(document.getElementById('phh'),false);
  }
  function pianoShow(f){
    var a=PK.g[f.lo].l/PK.w*100,b=PK.g[f.hi].r/PK.w*100;
    var l=document.getElementById('phl'),h=document.getElementById('phh');
    var ks=document.querySelectorAll('#piano .pk');
    for(var i=0;i<ks.length;i++){var n=+ks[i].getAttribute('data-n');ks[i].classList.toggle('out',n<f.lo||n>f.hi)}
    l.style.left=a+'%';h.style.left=b+'%';
    document.getElementById('pdl').style.width=a+'%';document.getElementById('pdr').style.width=(100-b)+'%';
    l.setAttribute('aria-valuenow',f.lo);l.setAttribute('aria-valuetext',nn(f.lo));l.title='Lowest note: '+nn(f.lo);
    h.setAttribute('aria-valuenow',f.hi);h.setAttribute('aria-valuetext',nn(f.hi));h.title='Highest note: '+nn(f.hi);
  }


  // ---------- wire monitors: separate windows fed by the engine ----------
  var MONI='<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8M12 18v3"/></svg>';
  var mons=[],monZ=60,monN=0,monRun=false;
  // Monitors and the Performance window are separate operating-system windows, so they can be put anywhere, on any monitor, outside the
  // main window. Where and how big each kind was is remembered. If a window cannot be opened they float inside the main window instead.
  var popSet=[];
  function popSaved(key){try{var v=JSON.parse(localStorage.getItem('rigorous.pop.'+key));return v&&v.length===4&&v.every(isFinite)?v:null}catch(e){return null}}
  function syncPop(p){
    var s=document.documentElement.dataset,t=p.doc.documentElement.dataset,css=themeHref();
    if((p.doc.themeWant||'')!==css){setThemeCss(p.doc,css,function(){syncPop(p)});if(css)return}
    ['theme','skin','cb','motion'].forEach(function(k){if(t[k]!==s[k]){if(s[k]===undefined)delete t[k];else t[k]=s[k]}});
  }
  function popWindow(key,w,h,onClose){
    var sv=popSaved(key),l,t;
    if(sv){l=sv[0];t=sv[1];w=sv[2];h=sv[3]}
    else{w+=16;h+=39;  // (the size asked for is the whole window, frame included)
      l=Math.round((window.screenX||0)+Math.max(40,(window.outerWidth||1200)-w-80)+popSet.length*28);t=Math.round((window.screenY||0)+90+popSet.length*28)}
    var pw=null;
    try{pw=window.open('','_blank','popup=yes,width='+w+',height='+h+',left='+l+',top='+t)}catch(e){pw=null}
    if(!pw)return null;
    var links=[].map.call(document.querySelectorAll('link[rel=stylesheet]'),function(x){return '<link rel="stylesheet"'+(x.id?' id="'+x.id+'"':'')+' href="'+x.href+'">'}).join('');
    var d=pw.document;
    d.open();d.write('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Rigorous</title>'+links+'</head><body class="popbody"></body></html>');d.close();
    d.themeWant=themeHref();
    pw.addEventListener('keydown',themeEscape,true);
    var rec={pw:pw,doc:d,gone:false};
    function finish(){
      if(rec.gone)return;rec.gone=true;
      popSet=popSet.filter(function(x){return x!==rec});
      try{if(!pw.closed&&pw.outerWidth>100)localStorage.setItem('rigorous.pop.'+key,JSON.stringify([pw.screenX,pw.screenY,pw.outerWidth,pw.outerHeight]))}catch(e){}
      onClose();
    }
    rec.close=function(){finish();try{pw.close()}catch(e){}};
    rec.alive=function(){if(!rec.gone&&pw.closed)finish();return !rec.gone};
    pw.addEventListener('pagehide',finish);
    popSet.push(rec);syncPop(rec);
    return rec;
  }
  window.addEventListener('pagehide',function(){popSet.slice().forEach(function(p){try{p.pw.close()}catch(e){}})});
  // A device node (audio in / main out) is monitored as a pseudo wire: id -1 or -2, one lane per channel (up to 16).
  var devMons={};
  function devPorts(n){return (n.id==='ain'?n.outs:n.ins).slice(0,16).map(function(p){return p.id})}
  var devMidiId=-100;  // MIDI device monitors get their own ids (-1 and -2 are the audio devices)
  function devMon(n){
    if(n.id.indexOf('midi')===0){var c=devMons[n.id]||(devMons[n.id]={dev:true,type:'midi',en:true,id:devMidiId--,a:n.id,b:n.id,pa:[],ref:n.eid});return c}
    var c=devMons[n.id]||(devMons[n.id]={dev:true,type:'audio',en:true,id:n.id==='ain'?-1:-2,a:n.id,b:n.id});c.pa=devPorts(n);return c}
  function monGone(m){if(!m.c.dev)return conns.indexOf(m.c)<0;var n=byId(m.c.a);return !n||(m.kind==='audio'&&devPorts(n).length!==m.lanes)}
  function monTitle(m){if(m.c.dev){var d=byId(m.c.a);return (m.kind==='midi'?'MIDI monitor':'Audio monitor')+' — '+(d?dispName(d):'?')}var a=byId(m.c.a),b=byId(m.c.b);return (m.kind==='midi'?'MIDI monitor':'Audio monitor')+' — '+(a?dispName(a):'?')+' → '+(b?dispName(b):'?')}
  function closeMon(m){
    if(m.closing)return;m.closing=true;
    m.el.remove();mons=mons.filter(function(x){return x!==m});
    api.call('monitor.stop',{wire:m.c.id,kind:m.kind}).catch(function(){});
    if(m.pop)m.pop.close();
  }
  function openMonitor(kind,c){
    var ex=mons.filter(function(m){return m.c===c&&m.kind===kind})[0];
    if(ex){if(ex.pop){try{ex.pop.pw.focus()}catch(e){}}else ex.el.style.zIndex=++monZ;return}
    var m={kind:kind,c:c,paused:false,t0:performance.now(),count:0,title:''};
    var mw=kind==='midi'?420:580,mh=kind==='midi'?330:Math.min(560,270+Math.max(0,c.pa.length-2)*44);
    var pop=popWindow('mon-'+kind,mw,mh,function(){closeMon(m)});
    var el=(pop?pop.doc:document).createElement('div');
    m.el=el;m.pop=pop;m.pw=pop?pop.pw:null;
    el.setAttribute('role','dialog');
    if(pop)el.className='mwin pop';
    else{
      el.className='mwin';
      el.style.left=Math.min(Math.max(8,innerWidth-620),120+(monN%5)*30)+'px';el.style.top=(90+(monN%5)*30)+'px';monN++;
      el.style.width=mw+'px';el.style.height=mh+'px';el.style.zIndex=++monZ;
    }
    el.innerHTML='<div class="title"><span class="mt"></span><button class="mx" aria-label="Close window" title="Close">×</button></div>'+
      (kind==='midi'?'<div class="mbar"><button class="btn mp">Pause</button><button class="btn mc">Clear</button><span class="mst mono"></span></div><div class="mhead mono"><span>Time</span><span>Event</span><span>Ch</span><span>Data</span></div><div class="mlog mono" tabindex="0"></div>'
        :'<div class="mbar"><span class="mono mute" style="font-size:11.5px">Last 10 seconds</span><span class="mst mono"></span></div><div class="mbody"><div class="mcv"><canvas></canvas></div><div class="mmeter"><canvas></canvas></div>'+(c.dev?'':'<div class="mgain"><output class="mono" title="Wire gain"></output><input type="range" min="0" max="1000" aria-label="Wire gain" title="Wire gain: -inf to +12 dB. Double-click to reset to 0 dB."></div>')+'</div>');
    (pop?pop.doc:document).body.appendChild(el);mons.push(m);
    m.st=el.querySelector('.mst');m.log=el.querySelector('.mlog');m.cv=el.querySelector('canvas');m.mcv=el.querySelector('.mmeter canvas');
    m.lanes=1;
    if(kind==='audio'){m.N=1000;m.lanes=c.dev?c.pa.length:c.pa.length===2?2:1;m.mn=[];m.mx=[];for(var i=0;i<m.lanes;i++){m.mn.push(new Float32Array(m.N));m.mx.push(new Float32Array(m.N))}m.head=0;m.lv=[];m.pk=[];m.pkT=[];m.lt=performance.now();for(var j=0;j<m.lanes;j++){m.lv.push(-90);m.pk.push(-90);m.pkT.push(0)}el.querySelector('.mmeter').style.width=(m.lanes>4?170:40+m.lanes*22)+'px'}
    el.querySelector('.mx').addEventListener('click',function(){closeMon(m)});
    var mg=el.querySelector('.mgain input');
    if(mg){m.gs=mg;m.go=el.querySelector('.mgain output');gShow(c);
      mg.addEventListener('input',function(){setGain(c,gFromX(+mg.value/1000))});
      mg.addEventListener('dblclick',function(){setGain(c,0)})}
    if(!pop)el.addEventListener('pointerdown',function(){el.style.zIndex=++monZ});
    var mp=el.querySelector('.mp');if(mp){mp.addEventListener('click',function(){m.paused=!m.paused;mp.textContent=m.paused?'Resume':'Pause'});el.querySelector('.mc').addEventListener('click',function(){m.log.innerHTML='';m.count=0})}
    var tb=el.querySelector('.title');
    if(!pop)tb.addEventListener('pointerdown',function(e){if(e.target.closest('.mx'))return;var x0=e.clientX,y0=e.clientY,l0=el.offsetLeft,t0=el.offsetTop;if(tb.setPointerCapture)tb.setPointerCapture(e.pointerId);
      function mv(ev){el.style.left=Math.max(0,Math.min(innerWidth-80,l0+ev.clientX-x0))+'px';el.style.top=Math.max(0,Math.min(innerHeight-40,t0+ev.clientY-y0))+'px'}
      function up(){tb.removeEventListener('pointermove',mv);tb.removeEventListener('pointerup',up)}
      tb.addEventListener('pointermove',mv);tb.addEventListener('pointerup',up);e.preventDefault()});
    api.call('monitor.start',{wire:c.id,kind:kind,lanes:m.lanes,ref:c.dev&&kind==='midi'?c.ref:undefined}).catch(function(e){fail(e.message)});
    say((kind==='midi'?'MIDI':'Audio')+' monitor opened in a new window');
    if(!monRun){monRun=true;setTimeout(monLoop,16)}
  }
  // ---------- Performance: CPU and memory of the interface, the audio engine and each plugin ----------
  // CPU is a percentage of one core. A plugin runs inside the audio engine, so its memory is part of the engine's: only its processing time can be told apart.
  var perfWin=null;
  function fmtMB(b){return b>=1073741824?(b/1073741824).toFixed(2)+' GB':Math.round(b/1048576)+' MB'}
  function bar(p){return '<span class="pbar"><i style="width:'+Math.max(0,Math.min(100,p))+'%"></i></span>'}
  function openPerf(){
    if(perfWin){if(perfWin.pop){try{perfWin.pop.pw.focus()}catch(e){}}else perfWin.el.style.zIndex=++monZ;return}
    var w={el:null,timer:0,gone:false,pop:null};
    var pop=popWindow('perf',540,600,function(){w.close()});
    var el=(pop?pop.doc:document).createElement('div');el.className='mwin perf'+(pop?' pop':'');el.setAttribute('role','dialog');el.setAttribute('aria-label','Performance');
    if(!pop){el.style.left=Math.max(8,innerWidth-560)+'px';el.style.top='90px';el.style.width='520px';el.style.height='480px';el.style.zIndex=++monZ}
    if(pop)pop.doc.title='Performance';
    el.innerHTML='<div class="title"><span class="mt">Performance</span><button class="mx" aria-label="Close window" title="Close">×</button></div><div class="pbody" aria-live="off"><p class="mute" style="margin:0">Measuring...</p></div><div class="pfoot"><label><input type="checkbox" class="pthr"> Show threads</label></div>';
    (pop?pop.doc:document).body.appendChild(el);
    w.el=el;w.pop=pop;perfWin=w;w.threads=false;
    // The per-thread table is off until asked for: the engine does not collect it either, and the window starts simple.
    el.querySelector('.pthr').addEventListener('change',function(ev){w.threads=ev.target.checked;tick()});
    w.close=function(){if(w.gone)return;w.gone=true;clearInterval(w.timer);el.remove();perfWin=null;if(pop)pop.close()};
    el.querySelector('.mx').addEventListener('click',w.close);
    if(!pop)el.addEventListener('pointerdown',function(){el.style.zIndex=++monZ});
    var tb=el.querySelector('.title');
    if(!pop)tb.addEventListener('pointerdown',function(e){if(e.target.closest('.mx'))return;var x0=e.clientX,y0=e.clientY,l0=el.offsetLeft,t0=el.offsetTop;if(tb.setPointerCapture)tb.setPointerCapture(e.pointerId);
      function mv(ev){el.style.left=Math.max(0,Math.min(innerWidth-80,l0+ev.clientX-x0))+'px';el.style.top=Math.max(0,Math.min(innerHeight-40,t0+ev.clientY-y0))+'px'}
      function up(){tb.removeEventListener('pointermove',mv);tb.removeEventListener('pointerup',up)}
      tb.addEventListener('pointermove',mv);tb.addEventListener('pointerup',up);e.preventDefault()});
    function tick(){
      if(pop&&!pop.alive())return;
      Promise.all([api.call('perf.get',{threads:w.threads}),window.host.metrics?window.host.metrics():Promise.resolve([])]).then(function(r){
        if(w.gone)return;
        var e=r[0],ui=r[1]||[],uiCpu=0,uiRam=0,named={Browser:'Main process',Tab:'Window',GPU:'Graphics',Utility:'Helper'},rows=[];
        ui.forEach(function(p){uiCpu+=p.cpu;uiRam+=p.ram});
        var tot={cpu:uiCpu+e.cpu,ram:uiRam+e.ram};
        function row(name,cpu,ram,sub){return '<tr'+(sub?' class="sub"':'')+'><td>'+escapeHtml(name)+'</td><td class="num">'+cpu.toFixed(1)+'%</td><td>'+bar(cpu)+'</td><td class="num">'+(ram===null?'':fmtMB(ram))+'</td></tr>'}
        var h='<table class="ptab"><thead><tr><th>Process</th><th colspan="2">CPU (one core = 100%)</th><th>Memory</th></tr></thead><tbody>';
        h+=row('Rigorous in total',tot.cpu,tot.ram);
        h+=row('Interface',uiCpu,uiRam);
        ui.slice().sort(function(a,b){return b.cpu-a.cpu}).forEach(function(p){h+=row((named[p.type]||p.type)+(p.name&&p.name!==p.type?' — '+p.name:''),p.cpu,p.ram,true)});
        h+=row('Audio engine (with its plugins)',e.cpu,e.ram);
        h+='</tbody></table>';
        h+='<h3 style="margin:14px 0 4px;font-size:13px">Audio processing load</h3><div class="pload">'+bar(e.audio)+'<span class="mono">'+e.audio.toFixed(1)+'% of real time</span></div><p class="mute" style="font-size:11.5px;margin:2px 0 10px">How much of the time available the audio callback spends working. Near 100% means crackles and dropouts. '+(e.cores||1)+' CPU threads available.</p>';
        var ps=(e.nodes||[]).map(function(x){var n=byEid(x.nodeId);return n&&!n.io?{name:dispName(n),cpu:x.cpu,off:!n.power||n.bypass&&n.bypId===undefined}:null}).filter(Boolean).sort(function(a,b){return b.cpu-a.cpu});
        h+='<table class="ptab"><thead><tr><th>Plugin</th><th colspan="2">Processing (one core = 100%)</th><th></th></tr></thead><tbody>'+(ps.length?ps.map(function(p){return '<tr><td>'+escapeHtml(p.name)+(p.off?' <span class="mute">(off)</span>':'')+'</td><td class="num">'+p.cpu.toFixed(1)+'%</td><td>'+bar(p.cpu)+'</td><td></td></tr>'}).join(''):'<tr><td class="mute" colspan="4">No plugins loaded.</td></tr>')+'</tbody></table>';
        h+='<p class="mute" style="font-size:11.5px;margin:10px 0 0">Plugins run inside the audio engine, so their memory cannot be separated from the engine\'s. Their processing time can. Time a plugin spends drawing its own window is not included.</p>';
        if(w.threads&&e.threads){
          // Every thread of the audio engine, busiest first. A thread a plugin started shows the plugin's file: its work is not counted in the plugin's processing time above.
          var prioName={15:'time-critical',2:'highest',1:'above normal',0:'normal','-1':'below normal','-2':'lowest','-15':'idle'},th=e.threads.slice().sort(function(a,b){return b.cpu-a.cpu}),shown=th.filter(function(t){return t.cpu>=0.1}),quiet=th.length-shown.length;
          h+='<h3 style="margin:14px 0 4px;font-size:13px">Audio engine threads</h3><table class="ptab"><thead><tr><th>Thread</th><th colspan="2">CPU (one core = 100%)</th><th>Priority</th></tr></thead><tbody>'+
            (shown.length?shown.map(function(t){
              var nm=t.audio?'Audio callback':t.generic?'System runtime thread':t.owner||'Unknown',tip=t.generic?' title="Started through '+escapeHtml(t.owner)+', which does not say which part of the program wanted it"':'';
              return '<tr><td'+tip+'>'+escapeHtml(nm)+' <span class="mute mono">#'+t.id+'</span></td><td class="num">'+t.cpu.toFixed(1)+'%</td><td>'+bar(t.cpu)+'</td><td class="num">'+(prioName[t.prio]!==undefined?prioName[t.prio]:t.prio)+'</td></tr>'}).join(''):'<tr><td class="mute" colspan="4">No busy threads.</td></tr>')+'</tbody></table>'+
            '<p class="mute" style="font-size:11.5px;margin:6px 0 0">'+quiet+(quiet===1?' idle thread is':' idle threads are')+' not listed. A thread that shows a plugin\'s file was started by that plugin: its work is part of the audio engine\'s CPU but not of the plugin\'s processing time above.</p>';
        }
        w.el.querySelector('.pbody').innerHTML=h;
      }).catch(function(err){if(!w.gone)w.el.querySelector('.pbody').textContent='Could not read the performance data: '+(err&&err.message||err)});
    }
    tick();w.timer=setInterval(tick,1000);
    say('Performance window opened');
  }
  function purgeMons(){mons.slice().forEach(function(m){if(monGone(m))closeMon(m)})}
  function monLoop(){
    mons.slice().forEach(function(m){
      if(monGone(m)||(m.pop&&!m.pop.alive())){closeMon(m);return}
      if(m.pop)syncPop(m.pop);
      var t=monTitle(m);if(t!==m.title){m.title=t;m.el.querySelector('.mt').textContent=t;m.el.setAttribute('aria-label',t);if(m.pop)m.pop.doc.title=t}
      var off=!m.c.dev&&isOff(m.c);
      if(m.kind==='midi')m.st.textContent=off?'Wire disabled: no events':(m.paused?'Paused':'Streaming')+' · '+m.count+' events';
      else{m.st.textContent=off?'Wire disabled: silence':m.c.dev?m.lanes+(m.lanes===1?' channel':' channels'):(m.lanes===2?'Stereo':'Mono');drawAudio(m,off)}
    });
    if(mons.length)setTimeout(monLoop,16);else monRun=false;
  }
  var CCN={1:'Mod wheel',7:'Volume',11:'Expression',64:'Sustain',123:'All notes off',120:'All sound off'};
  api.on(function(name,p){
    if(name==='monitor.midi'){
      mons.forEach(function(m){
        if(m.kind!=='midi'||m.c.id!==p.wire||m.paused)return;
        p.events.forEach(function(e){
          var st=e[0],ty=st&0xF0,chn=(st&15)+1,d1=e[1],d2=e[2],nm,data,cls='';
          if(ty===0x90&&d2>0){nm='Note On';data=nn(d1)+' ('+d1+')  vel '+d2;cls='n'}
          else if(ty===0x80||ty===0x90){nm='Note Off';data=nn(d1)+' ('+d1+')  vel '+d2;cls='n'}
          else if(ty===0xB0){nm='Control change';data='CC '+d1+(CCN[d1]?' '+CCN[d1]:'')+' = '+d2;cls='c'}
          else if(ty===0xE0){nm='Pitch bend';var v=((d2<<7)|d1)-8192;data=(v>0?'+':'')+v;cls='b'}
          else if(ty===0xC0){nm='Program change';data='Program '+d1;cls='p'}
          else if(ty===0xD0){nm='Channel pressure';data=String(d1)}
          else{nm='Aftertouch';data=nn(d1)+' = '+d2}
          var r=document.createElement('div');r.className='mrow '+cls;
          [((performance.now()-m.t0)/1000).toFixed(3),nm,chn,data].forEach(function(x,i){var s=document.createElement('span');if(i===0)s.className='tm';s.textContent=x;r.appendChild(s)});
          m.log.appendChild(r);m.count++;
        });
        while(m.log.childNodes.length>300)m.log.removeChild(m.log.firstChild);
        m.log.scrollTop=m.log.scrollHeight;
      });
    }else if(name==='monitor.audio'){
      mons.forEach(function(m){
        if(m.kind!=='audio'||m.c.id!==p.wire)return;
        p.cols.forEach(function(col){for(var l=0;l<m.lanes;l++){m.mn[l][m.head]=col[l][0];m.mx[l][m.head]=col[l][1]}m.head=(m.head+1)%m.N});
      });
    }
  });
  // Colours for the waveform and meter canvases, from the --draw-... variables in styles.css, so that a theme can change them.
  var MSTOPS=[[-60,'--draw-meter-low'],[-18,'--draw-meter-ok'],[-9,'--draw-meter-mid'],[-3,'--draw-meter-high'],[0,'--draw-meter-over'],[6,'--draw-meter-max']];
  function mcol(){
    var cs=getComputedStyle(document.documentElement);
    function v(n){return cs.getPropertyValue(n).trim()}
    return {grid:v('--draw-grid'),text:v('--mute'),track:v('--draw-track'),peak:v('--draw-peak'),wave:v('--draw-wave'),fg:v('--draw-fg'),stops:MSTOPS.map(function(s){return [s[0],v(s[1])]})};
  }
  function drawAudio(m,off){
    var cv=m.cv,ctx=cv.getContext&&cv.getContext('2d');if(!ctx)return;
    var dpr=(m.pw||window).devicePixelRatio||1,w=cv.clientWidth,h=cv.clientHeight;if(!w||!h)return;
    if(cv.width!==Math.round(w*dpr)||cv.height!==Math.round(h*dpr)){cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr)}
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    var ax=18,top=4,lh=(h-ax-top)/m.lanes,left=34,pw=w-left-6;
    var C=mcol();
    ctx.font='10px monospace';ctx.textBaseline='middle';
    ctx.strokeStyle=C.grid;ctx.fillStyle=C.text;ctx.lineWidth=1;
    for(var s=0;s<=10;s+=1){var gx=left+pw*(1-s/10);ctx.beginPath();ctx.moveTo(Math.round(gx)+.5,top);ctx.lineTo(Math.round(gx)+.5,h-ax);ctx.stroke();
      if(s%2===0){ctx.textAlign=s===10?'left':s===0?'right':'center';ctx.fillText(s===0?'now':'-'+s+'s',gx,h-ax/2)}}
    for(var L=0;L<m.lanes;L++){
      var y0=top+L*lh,mid=y0+lh/2,amp=lh/2-4;
      ctx.strokeStyle=C.grid;ctx.beginPath();ctx.moveTo(left,Math.round(mid)+.5);ctx.lineTo(left+pw,Math.round(mid)+.5);ctx.stroke();
      ctx.fillStyle=C.text;ctx.textAlign='right';ctx.fillText(m.lanes===2||m.c.dev?chName(m.c.a,m.c.pa[L]):'Mono',left-6,mid);
      ctx.fillStyle=C.wave;
      for(var x=0;x<pw;x++){var a=Math.floor(x/pw*m.N),b=Math.max(a+1,Math.floor((x+1)/pw*m.N)),lo=0,hi=0;
        for(var q=a;q<b;q++){var ix=(m.head+q)%m.N;if(m.mx[L][ix]>hi)hi=m.mx[L][ix];if(m.mn[L][ix]<lo)lo=m.mn[L][ix]}
        var yh=mid-Math.min(1,hi)*amp,yl=mid-Math.max(-1,lo)*amp;ctx.fillRect(left+x,yh,1,Math.max(1,yl-yh))}
    }
    if(off){ctx.fillStyle=C.fg;ctx.textAlign='center';ctx.font='12px sans-serif';ctx.fillText('Wire disabled',left+pw/2,top+(h-ax-top)/2-16)}
    drawMeter(m,off);
  }
  // Level meter: one bar per channel, from -infinity to +6 dB. The scale is linear in dB from -60 dB; anything lower sits at the -infinity end.
  // Up to 4 channels: vertical bars in a column at the right of the window. More than that: a horizontal bar at the end of each channel's lane.
  var MDB_LO=-60,MDB_HI=6;
  function meterLevels(m,off){
    var now=performance.now(),dt=Math.min(0.2,(now-m.lt)/1000);m.lt=now;
    for(var L=0;L<m.lanes;L++){
      var pkv=0;
      for(var k=1;k<=6;k++){var ix=(m.head-k+m.N)%m.N;pkv=Math.max(pkv,Math.abs(m.mx[L][ix]),Math.abs(m.mn[L][ix]))}
      var db=off||pkv<=0?-90:20*Math.log10(pkv);
      m.lv[L]=db>m.lv[L]?db:Math.max(db,m.lv[L]-40*dt);                // quick to rise, falls about 40 dB per second
      if(db>=m.pk[L]){m.pk[L]=db;m.pkT[L]=now}else if(now-m.pkT[L]>1500)m.pk[L]=Math.max(db,m.pk[L]-20*dt);  // peak line held for 1.5 s
    }
  }
  function meterGradient(ctx,stops,x0,y0,x1,y1){
    var gr=ctx.createLinearGradient(x0,y0,x1,y1);
    // unlike fillStyle, a gradient throws if it is given something that is not a colour: leave that stop out
    stops.forEach(function(s){try{gr.addColorStop((s[0]-MDB_LO)/(MDB_HI-MDB_LO),s[1])}catch(e){}});
    return gr;
  }
  function drawMeter(m,off){
    var cv=m.mcv,ctx=cv.getContext&&cv.getContext('2d');if(!ctx)return;
    var dpr=(m.pw||window).devicePixelRatio||1,w=cv.clientWidth,h=cv.clientHeight;if(!w||!h)return;
    if(cv.width!==Math.round(w*dpr)||cv.height!==Math.round(h*dpr)){cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr)}
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    meterLevels(m,off);
    var ax=18,top=4,ph=h-ax-top;
    var ticks=[[MDB_HI,'+6'],[0,'0'],[-6,'-6'],[-12,'-12'],[-24,'-24'],[-36,'-36'],[-48,'-48'],[MDB_LO,'-∞']];
    var C=mcol();
    ctx.font='10px monospace';ctx.textBaseline='middle';
    function frac(db){return (Math.max(MDB_LO,Math.min(MDB_HI,db))-MDB_LO)/(MDB_HI-MDB_LO)}
    if(m.lanes>4){
      // horizontal: the bar sits in the middle of its channel's lane (same rows as the waveform), scale along the bottom
      var x0=8,bw=w-x0-10,lh=ph/m.lanes,th=Math.max(3,Math.min(14,lh-4));
      var sel=[[MDB_HI,'+6'],[0,''],[-12,'-12'],[-24,'-24'],[-48,'-48'],[MDB_LO,'-∞']];
      sel.forEach(function(t,i){var x=Math.round(x0+bw*frac(t[0]))+.5;ctx.strokeStyle=C.grid;ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,top+ph);ctx.stroke();
        ctx.fillStyle=C.text;ctx.textAlign=i===0?'right':i===sel.length-1?'left':'center';ctx.fillText(t[1],x,h-ax/2)});
      var gr=meterGradient(ctx,C.stops,x0,0,x0+bw,0);
      for(var L=0;L<m.lanes;L++){
        var y=top+L*lh+(lh-th)/2;
        ctx.fillStyle=C.track;ctx.fillRect(x0,y,bw,th);
        ctx.fillStyle=gr;ctx.fillRect(x0,y,bw*frac(m.lv[L]),th);
        if(m.pk[L]>MDB_LO){ctx.fillStyle=C.peak;ctx.fillRect(Math.round(x0+bw*frac(m.pk[L]))-1,y,2,th)}
      }
      return;
    }
    var scaleW=34,bwv=14,gap=8;
    ticks.forEach(function(t){var y=Math.round(top+ph*(1-frac(t[0])))+.5;ctx.fillStyle=C.text;ctx.textAlign='right';ctx.fillText(t[1],scaleW-6,y);ctx.strokeStyle=C.grid;ctx.beginPath();ctx.moveTo(scaleW-3,y);ctx.lineTo(w,y);ctx.stroke()});
    var gv=meterGradient(ctx,C.stops,0,top+ph,0,top);
    for(var V=0;V<m.lanes;V++){
      var x=scaleW+gap+V*(bwv+gap/2),yv=top+ph*(1-frac(m.lv[V]));
      ctx.fillStyle=C.track;ctx.fillRect(x,top,bwv,ph);
      ctx.fillStyle=gv;ctx.fillRect(x,yv,bwv,top+ph-yv);
      if(m.pk[V]>MDB_LO){ctx.fillStyle=C.peak;ctx.fillRect(x,Math.round(top+ph*(1-frac(m.pk[V]))),bwv,2)}
      ctx.fillStyle=C.text;ctx.textAlign='center';ctx.fillText(String(V+1),x+bwv/2,h-ax/2);
    }
  }

  // ---------- dialogs ----------
  function dialog(title,width,bodyHtml,buttons){
    var m=document.createElement('div');m.className='modal on';m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');
    m.innerHTML='<div class="win" style="width:min('+width+'px,100%)"><div class="title"><span></span></div><div class="dlg-body"></div><div class="foot" style="display:flex;justify-content:flex-end;gap:8px;padding:10px 16px;border-top:1px solid var(--line)"></div></div>';
    m.querySelector('.title span').textContent=title;
    var d={el:m,body:m.querySelector('.dlg-body'),foot:m.querySelector('.foot')};
    d.body.innerHTML=bodyHtml;
    function esc(e){if(e.key==='Escape'&&!document.querySelector('#ldlg.on')&&dlgTop()===m)d.close()}
    d.close=function(){document.removeEventListener('keydown',esc);m.remove();if(d.onclose)d.onclose()};
    (buttons||[]).forEach(function(b){var x=document.createElement('button');x.className='btn'+(b.primary?' pri':'');x.textContent=b.label;x.addEventListener('click',function(){b.action?b.action(d,x):d.close()});d.foot.appendChild(x);d[b.id||b.label]=x});
    document.body.appendChild(m);document.addEventListener('keydown',esc);
    return d;
  }
  function dlgTop(){var a=document.querySelectorAll('.modal.on');return a[a.length-1]}

  // plugin scanning
  var scanUi=null,scanning=false,scanWhy='';
  function allScanPaths(cb){
    api.call('scan.defaultPaths').then(function(d){
      var gone=settings.removedDefaults||[],all=d.vst3.map(function(x){return {path:x,format:'vst3'}}).concat(d.clap.map(function(x){return {path:x,format:'clap'}})).concat((d.lv2||[]).map(function(x){return {path:x,format:'lv2'}}));
      cb({defaults:all.filter(function(x){return gone.indexOf(x.path)<0}),extra:(settings.scanPaths||[]).slice()});
    });
  }
  // why: for a scan nobody asked for, the reason to show while it runs
  function startScan(force,why){
    if(scanning)return;
    scanning=true;scanWhy=why||'';
    allScanPaths(function(p){
      api.call('scan.start',{paths:p.defaults.map(function(x){return x.path}).concat(p.extra),force:!!force}).catch(function(e){scanning=false;fail(e.message);if(scanUi)scanUi.status(e.message)});
    });
    say(scanWhy?scanWhy+'...':'Scanning for plugins...',{key:'scan'});
  }
  api.on(function(name,p){
    if(name==='scan.progress'){
      var t=p.total?Math.round(p.done/p.total*100):0;
      say((scanWhy||'Scanning plugins')+': '+p.done+' of '+p.total,{key:'scan',quiet:true});
      if(scanUi)scanUi.progress(t,p.done+' of '+p.total+(p.current?'  '+baseName(p.current):''));
    }else if(name==='scan.done'){
      scanning=false;setScanData(p);
      if(scanWhy)note('good','Tags added','Your plugins now have tags');
      say('Scan finished: '+p.plugins.length+' plugins'+(p.failed.length?', '+p.failed.length+' files failed':''),{key:'scan'});
      settings.scanned=true;saveSettings();
      if(scanUi)scanUi.done();
    }
  });
  function openScan(){
    var d=dialog('Scan for plugins',640,'<div class="scanlist" id="scpaths"></div><div class="sc-def"><button class="btn" id="scadd">Add folder...</button><select id="scdef" aria-label="Default paths"><option value="">Add default paths...</option><option value="vst3">VST3 folders</option><option value="clap">CLAP folders</option>'+(engineInfo.lv2?'<option value="lv2">LV2 folders</option>':'')+'<option value="all">All formats</option></select></div><label style="display:flex;gap:8px;align-items:center;font-size:13px;margin:6px 0"><input type="checkbox" id="scforce"> Rescan every file (otherwise unchanged files are skipped)</label><div class="bar" style="margin-top:10px"><b id="scbar"></b></div><p class="mute mono" id="sctxt" style="font-size:11.5px;min-height:18px;margin:6px 0 0"></p><div id="scres"></div>',[{label:'Close'},{label:'Scan',primary:true,id:'scan',action:function(){startScan($('scforce').checked)}}]);
    scanUi=d;
    d.onclose=function(){scanUi=null};
    d.progress=function(pc,t){$('scbar').style.width=pc+'%';$('sctxt').textContent=t};
    d.status=function(t){$('sctxt').textContent=t};
    d.done=function(){$('scbar').style.width='100%';$('sctxt').textContent='Done.';summary()};
    function summary(){
      var f=scanData.failed;
      $('scres').innerHTML='<p style="margin:8px 0 4px"><b>'+scanData.plugins.length+'</b> plugins found'+(f.length?', <span class="status-warn">'+f.length+' files could not be read</span>':'')+'.</p>'+(f.length?'<details><summary class="mute" style="cursor:pointer;font-size:12px">Show the files that failed</summary><div class="scanlist">'+f.map(function(x){return '<div><span>'+escapeHtml(x.path)+'</span><span class="mute">'+escapeHtml(x.error)+'</span></div>'}).join('')+'</div></details>':'');
    }
    function paths(){allScanPaths(function(p){
      $('scpaths').innerHTML=p.defaults.map(function(x,i){return '<div><span><span class="tag f-'+x.format+'">'+x.format+'</span> '+escapeHtml(x.path)+'</span><button class="btn" data-rd="'+i+'" aria-label="Remove '+escapeHtml(x.path)+'">Remove</button></div>'}).concat(p.extra.map(function(x,i){return '<div><span>'+escapeHtml(x)+'</span><button class="btn" data-rm="'+i+'" aria-label="Remove '+escapeHtml(x)+'">Remove</button></div>'})).join('')||'<div><span class="mute">No folders. Use Add folder or Default paths.</span></div>';
      $('scpaths').querySelectorAll('[data-rm]').forEach(function(b){b.addEventListener('click',function(){settings.scanPaths.splice(+b.dataset.rm,1);saveSettings();paths()})});
      $('scpaths').querySelectorAll('[data-rd]').forEach(function(b){b.addEventListener('click',function(){var x=p.defaults[+b.dataset.rd];settings.removedDefaults=(settings.removedDefaults||[]).concat([x.path]);saveSettings();paths()})});
    })}
    paths();summary();
    $('scadd').addEventListener('click',function(){host.pickFolder().then(function(f){if(!f)return;settings.scanPaths=settings.scanPaths||[];if(settings.scanPaths.indexOf(f)<0)settings.scanPaths.push(f);saveSettings();paths()})});
    $('scdef').addEventListener('change',function(e){
      var which=e.target.value;e.target.value='';if(!which)return;
      api.call('scan.defaultPaths').then(function(df){
        var want=(which==='all'?df.vst3.concat(df.clap,df.lv2||[]):df[which]||[]),gone=settings.removedDefaults||[],back=want.filter(function(x){return gone.indexOf(x)>-1});
        settings.removedDefaults=gone.filter(function(x){return want.indexOf(x)<0});saveSettings();
        d.status(back.length?'Added '+back.length+' default folder'+(back.length===1?'':'s')+'.':'Those default folders are already in the list.');paths();
      });
    });
    if(scanning)d.progress(0,'Scanning...');
  }
  $('scanBtn').addEventListener('click',openScan);

  // audio and MIDI settings
  function saveSettings(){return host.setSettings(settings)}
  // The toolbar's audio status: green while all is well, amber for a while after a glitch or while a lost device is waited for.
  var glitchAt=0,clipAt=0,glitchTimer=0,glitchSaid=0;
  function updateAudioPill(){
    if(!audioState.waiting)msgOver();
    var p=$('audtxt'),pill=$('audpill'),dot=pill.querySelector('.dot'),now=Date.now(),n=audioState.glitches||0;
    pill.title='Audio and MIDI settings';
    if(!audioState.running){
      if(audioState.waiting){p.textContent='Waiting for '+audioState.device+'...';dot.style.background='var(--audio)';return}
      p.textContent='Audio stopped';dot.style.background='var(--mute)';return}
    p.textContent=String(audioState.api||'').toUpperCase()+' · '+audioState.device+' · '+(audioState.sampleRate/1000)+' kHz · '+audioState.bufferSize+' smp · '+(audioState.bufferSize/audioState.sampleRate*1000).toFixed(1)+' ms'+(n?' · '+n+(n===1?' glitch':' glitches'):'')+(now-clipAt<5000?' · CLIPPING':'');
    if(n)pill.title+=' ('+n+(n===1?' audio glitch':' audio glitches')+' since audio was started: see Help > View engine log)';
    dot.style.background=now-Math.max(glitchAt,clipAt)<10000?'var(--audio)':'var(--ok)';
  }
  $('audpill').addEventListener('click',function(){openSettings()});
  function onGlitch(p){
    var now=Date.now(),m='',lb='Audio glitch',ms=function(v){return v.toFixed(v<10?1:0)+' ms'};
    audioState.glitches=p.total;
    if(p.slow||p.late||p.driver||p.invalid)glitchAt=now;
    if(p.clip)clipAt=now;
    if(p.invalid){lb='Invalid audio';m=(p.bad||'A plugin')+' made invalid audio, which was muted'}
    else if(p.slow)m=(p.slowest?p.slowest+' was the slowest plugin in a block that':'A block')+' took '+ms(p.worstMs)+' (the limit is '+ms(p.blockMs)+')';
    else if(p.late)m='The audio driver was held up for '+ms(p.gapMs);
    else if(p.driver)m='The audio driver reported a dropout';
    else if(p.clip){lb='Clipping';m='Main out is too loud: it is clipping by '+p.clipDb.toFixed(1)+' dB'}
    if(m&&now-glitchSaid>10000){glitchSaid=now;note('warn',lb,m)}
    updateAudioPill();clearTimeout(glitchTimer);glitchTimer=setTimeout(updateAudioPill,10100);
  }
  // The engine opens a lost device again by itself (Engine/src/watch.cpp); the page only shows what happened.
  function onAudioLost(p){
    audioState=Object.assign({},audioState,{running:false,waiting:!!p.reconnecting,device:p.device});updateAudioPill();ensureIo();
    if(p.reason)note('warn','Disconnected',p.device+' was disconnected'+(p.reconnecting?'. Waiting for it to come back...':'. Audio is stopped.'),{keep:!!p.reconnecting});
  }
  function onAudioBack(p){audioState=p.status;updateAudioPill();ensureIo();note('good','Connected',p.status.device+' is back: audio started again')}
  function onMidiDevices(p){
    var was=function(n){return p.lost.indexOf(n)<0},add=function(open,enab){p.back.forEach(function(n){if(enab.indexOf(n)>-1&&open.indexOf(n)<0)open.push(n)});return open};
    AVAIL_IN=p.inputs;AVAIL_OUT=p.outputs;
    DEVS=add(DEVS.filter(was),ENAB_IN);DEVS_OUT=add(DEVS_OUT.filter(was),ENAB_OUT);
    ensureIo();
    var away=p.lost.filter(function(n){return p.back.indexOf(n)<0});
    if(p.back.length)note('good','Connected',p.back.join(', ')+(p.back.length===1?' is':' are')+' connected');else if(away.length)note('warn','Disconnected',away.join(', ')+(away.length===1?' was':' were')+' disconnected');
  }
  api.on(function(name,p){
    if(name==='audio.glitch')onGlitch(p);
    else if(name==='audio.lost')onAudioLost(p);
    else if(name==='audio.back')onAudioBack(p);
    else if(name==='midi.devices')onMidiDevices(p);
  });
  function sendOptions(){return api.call('engine.setOptions',{autoReconnect:!!pref('autoReconnect')}).catch(function(){})}
  function applyAudio(cfg){
    return api.call('audio.start',cfg).then(function(st){audioState=st;updateAudioPill();ensureIo();if(cfg.device&&st.device)cfg.device=st.device;settings.audio=cfg;saveSettings();
      return api.call('graph.set',JSON.parse(lastGraph||'{"wires":[]}')).then(function(){return st})});
  }
  function driverNote(){
    var t=engineInfo.platform==='windows'?'ASIO gives the lowest latency (choose your audio interface ASIO driver) but the driver is used by one program at a time. WASAPI shares the device with other programs and has more delay; use a larger buffer if you hear crackles. With ASIO the driver may change the buffer size: the toolbar shows the size in use.'
      :engineInfo.platform==='macos'?'CoreAudio shares your audio devices with other programs. A smaller buffer means less delay but a greater chance of crackles.'
      :'Pulse (PulseAudio and PipeWire) shares the sound card with other programs. ALSA talks to the hardware directly and only works if nothing else is using the device. JACK (listed while a JACK server is running) uses the sample rate and buffer size of the JACK server. A smaller buffer means less delay but a greater chance of crackles.';
    return t;
  }
  function openSettings(){
    Promise.all([api.call('audio.devices'),api.call('midi.inputs'),api.call('midi.outputs')]).then(function(r){
      var apis=r[0],midi=r[1],midiO=r[2],cur=Object.assign({},settings.audio||{});
      audioDevs=apis;AVAIL_IN=midi.map(function(m){return m.name});AVAIL_OUT=midiO.map(function(m){return m.name});
      midi=union(AVAIL_IN,ENAB_IN,[]).map(function(n){return {name:n,gone:AVAIL_IN.indexOf(n)<0}});midiO=union(AVAIL_OUT,ENAB_OUT,[]).map(function(n){return {name:n,gone:AVAIL_OUT.indexOf(n)<0}});
      if(audioState.running){cur.api=audioState.api;cur.device=audioState.device;cur.sampleRate=audioState.sampleRate;cur.bufferSize=audioState.bufferSize}
      var d=dialog('Audio and MIDI settings',560,'<h3>Audio</h3><div class="row"><label for="sapi">Driver</label><div style="display:flex;gap:8px;align-items:center"><select id="sapi" style="flex:1"></select><span class="info" role="img" tabindex="0" title="'+escapeHtml(driverNote())+'" aria-label="'+escapeHtml(driverNote())+'">i</span></div></div><div class="row"><label for="sdev">Device</label><select id="sdev"></select></div><div class="row"><label for="ssr">Sample rate</label><select id="ssr"></select></div><div class="row"><label for="sbuf">Buffer size</label><select id="sbuf"></select></div><div class="row"><label>Input</label><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="suse"> Use this device\'s inputs</label></div><p class="mute mono" id="slat" style="font-size:11.5px"></p><h3 style="margin-top:14px">MIDI inputs</h3><div id="smidi"></div><h3 style="margin-top:14px">MIDI outputs</h3><div id="smidio"></div><p class="mute" style="font-size:11.5px">Every device has a node on the canvas; devices that are not enabled are greyed out.</p><p class="status-warn" id="serr" style="min-height:18px"></p>',
        [{label:'Close'},{label:'Apply',primary:true,id:'apply',action:function(dd){apply(dd)}}]);
      var sapi=$('sapi'),sdev=$('sdev'),ssr=$('ssr'),sbuf=$('sbuf'),suse=$('suse');
      apis.forEach(function(a){var o=document.createElement('option');o.value=a.api;o.textContent=a.name;sapi.appendChild(o)});
      if(cur.api)sapi.value=cur.api;
      [32,64,128,256,512,1024,2048].forEach(function(b){var o=document.createElement('option');o.value=b;o.textContent=b+' samples';sbuf.appendChild(o)});
      sbuf.value=cur.bufferSize||512;
      function devs(){var a=apis.filter(function(x){return x.api===sapi.value})[0];return a?a.devices.filter(function(x){return x.outputs>0}):[]}
      function fillDev(){
        sdev.innerHTML='';
        devs().forEach(function(x){var o=document.createElement('option');o.value=x.name;o.textContent=x.name+(x.isDefault?' (default)':'');sdev.appendChild(o)});
        if(cur.device&&devs().some(function(x){return x.name===cur.device}))sdev.value=cur.device;
        fillRates();
      }
      function fillRates(){
        var x=devs().filter(function(q){return q.name===sdev.value})[0]||{sampleRates:[48000],inputs:0};
        ssr.innerHTML='';
        var rs=[44100,48000,88200,96000,176400,192000].filter(function(q){return x.sampleRates.indexOf(q)>-1});
        if(!rs.length)rs=[x.preferredRate||48000];
        rs.forEach(function(q){var o=document.createElement('option');o.value=q;o.textContent=(q/1000)+' kHz';ssr.appendChild(o)});
        ssr.value=cur.sampleRate&&rs.indexOf(cur.sampleRate)>-1?cur.sampleRate:(rs.indexOf(48000)>-1?48000:rs[0]);
        suse.disabled=!x.inputs;suse.checked=x.inputs>0&&cur.useInput!==false;
        lat();
      }
      function lat(){$('slat').textContent='Output latency about '+(sbuf.value/ssr.value*1000).toFixed(1)+' ms (one buffer)'}
      sapi.addEventListener('change',function(){cur=Object.assign({},cur,{device:''});fillDev()});
      sdev.addEventListener('change',fillRates);ssr.addEventListener('change',lat);sbuf.addEventListener('change',lat);
      fillDev();
      $('smidi').innerHTML=midi.length?midi.map(function(m,i){return '<label style="display:flex;gap:8px;align-items:center;font-size:13px;margin:4px 0"><input type="checkbox" data-mi="'+i+'"'+(ENAB_IN.indexOf(m.name)>-1?' checked':'')+'> '+escapeHtml(devLabel(m.name,midi.map(function(q){return q.name})))+(m.gone?' <span class="mute">(not connected)</span>':'')+'</label>'}).join(''):'<p class="mute" style="font-size:12px">No MIDI input devices found.</p>';
      $('smidio').innerHTML=midiO.length?midiO.map(function(m,i){return '<label style="display:flex;gap:8px;align-items:center;font-size:13px;margin:4px 0"><input type="checkbox" data-mo="'+i+'"'+(ENAB_OUT.indexOf(m.name)>-1?' checked':'')+'> '+escapeHtml(devLabel(m.name,midiO.map(function(q){return q.name})))+(m.gone?' <span class="mute">(not connected)</span>':'')+'</label>'}).join(''):'<p class="mute" style="font-size:12px">No MIDI output devices found.</p>';
      function apply(dd){
        $('serr').textContent='';
        var cfg={api:sapi.value,device:sdev.value,sampleRate:+ssr.value,bufferSize:+sbuf.value,useInput:suse.checked};
        var names=[].slice.call(dd.el.querySelectorAll('[data-mi]')).filter(function(c){return c.checked}).map(function(c){return midi[+c.dataset.mi].name});
        var namesO=[].slice.call(dd.el.querySelectorAll('[data-mo]')).filter(function(c){return c.checked}).map(function(c){return midiO[+c.dataset.mo].name});
        applyAudio(cfg).then(function(){return setMidi(names)}).then(function(){return setMidiOut(namesO)}).then(function(){say('Audio and MIDI settings applied');dd.close()}).catch(function(e){$('serr').textContent=e.message});
      }
    });
  }
  // names = every device the user wants on; the engine opens those that are plugged in now, and the others when they are plugged in
  function setMidiOut(names){
    ENAB_OUT=names.slice();var open=names.filter(function(n){return AVAIL_OUT.indexOf(n)>-1});
    return api.call('midi.setOutputs',{names:ENAB_OUT}).then(function(){DEVS_OUT=open;settings.midiOutputs=ENAB_OUT;saveSettings();ensureIo()});
  }
  function setMidi(names){
    ENAB_IN=names.slice();var open=names.filter(function(n){return AVAIL_IN.indexOf(n)>-1});
    return api.call('midi.setInputs',{names:ENAB_IN}).then(function(){DEVS=open;settings.midiInputs=ENAB_IN;saveSettings();ensureIo();pushBindings()});
  }
  // which devices are plugged in now; a device the user switched on that has come back is opened again
  function refreshDevices(){
    // looking for audio devices opens each driver, which can stop the audio that is playing (ASIO drivers stop WASAPI), so not then
    return Promise.all([api.call('midi.inputs'),api.call('midi.outputs'),audioState.running?audioDevs:api.call('audio.devices')]).then(function(r){
      var oldI=AVAIL_IN.join('|'),oldO=AVAIL_OUT.join('|');
      AVAIL_IN=r[0].map(function(a){return a.name});AVAIL_OUT=r[1].map(function(a){return a.name});audioDevs=r[2];
      var p=Promise.resolve();
      if((pref('autoReconnect')&&ENAB_IN.some(function(n){return AVAIL_IN.indexOf(n)>-1&&DEVS.indexOf(n)<0}))||DEVS.some(function(n){return AVAIL_IN.indexOf(n)<0}))p=p.then(function(){return setMidi(ENAB_IN)});
      if((pref('autoReconnect')&&ENAB_OUT.some(function(n){return AVAIL_OUT.indexOf(n)>-1&&DEVS_OUT.indexOf(n)<0}))||DEVS_OUT.some(function(n){return AVAIL_OUT.indexOf(n)<0}))p=p.then(function(){return setMidiOut(ENAB_OUT)});
      return p.then(function(){if(oldI!==AVAIL_IN.join('|')||oldO!==AVAIL_OUT.join('|'))ensureIo()});
    }).catch(function(){});
  }
  var lastDevCheck=0;
  window.addEventListener('focus',function(){if(Date.now()-lastDevCheck>2000&&!project.loading){lastDevCheck=Date.now();refreshDevices()}});
  // the Power button on a device pane
  function toggleDevice(n){
    var id=n.id,list;
    if(id.indexOf('midi:')===0||id.indexOf('midiout:')===0){
      var out=id.indexOf('midiout:')===0,name=id.slice(out?8:5),cur=(out?ENAB_OUT:ENAB_IN).slice(),i=cur.indexOf(name);
      if(i>-1)cur.splice(i,1);else cur.push(name);
      (out?EXTRA_OUT:EXTRA_IN).indexOf(name)<0&&(out?EXTRA_OUT:EXTRA_IN).push(name);  // keep the pane (and its wires) while it is off
      markDirty();
      (out?setMidiOut(cur):setMidi(cur)).then(function(){say(devLabel(name,out?AVAIL_OUT:AVAIL_IN)+(i>-1?' turned off':(out?AVAIL_OUT:AVAIL_IN).indexOf(name)>-1?' turned on':' will turn on when it is plugged in'))}).catch(function(e){fail(e.message)});
      return;
    }
    var cfg=Object.assign({sampleRate:48000,bufferSize:512,useInput:true},settings.audio||{});
    if(id==='aout'){
      if(audioState.running||audioState.waiting){
        api.call('audio.stop').then(function(st){audioState=st;updateAudioPill();ensureIo();markDirty();say('Audio stopped')}).catch(function(e){fail(e.message)});
      }else applyAudio(cfg).then(function(){say('Audio started')}).catch(function(e){fail('Audio could not start: '+e.message)});
      return;
    }
    // the audio input: on or off for the device in use (this restarts audio)
    cfg.useInput=!(audioState.running&&audioState.inputs>0);
    applyAudio(cfg).then(function(){markDirty();say('Audio input '+(cfg.useInput?'turned on':'turned off'))}).catch(function(e){fail('Audio could not start: '+e.message)});
  }

  // ---------- device nodes (audio in/out, MIDI inputs) ----------
  function setIo(id,want,make){
    var n=byId(id);
    if(!want){if(n)removeNodeUi(n);return}
    var o=make();
    if(!n){o.id=id;newNode(o);return}
    var changed=false;
    if(n.ins.length!==o.ins.length||n.outs.length!==o.outs.length){
      n.ins=o.ins;n.outs=o.outs;
      conns=conns.filter(function(c){return (c.a!==id||c.pa.every(function(p){return n.outs.some(function(q){return q.id===p})}))&&(c.b!==id||c.pb.every(function(p){return n.ins.some(function(q){return q.id===p})}))});
      changed=true;
    }
    if(n.t!==o.t||!!n.power!==!!o.power||n.dn!==o.dn){n.t=o.t;n.power=o.power!==false;n.dn=o.dn;changed=true}
    if(changed)renderNode(n);
  }
  // Windows adds the port number to a MIDI device's name ("Oxygen 25 3"). It is only shown when two devices in the list would otherwise look the same.
  function devLabel(name,list){
    if(!/Windows/i.test(navigator.userAgent))return name;
    var short=name.replace(/\s+\d+$/,'');
    if(short===name||!short)return name;
    return (list||[]).filter(function(x){return x.replace(/\s+\d+$/,'')===short}).length>1?name:short;
  }
  function ioNames(prefix,count){var l=[];for(var i=1;i<=count;i++)l.push(prefix+i);return l}
  function union(a,b,c){var l=a.slice();b.concat(c).forEach(function(n){if(l.indexOf(n)<0)l.push(n)});return l}
  // the channels of the audio device in use, from the device list (so the panes show even while audio is stopped or the input is off)
  function audioInfo(){
    var c=settings.audio||{},a=audioDevs.filter(function(x){return x.api===c.api})[0],d=a&&a.devices.filter(function(x){return x.name===c.device})[0];
    return {inputs:d?d.inputs:0,outputs:d?d.outputs:0};
  }
  function ensureIo(){
    var before=nodes.length,ai=audioInfo(),ain=byId('ain'),aout=byId('aout'),run=!!audioState.running;
    var nIn=run&&audioState.inputs>0?audioState.inputs:(ain?ain.outs.length:ai.inputs);
    var nOut=run?audioState.outputs:(aout?aout.ins.length:(ai.outputs||(settings.audio?2:0)));
    var useIn=run&&audioState.inputs>0;
        function wired(id){return conns.some(function(c){return c.a===id||c.b===id})}
    // the selected audio device is always shown; a MIDI device only while it is enabled in Audio and MIDI settings (or while it still has wires)
    function vis(id,enabled){return enabled||wired(id)||!!project.loading}
    setIo('ain',nIn>0,function(){return {eid:'audio-in',t:'Audio input',io:1,x:30,y:40,power:useIn,dn:useIn?'':(run?'Off':'Audio stopped'),ins:[],outs:ch('o',ioNames('In ',nIn),'audio')}});
    setIo('aout',nOut>0,function(){return {eid:'audio-out',t:'Main out',io:1,x:Math.max(700,Math.round($('canvas').clientWidth/zoom-230)),y:60,power:run,dn:run?'':'Audio stopped',ins:ch('i',ioNames('Out ',nOut),'audio'),outs:[]}});
    var inN=union(AVAIL_IN,ENAB_IN,EXTRA_IN),outN=union(AVAIL_OUT,ENAB_OUT,EXTRA_OUT);
    function st(name,enab,avail,open){return !avail?'Not connected':!enab?'Off':open?'':'Off'}
    inN.forEach(function(name,i){var avail=AVAIL_IN.indexOf(name)>-1,on=avail&&ENAB_IN.indexOf(name)>-1&&DEVS.indexOf(name)>-1;
      setIo('midi:'+name,vis('midi:'+name,ENAB_IN.indexOf(name)>-1),function(){return {eid:'midi:'+name,t:'MIDI: '+devLabel(name,inN),io:1,x:30,y:260+i*90,power:on,dn:st(name,ENAB_IN.indexOf(name)>-1,avail,on),ins:[],outs:[{id:'m0',label:'MIDI',type:'midi',on:true}]}})});
    nodes.filter(function(n){return n.id.indexOf('midi:')===0&&(inN.indexOf(n.id.slice(5))<0||(!vis(n.id,ENAB_IN.indexOf(n.id.slice(5))>-1)))}).forEach(removeNodeUi);
    outN.forEach(function(name,i){var avail=AVAIL_OUT.indexOf(name)>-1,on=avail&&ENAB_OUT.indexOf(name)>-1&&DEVS_OUT.indexOf(name)>-1;
      setIo('midiout:'+name,vis('midiout:'+name,ENAB_OUT.indexOf(name)>-1),function(){return {eid:'midiout:'+name,t:'MIDI out: '+devLabel(name,outN),io:1,x:Math.max(700,Math.round($('canvas').clientWidth/zoom-230)),y:260+i*90,power:on,dn:st(name,ENAB_OUT.indexOf(name)>-1,avail,on),ins:[{id:'m0',label:'MIDI',type:'midi',on:true}],outs:[]}})});
    nodes.filter(function(n){return n.id.indexOf('midiout:')===0&&(outN.indexOf(n.id.slice(8))<0||(!vis(n.id,ENAB_OUT.indexOf(n.id.slice(8))>-1)))}).forEach(removeNodeUi);
    if(nodes.length!==before){selWire=selWire&&wireById(selWire)?selWire:null}
    drawWires();
  }

  // ---------- plugin list ----------
  var filt='all',query='',ptab='tag',favOnly=false,tagFilt=[];  // tagFilt: a plugin must have all of these
  function favKey(p){return p.format+'|'+(p.uid||p.path)}
  function isFav(p){return (settings.favourites||[]).indexOf(favKey(p))>-1}
  // most recently added first, no size limit; moving a plugin to the front again de-duplicates it
  function addRecentPlugin(p){var k=favKey(p),r=(settings.recentPlugins||[]).filter(function(x){return x!==k});r.unshift(k);settings.recentPlugins=r;saveSettings();list()}
  function toggleFav(p){var f=settings.favourites=settings.favourites||[],k=favKey(p),i=f.indexOf(k);if(i<0)f.push(k);else f.splice(i,1);saveSettings();list()}
  function dirOf(p){var bs=String.fromCharCode(92),s=String(p.path||'');while(s.length>1&&(s.slice(-1)==='/'||s.slice(-1)===bs))s=s.slice(0,-1);var i=Math.max(s.lastIndexOf(bs),s.lastIndexOf('/'));return i>0?s.slice(0,i):s}
  // The groups a plugin goes under, for each tab: one for each of its tags, none if the tab does not show it.
  var UNTAGGED='Untagged';
  var GROUPERS={
    recent:function(p){return (settings.recentPlugins||[]).indexOf(favKey(p))>-1?['Recently used']:[]},
    tag:function(p,tags){return tags.length?tags:[UNTAGGED]},
    developer:function(p){return [(p.vendor||'').trim()||'Unknown developer']},
    folder:function(p){return [dirOf(p)||'Unknown folder']}
  };
  // Rows picked with a click, Ctrl+click or Shift+click, to be tagged together (favKeys). anchor: where a Shift+click starts from.
  var picked=new Set(),anchor='';
  function showPicked(){document.querySelectorAll('#plist li[data-k]').forEach(function(l){l.classList.toggle('picked',picked.has(l.dataset.k))})}
  function pickRow(li,e){
    var k=li.dataset.k,rows=Array.from(document.querySelectorAll('#plist li[data-k]'));
    var a=rows.findIndex(function(l){return l.dataset.k===anchor}),b=rows.indexOf(li);
    if(e.shiftKey&&a>-1){
      if(!(e.ctrlKey||e.metaKey))picked.clear();
      rows.slice(Math.min(a,b),Math.max(a,b)+1).forEach(function(l){picked.add(l.dataset.k)});
    }else if(e.ctrlKey||e.metaKey){if(picked.has(k))picked.delete(k);else picked.add(k);anchor=k}
    else{picked.clear();picked.add(k);anchor=k}
    showPicked();  // the rows stay as they are, or a double-click would lose its row
  }
  function editRow(li,p){
    var k=favKey(p);
    if(!picked.has(k)){picked.clear();picked.add(k);anchor=k;showPicked()}
    openTagEditor(picked.size<2?[p]:scanData.plugins.filter(function(x){return picked.has(favKey(x))}),li);
  }
  var TAGICON='<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M2 2h5.5l6.5 6.5-5.5 5.5L2 7.5z"/><circle cx="5" cy="5" r=".9"/></svg>';
  // Whether a plugin passes the format, search, favourites and tag filters.
  function passes(p,tags){
    if(filt!=='all'&&p.format!==filt)return false;
    if(query&&[p.name,p.vendor].concat(tags).join('\n').toLowerCase().indexOf(query)<0)return false;
    if(favOnly&&!isFav(p))return false;
    return tagFilt.every(function(t){return tags.indexOf(t)>-1});
  }
  function syncPane(){
    $('favonly').checked=favOnly;
    document.querySelectorAll('#ptabs button').forEach(function(b){b.setAttribute('aria-selected',b.dataset.t===ptab?'true':'false')});
  }
  function list(){
    var ul=$('plist');ul.innerHTML='';
    var groups=Object.create(null),names=[],last=ptab==='tag'?/^Untagged$/:/^Unknown /;
    scanData.plugins.forEach(function(p,i){
      if(!passes(p,plugTags[i]))return;
      GROUPERS[ptab](p,plugTags[i]).forEach(function(g){
        if(!groups[g]){groups[g]=[];names.push(g)}
        groups[g].push({p:p,i:i});
      });
    });
    names.sort(function(a,b){return last.test(a)-last.test(b)||a.toLowerCase().localeCompare(b.toLowerCase())});
    names.forEach(function(g){
      var items=groups[g];
      if(ptab==='recent'){var rl=settings.recentPlugins||[];items.sort(function(a,b){return rl.indexOf(favKey(a.p))-rl.indexOf(favKey(b.p))})}
      else items.sort(function(a,b){return a.p.name.localeCompare(b.p.name)});
      var fk=ptab+'|'+g,closed=!!(settings.folded||{})[fk];
      var h=document.createElement('li');h.className='grp';h.title=g;h.tabIndex=0;h.setAttribute('role','button');h.setAttribute('aria-expanded',closed?'false':'true');
      h.innerHTML='<span class="chev" aria-hidden="true"></span><span class="gname"></span><span class="gcount"></span>';
      h.querySelector('.chev').textContent=closed?'▸':'▾';h.querySelector('.gname').textContent=g;h.querySelector('.gcount').textContent=items.length;
      var fold=function(){var f=settings.folded=settings.folded||{};if(f[fk])delete f[fk];else f[fk]=true;saveSettings();list()};
      h.addEventListener('click',fold);
      h.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();fold()}});
      ul.appendChild(h);
      if(closed)return;
      items.forEach(function(x){
        var li=document.createElement('li');li.draggable=true;li.title=x.p.name+(x.p.vendor?' — '+x.p.vendor:'')+(plugTags[x.i].length?'\nTags: '+plugTags[x.i].join(', '):'')+'\n'+x.p.path;
        li.innerHTML='<button type="button" class="star" draggable="false"></button><span class="nm"></span><button type="button" class="tagbtn" draggable="false" title="Edit tags">'+TAGICON+'</button><span class="tag f-'+x.p.format+'"></span>';
        li.dataset.k=favKey(x.p);
        var tb=li.querySelector('.tagbtn');tb.dataset.k=li.dataset.k;tb.setAttribute('aria-label','Edit the tags of '+x.p.name);
        tb.addEventListener('click',function(e){e.stopPropagation();if(tagPop&&tagPop.at===li)tagPop.close(true);else editRow(li,x.p)});
        tb.addEventListener('dblclick',function(e){e.stopPropagation()});
        li.addEventListener('click',function(e){pickRow(li,e)});
        li.addEventListener('contextmenu',function(e){e.preventDefault();editRow(li,x.p)});
        li.querySelector('.nm').textContent=x.p.name;li.querySelector('.tag').textContent=x.p.format;
        var st=li.querySelector('.star'),fav=isFav(x.p);
        st.textContent=fav?'\u2605':'\u2606';st.classList.toggle('on',fav);st.setAttribute('aria-pressed',fav?'true':'false');
        st.setAttribute('aria-label',(fav?'Remove ':'Add ')+x.p.name+(fav?' from favourites':' to favourites'));st.title=fav?'Remove from favourites':'Add to favourites';
        st.addEventListener('click',function(e){e.stopPropagation();toggleFav(x.p)});
        st.addEventListener('dblclick',function(e){e.stopPropagation()});
        li.addEventListener('dragstart',function(e){e.dataTransfer.setData('text/plain',String(x.i));e.dataTransfer.effectAllowed='copy'});
        li.addEventListener('dblclick',function(){addPlugin(x.p).then(function(n){if(n){selNode=n.id;selWire=null;inspect();drawWires()}})});
        ul.appendChild(li);
      });
    });
    if(!ul.children.length){var e=document.createElement('li');e.className='grp noop';e.textContent=ptab==='recent'&&!(settings.recentPlugins||[]).length?'No recent plugins yet. Add one to the canvas.':favOnly&&!(settings.favourites||[]).length?'No favourites yet. Click a star next to a plugin.':scanData.plugins.length?'No plugins match':'No plugins yet. Scan for plugins.';ul.appendChild(e)}
    // a row that is no longer shown must not be tagged with the others without being seen
    var shown=new Set(Array.from(ul.querySelectorAll('li[data-k]')).map(function(l){return l.dataset.k}));
    picked.forEach(function(k){if(!shown.has(k))picked.delete(k)});
    showPicked();
  }
  $('q').addEventListener('input',function(e){query=e.target.value.toLowerCase();list()});
  $('favonly').addEventListener('change',function(e){favOnly=e.target.checked;settings.favOnly=favOnly;saveSettings();list()});
  $('ptabs').addEventListener('click',function(e){
    var b=e.target.closest('button');if(!b)return;ptab=b.dataset.t;settings.pluginTab=ptab;saveSettings();syncPane();list();
  });
  $('chips').addEventListener('click',function(e){
    var c=e.target.closest('.chip[data-f]');if(!c)return;filt=c.dataset.f;
    document.querySelectorAll('#chips .chip[data-f]').forEach(function(x){x.classList.toggle('on',x===c)});list();
  });
  // ---------- filter by tag
  var tagPop=null;
  function setTagFilter(tags){
    tagFilt=tags;
    var box=$('tagchips');box.innerHTML='';
    tagFilt.forEach(function(t){
      var b=document.createElement('button');b.type='button';b.className='chip tagf on';b.textContent=t+' \u00d7';b.title='Remove this filter';b.setAttribute('aria-label','Remove the filter '+t);
      b.addEventListener('click',function(){setTagFilter(tagFilt.filter(function(x){return x!==t}));$('addTag').focus()});
      box.appendChild(b);
    });
    list();
    if(tagPop)tagPop.place();
  }
  // A small window with a search box and a list of tags, beside the plugin pane. Used by the filter and by the tag editor.
  // o: {label, placeholder, head: html, at: element it belongs to, back: where the focus goes when it closes,
  //     rows(typed): [{t, ct, state: true|false|'mixed'|undefined, text}], pick(row), note(rows, typed), drawn(pop)}
  function openPop(o){
    if(tagPop)tagPop.close(false);
    var pop=document.createElement('div'),hot=0,rows=[],top=o.at.getBoundingClientRect().top;
    pop.className='tagpop';pop.setAttribute('role','dialog');pop.setAttribute('aria-label',o.label);
    pop.innerHTML=(o.head||'')+'<input type="search" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="tagopts"><ul class="tagopts" id="tagopts" role="listbox" aria-multiselectable="true" aria-label="Tags"></ul><p class="tnote"></p>';
    var inp=pop.querySelector('input'),ul=pop.querySelector('ul'),note=pop.querySelector('.tnote');
    inp.placeholder=o.placeholder;inp.setAttribute('aria-label',o.placeholder);inp.maxLength=40;
    function draw(){
      var q=inp.value.trim();
      rows=o.rows(q);
      hot=Math.max(0,Math.min(hot,rows.length-1));
      ul.innerHTML='';
      rows.forEach(function(r,i){
        var li=document.createElement('li');li.id='tagopt'+i;li.setAttribute('role','option');li.setAttribute('aria-selected',r.state===true?'true':'false');
        li.innerHTML=(r.state===undefined?'':'<input type="checkbox" tabindex="-1" aria-hidden="true">')+'<span class="nm"></span><span class="ct"></span>';
        if(r.state!==undefined){var cb=li.querySelector('input');cb.checked=r.state===true;cb.indeterminate=r.state==='mixed'}
        if(r.state==='mixed')li.setAttribute('aria-label',r.t+', on some of them');
        li.querySelector('.nm').textContent=r.text||r.t;li.querySelector('.ct').textContent=r.ct===undefined?'':r.ct;
        li.addEventListener('mousemove',function(){if(hot!==i){hot=i;mark()}});
        li.addEventListener('click',function(){pick(r)});
        ul.appendChild(li);
      });
      note.textContent=o.note?o.note(rows,q):'';note.hidden=!note.textContent;
      if(o.drawn)o.drawn(pop);
      mark();
    }
    function mark(){
      Array.from(ul.children).forEach(function(li,i){li.classList.toggle('hot',i===hot)});
      if(rows.length)inp.setAttribute('aria-activedescendant','tagopt'+hot);else inp.removeAttribute('aria-activedescendant');
    }
    function pick(r){o.pick(r);draw();var i=rows.findIndex(function(x){return x.t===r.t});if(i>-1)hot=i;mark();show()}
    function show(){var li=ul.children[hot];if(li)li.scrollIntoView({block:'nearest'})}
    function outside(e){if(!pop.contains(e.target)&&!o.at.contains(e.target))close(false)}
    function close(focus){
      if(!tagPop||tagPop.el!==pop)return;
      document.removeEventListener('pointerdown',outside,true);window.removeEventListener('resize',place);
      pop.remove();tagPop=null;if(o.closed)o.closed();if(focus&&o.back)o.back();
    }
    // beside the pane if there is room, so that the list stays in view. A row is drawn again when its tags change, so its place is remembered.
    function place(){
      if(o.at.isConnected)top=o.at.getBoundingClientRect().top;
      var s=$('plist').closest('.side').getBoundingClientRect(),w=pop.offsetWidth,h=pop.offsetHeight,x=s.right+4,below=x+w>innerWidth-8;
      if(below)x=innerWidth-w-8;
      pop.style.left=Math.max(8,x)+'px';pop.style.top=Math.max(8,Math.min(below?top+30:top,innerHeight-h-8))+'px';
    }
    inp.addEventListener('input',function(){hot=0;draw()});
    pop.addEventListener('keydown',function(e){
      var btn=e.target.tagName==='BUTTON'||e.target.tagName==='A';
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(rows.length){hot=(hot+(e.key==='ArrowDown'?1:rows.length-1))%rows.length;mark();show()}}
      else if(e.key==='Enter'&&!btn){e.preventDefault();if(rows[hot])pick(rows[hot])}
      else if(e.key==='Escape'){e.preventDefault();close(true)}
      else if(e.key==='Tab'){
        // stays inside: the box and any buttons above the list
        var f=Array.from(pop.querySelectorAll('button,.tagpop>input')).filter(function(x){return x.getClientRects().length&&!x.disabled}),i=f.indexOf(document.activeElement);
        e.preventDefault();if(f.length)f[(i+(e.shiftKey?f.length-1:1))%f.length].focus();
      }
      e.stopPropagation();  // typing here must not work the canvas
    });
    pop.addEventListener('mousedown',function(e){if(e.target!==inp)e.preventDefault()});  // keep the focus in the box
    document.body.appendChild(pop);
    tagPop={el:pop,at:o.at,close:close,place:place,draw:draw,clear:function(){inp.value='';hot=0}};
    draw();place();if(!inp.disabled)inp.focus();else{pop.tabIndex=-1;pop.focus()}
    document.addEventListener('pointerdown',outside,true);window.addEventListener('resize',place);
  }
  function find(t,q){return t.toLowerCase().indexOf(q.toLowerCase())>-1}
  function openTagFilter(){
    var btn=$('addTag'),first=tagFilt.slice();  // chosen tags are on top, but only from the next time it opens: rows must not move under the mouse
    btn.setAttribute('aria-expanded','true');
    openPop({label:'Filter by tag',placeholder:'Find a tag',at:btn,back:function(){btn.focus()},closed:function(){btn.setAttribute('aria-expanded','false')},
      rows:function(q){
        var count=new Map();
        tagFilt.forEach(function(t){count.set(t,0)});
        scanData.plugins.forEach(function(p,i){
          if(passes(p,plugTags[i])&&GROUPERS[ptab](p,plugTags[i]).length)plugTags[i].forEach(function(t){count.set(t,(count.get(t)||0)+1)});
        });
        return Array.from(count.keys()).filter(function(t){return find(t,q)}).sort(function(a,b){return (first.indexOf(b)>-1)-(first.indexOf(a)>-1)||a.toLowerCase().localeCompare(b.toLowerCase())})
          .map(function(t){return {t:t,ct:count.get(t),state:tagFilt.indexOf(t)>-1}});
      },
      pick:function(r){setTagFilter(r.state?tagFilt.filter(function(x){return x!==r.t}):tagFilt.concat(r.t))},
      note:function(rows,q){return rows.length?'Choosing two tags shows plugins that have both.':q?'No tag matches.':'No plugins to filter.'}});
  }
  $('addTag').addEventListener('click',function(){if(tagPop&&tagPop.at===this)tagPop.close(true);else openTagFilter()});

  // ---------- edit tags
  // tagFile: what is in the tag file and where it is. While it cannot be used (why says so), automatic tags still work.
  var tagFile={data:PluginTags.emptyFile(),stamp:'',dir:'',file:'',isDefault:true,fallback:false,usable:false,why:'',loaded:false};
  function tagEntries(){return PluginTags.entryFinder(tagFile.data.plugins)}
  function retag(){
    var find=tagEntries();
    plugTags=scanData.plugins.map(function(p){return PluginTags.tagsFor(p,find(p))});
    list();
    if(tagPop){tagPop.draw();tagPop.place()}
    if(tagWin)tagWin.draw();
  }
  // Takes over what the main process found. If the file cannot be read now but could before, the tags stay as they were.
  function takeTagFile(r){
    var same=tagFile.loaded&&r.file===tagFile.file,data=same?tagFile.data:PluginTags.emptyFile(),stamp='',why='',st=r.status;
    if(st==='gone'&&same)st='new';  // it went while Rigorous was running, so nothing is lost: the next change writes it again
    if(st==='ok'){
      var f=PluginTags.parseFile(r.text);stamp=r.stamp;
      if(f.data)data=f.data;
      else why=f.error==='newer'?'Your tag file was saved by a newer version of Rigorous, so tags cannot be changed here.':'Your tag file is damaged, so tags cannot be changed. It has been left as it is: '+r.file;
    }
    else if(st==='missing')why='The folder for your tags is not available, so tags cannot be changed: '+r.dir;
    else if(st==='gone')why='Your tag file is no longer in its folder, so tags cannot be changed: '+r.dir;
    else if(st==='error')why='Your tag file cannot be read ('+r.error+'), so tags cannot be changed: '+r.file;
    if(why&&why!==tagFile.why)note('warn','Tags',why);
    tagFile={data:data,stamp:stamp,dir:r.dir,file:r.file,isDefault:r.isDefault,fallback:r.fallback,usable:!why,why:why,loaded:same||!why,status:r.status};
    if(st==='ok'&&settings.tagFileLast!==r.file){settings.tagFileLast=r.file;saveSettings()}
    retag();
  }
  // One thing at a time, so that a change is never made to tags that are about to be replaced.
  var tagWork=Promise.resolve();
  function tagJob(job){var r=tagWork.then(job);tagWork=r.catch(function(){});return r}
  function loadTagFile(){
    return tagJob(function(){
      return host.loadTags({folder:settings.tagFolder||'',last:settings.tagFileLast||''}).then(function(r){
        if(r.file===tagFile.file&&r.status===tagFile.status&&r.stamp===tagFile.stamp)return;  // nothing new: drawing the list again would lose the click that gave the focus
        takeTagFile(r);
      });
    }).catch(function(e){tagFile.why='Your tags could not be read: '+e.message;fail(tagFile.why)});
  }
  // Resolves to whether it worked. change(data) returns the changed data. If another computer saved first, its version is taken and the change is made to that.
  function changeTags(change){
    return tagJob(function(){
      function go(tries){
        if(!tagFile.usable)throw new Error(tagFile.why);
        var next=change(tagFile.data),text=PluginTags.fileText(next);
        if(text===PluginTags.fileText(tagFile.data))return true;
        return host.saveTags(tagFile.dir,tagFile.stamp,text).then(function(r){
          if(r.failed)throw new Error('Your tags could not be saved: '+r.error);
          if(r.conflict){
            if(!tries)throw new Error('Your tags could not be saved: the file keeps changing.');
            takeTagFile(Object.assign({dir:tagFile.dir,file:tagFile.file,isDefault:tagFile.isDefault,fallback:tagFile.fallback},r));
            return go(tries-1);
          }
          tagFile.data=next;tagFile.stamp=r.stamp;tagFile.status='ok';
          if(settings.tagFileLast!==tagFile.file){settings.tagFileLast=tagFile.file;saveSettings()}
          retag();
          return true;
        });
      }
      return go(3);
    }).catch(function(e){fail(e.message);if(tagWin)tagWin.say(e.message);return false});
  }
  function giveTag(ps,t,on){return changeTags(function(d){return PluginTags.setTag(d,ps,t,on)})}
  // the folder may be shared with another computer
  window.addEventListener('focus',function(){if(tagFile.file)loadTagFile()});

  // Makes a folder the one for the tag file ('' for the default one), taking the tags along. Resolves to true if it was changed.
  function setTagFolder(folder){
    return tagJob(function(){return host.inspectTags(folder)}).then(function(r){
      if(r.file===tagFile.file&&tagFile.usable&&r.isDefault===tagFile.isDefault)return false;
      var there=null;
      if(r.status==='missing'||!r.writable)return sorry('Rigorous cannot save files in this folder. Choose another one.',r.dir);
      if(r.status==='error')return sorry('The tag file in this folder cannot be read.',r.file);
      if(r.status==='ok'){
        var f=PluginTags.parseFile(r.text);
        if(f.error)return sorry(f.error==='newer'?'This folder has a tag file saved by a newer version of Rigorous.':'This folder has a file called plugin-tags.json that is damaged or is not a tag file. Move it away first.',r.file);
        there=f.data;
      }
      function use(data){
        var text=data&&PluginTags.fileText(data);
        return tagJob(function(){
          return (text&&text!==r.text?host.saveTags(r.dir,r.stamp,text):Promise.resolve({stamp:r.stamp})).then(function(s){
            if(s.failed||s.conflict)throw new Error('The tag file could not be saved in '+r.dir+(s.error?': '+s.error:'. Try again.'));
            if(folder)settings.tagFolder=folder;else delete settings.tagFolder;
            if(s.stamp)settings.tagFileLast=r.file;else delete settings.tagFileLast;
            saveSettings();
            takeTagFile({status:s.stamp?'ok':'new',text:text||r.text,stamp:s.stamp,dir:r.dir,file:r.file,isDefault:r.isDefault,fallback:r.fallback});
            return true;
          });
        }).catch(function(e){return sorry(e.message,'')});
      }
      var mine=tagFile.data.plugins.length||tagFile.data.tags.length;
      if(!there)return use(mine?tagFile.data:null);
      if(!mine||r.file===tagFile.file)return use(null);
      return new Promise(function(done){
        var d=dialog('Tags already in this folder',480,'<p style="margin:0">This folder already has a tag file, with tags for '+there.plugins.length+' plugin'+(there.plugins.length===1?'':'s')+'. You have tags for '+tagFile.data.plugins.length+' here.</p><p class="mute" style="font-size:12px;margin:10px 0 0">Merging keeps both. Where they disagree about a plugin, the tags you have here win.</p>',[
          {label:'Cancel'},
          {label:'Use the tags in the folder',action:function(){answer=null;finish()}},
          {label:'Merge',primary:true,action:function(){answer=PluginTags.merge(there,tagFile.data);finish()}}]),answer;
        d.foot.firstChild.style.marginRight='auto';
        function finish(){d.onclose=null;d.close();use(answer).then(done)}
        d.onclose=function(){done(false)};
      });
    });
    function sorry(text,where){dialog('Plugin tags',480,'<p style="margin:0">'+escapeHtml(text)+'</p>'+(where?'<p class="mute mono" style="font-size:12px;margin:10px 0 0;word-break:break-all">'+escapeHtml(where)+'</p>':''),[{label:'Close',primary:true}]);return false}
  }

  // ---------- the Plugin tags window
  var tagWin=null;  // {draw, say} while it is open
  function count(n,one,many){return n+' '+(n===1?one:many||one+'s')}
  function openTags(){
    if(tagWin)return;
    var q='',edit=null,said='';  // edit: the tag being renamed, or '' for a new one
    var d=dialog('Plugin tags',720,'<div class="tagbar"><input type="search" id="twq" placeholder="Find a tag" aria-label="Find a tag"><button class="btn" id="twNew">New tag</button></div><div class="tagscroll"><table class="ttable"><thead><tr><th>Tag</th><th class="num">Plugins</th><th class="num">Added or imported</th><th></th></tr></thead><tbody></tbody></table></div><p class="twsay" role="status" hidden></p><p class="mute twnote"></p>',[
      {label:'Import...',id:'imp',action:importFile},{label:'Export...',id:'exp',action:exportFile},{label:'Import from REAPER...',id:'reaper',action:importReaper},{label:'Import from OwlPlug...',id:'owl',action:importOwl},{label:'Close',primary:true}]);
    var tb=d.body.querySelector('tbody'),btns=Array.from(d.foot.children);
    btns[btns.length-1].style.marginLeft='auto';d.foot.style.justifyContent='flex-start';d.foot.style.flexWrap='wrap';
    function tell(m){said=m||'';var p=d.body.querySelector('.twsay');p.textContent=said;p.hidden=!said}
    function draw(){
      var all=PluginTags.allTags(tagFile.data),find1=tagEntries(),n=new Map(),mine=new Map(),none=0,field=tb.querySelector('input'),typed=field&&field.value;
      function up(m,t){t=t.toLowerCase();m.set(t,(m.get(t)||0)+1)}
      scanData.plugins.forEach(function(p,i){
        var e=find1(p)||{};
        if(!plugTags[i].length)none++;
        plugTags[i].forEach(function(t){up(n,t);if(PluginTags.has(e.add,t)||PluginTags.has(e.imported,t))up(mine,t)});
      });
      tb.innerHTML='';
      if(edit==='')tb.appendChild(editRow1(''));
      all.filter(function(t){return find(t,q)}).forEach(function(t){
        if(t===edit){tb.appendChild(editRow1(t));return}
        var tr=document.createElement('tr'),k=t.toLowerCase(),own=!PluginTags.has(PluginTags.STANDARD,t);
        tr.innerHTML='<td class="nm"></td><td class="num">'+(n.get(k)||0)+'</td><td class="num">'+(mine.get(k)||'\u2013')+'</td><td class="acts"></td>';
        tr.firstChild.textContent=t;
        var a=tr.lastChild;
        if(!own)a.innerHTML='<span class="mute" title="Built-in tags cannot be renamed or deleted, because Rigorous gives them to plugins by itself">Built in</span>';
        else [['Rename',function(){edit=t;draw();focusEdit()}],['Merge into...',function(){mergeTag(t)}],['Delete',function(){removeTag(t)}]].forEach(function(x){
          var b=document.createElement('button');b.className='btn'+(x[0]==='Delete'?' danger':'');b.textContent=x[0];b.disabled=!tagFile.usable;b.setAttribute('aria-label',x[0].replace('...','')+' '+t);b.addEventListener('click',function(){tell('');x[1]()});a.appendChild(b);
        });
        tb.appendChild(tr);
      });
      if(!tb.children.length)tb.innerHTML='<tr><td colspan="4" class="mute">No tag matches.</td></tr>';
      if(typed!==undefined&&tb.querySelector('input')&&edit!==null){tb.querySelector('input').value=typed;focusEdit()}
      $('twNew').disabled=!tagFile.usable;
      btns.forEach(function(b){if(/^Import/.test(b.textContent))b.disabled=!tagFile.usable});
      d.body.querySelector('.twnote').textContent=(none?count(none,'plugin has','plugins have')+' no tag. ':'')+(tagFile.usable?'Your tags are saved in '+tagFile.file:tagFile.why);
    }
    function focusEdit(){var i=tb.querySelector('input');if(i)i.focus()}
    function editRow1(t){
      var tr=document.createElement('tr');tr.className='ed';
      tr.innerHTML='<td colspan="3"><input type="text" maxlength="40"></td><td class="acts on"><button class="btn">Save</button><button class="btn">Cancel</button></td>';
      var i=tr.querySelector('input'),b=tr.querySelectorAll('button');i.value=t;i.setAttribute('aria-label',t?'New name for '+t:'Name of the new tag');i.placeholder=t?'':'Name of the new tag';
      function stop(){edit=null;draw();$('twq').focus()}
      function save(){
        var to=PluginTags.cleanTag(i.value),there=PluginTags.allTags(tagFile.data).find(function(x){return PluginTags.same(x,to)});
        if(!to){tell(i.value.trim()?'This cannot be the name of a tag.':'Type a name first.');return}
        if(to===t){stop();return}
        if(there&&there!==t){
          if(!t){tell('There is already a tag called '+there+'.');return}
          ask('Merge tags','There is already a tag called '+there+'. Merge '+t+' into it?','Merge',function(){edit=null;rename(t,there)});return;
        }
        edit=null;
        if(t)rename(t,to);
        else changeTags(function(x){return PluginTags.addTag(x,to)}).then(function(ok){if(ok)tell('Added '+to+'. Right-click plugins in the list to give it to them.');draw();$('twq').focus()});
      }
      b[0].addEventListener('click',save);b[1].addEventListener('click',function(){tell('');stop()});
      i.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();save()}else if(e.key==='Escape'){tell('');stop()}else return;e.stopPropagation()});
      return tr;
    }
    function rename(t,to){
      var merged=PluginTags.has(PluginTags.allTags(tagFile.data),to)&&!PluginTags.same(t,to);
      changeTags(function(x){return PluginTags.renameTag(x,t,to)}).then(function(ok){
        if(ok){setTagFilter(tagFilt.map(function(f){return PluginTags.same(f,t)?to:f}).filter(function(f,i,a){return a.indexOf(f)===i}));tell(merged?t+' is now part of '+to+'.':'Renamed '+t+' to '+to+'.')}
        draw();if($('twq'))$('twq').focus();
      });
    }
    function mergeTag(t){
      var m=dialog('Merge '+t,400,'<label class="mergeinto">Merge into <select></select></label><p class="mute" style="font-size:12px;margin:12px 0 0">Plugins with '+escapeHtml(t)+' get this tag instead.</p>',[{label:'Cancel'},{label:'Merge',primary:true,action:function(){var to=m.body.querySelector('select').value;m.close();rename(t,to)}}]);
      PluginTags.allTags(tagFile.data).forEach(function(x){if(x!==t){var o=document.createElement('option');o.textContent=o.value=x;m.body.querySelector('select').appendChild(o)}});
      m.body.querySelector('select').focus();
    }
    function removeTag(t){
      var used=tagFile.data.plugins.filter(function(e){return PluginTags.has(e.add,t)||PluginTags.has(e.imported,t)}).length;
      function go(){changeTags(function(x){return PluginTags.deleteTag(x,t)}).then(function(ok){if(ok){setTagFilter(tagFilt.filter(function(f){return !PluginTags.same(f,t)}));tell('Deleted '+t+'.')}draw();if($('twq'))$('twq').focus()})}
      if(used)ask('Delete '+t,'This takes '+t+' off '+count(used,'plugin')+', including any that are not on this computer. It cannot be undone.','Delete',go);else go();
    }
    function ask(title,text,yes,action){
      var a=dialog(title,440,'<p style="margin:0">'+escapeHtml(text)+'</p>',[{label:'Cancel'},{label:yes,primary:true,action:function(){a.close();action()}}]);
      a.foot.lastChild.focus();
    }

    // ----- export and import
    function exportFile(){
      host.exportTags(PluginTags.fileText(tagFile.data)).then(function(f){if(f)tell('Your tags were exported to '+f)}).catch(function(e){tell('The tags could not be exported: '+plain(e))});
    }
    function plain(e){return String(e.message||e).replace(/^Error invoking remote method '[^']*': (Error: )?/,'')}
    function importFile(){host.pickTags().then(function(f){if(f)readFile(f)}).catch(function(e){tell('The file could not be read: '+plain(e))})}
    // Either kind of JSON file is taken, whichever button was used.
    function readFile(f){
      var o=TagImport.readOwlPlug(f.text);
      if(o){fromProgram('OwlPlug','labels',o);return}
      var r=PluginTags.parseFile(f.text);
      if(r.error){tell(r.error==='newer'?'This file was saved by a newer version of Rigorous.':'This is not a tag file from Rigorous or a JSON export from OwlPlug: '+f.file);return}
      var there=r.data,find1=PluginTags.entryFinder(there.plugins),here=scanData.plugins.filter(function(p){return find1(p)}).length;
      if(!there.plugins.length&&!there.tags.length){tell('There are no tags in this file.');return}
      var m=dialog('Import tags',520,'<p style="margin:0">This file has tags saved by Rigorous.</p>'+sums([[there.plugins.length,'plugins have tags in the file'],[here,'plugins here will use them']])+'<p class="mute" style="font-size:12px;margin:12px 0 0">Your own tags are kept. Where the two disagree about a tag, the file wins.</p>',[{label:'Cancel'},{label:'Import tags',primary:true,action:function(){
        m.close();changeTags(function(x){return PluginTags.merge(x,there)}).then(function(ok){if(ok)tell('The tags were imported.')});
      }}]);
      m.foot.lastChild.focus();
    }
    function sums(rows){return '<div class="sum">'+rows.map(function(r){return '<b>'+r[0]+'</b><span>'+r[1]+'</span>'}).join('')+'</div>'}
    function importOwl(){
      var m=dialog('Import tags from OwlPlug',520,'<p style="margin:0">Save your plugin list from OwlPlug first:</p><ol class="steps"><li>Open Plugins in OwlPlug and choose Export.</li><li>Change CSV to JSON. The CSV file has no labels.</li><li>Save the file, then choose it here.</li></ol><p class="mute" style="font-size:12px;margin:0">Labels need OwlPlug 2.2.0 or later.</p>',[{label:'Cancel'},{label:'Choose file...',primary:true,action:function(){m.close();importFile()}}]);
      m.foot.lastChild.focus();
    }
    function importReaper(){
      function got(f){
        if(!f)return;
        var e=TagImport.readReaper(f);
        if(!e||!e.length){tell('There are no plugin categories in this file: '+f.file);return}
        fromProgram('REAPER','categories',e);
      }
      function bad(e){tell('REAPER\u2019s categories could not be read: '+plain(e))}
      host.reaperTags().then(function(f){
        if(f){got(f);return}
        var m=dialog('Import tags from REAPER',480,'<p style="margin:0">REAPER\u2019s plugin categories were not found on this computer. If you use a portable REAPER, choose the file reaper-fxtags.ini in its folder.</p>',[{label:'Cancel'},{label:'Choose file...',primary:true,action:function(){m.close();host.pickReaperTags().then(function(x){if(x===null)return;got(x)}).catch(bad)}}]);
        m.foot.lastChild.focus();
      }).catch(bad);
    }
    // Shows what was found and lets the user choose, before anything is saved. word: what the program calls its tags.
    function fromProgram(name,word,entries){
      if(!entries.length){tell('No plugin has a label in this file. Labels need OwlPlug 2.2.0 or later.');return}
      var r=TagImport.match(entries,scanData.plugins),tags=TagImport.tagList(r.hits),find1=tagEntries(),favs=r.hits.filter(function(h){return h.fav&&!isFav(h.p)}).map(function(h){return h.p});
      var untagged=r.hits.filter(function(h){return TagImport.bare(h.p,find1(h.p))}).length;
      if(!r.hits.length){tell(name+' has '+word+', but none are for plugins in Rigorous.');return}
      var m=dialog('Import tags from '+name,560,'<p style="margin:0">'+name+' has '+word+' for plugins you also have in Rigorous.</p>'+
        sums([[r.hits.length,'plugins matched'],[untagged,'of them have no tag in Rigorous yet, or only Instrument']].concat(r.skipped?[[r.skipped,name+' entries skipped: plugin not found here']]:[]))+
        '<label class="ck"><input type="checkbox" id="tiBare"'+(name==='REAPER'?' checked':'')+'> Only add tags to plugins that have none, or only Instrument</label>'+
        (favs.length?'<label class="ck"><input type="checkbox" id="tiFav" checked> Make '+count(favs.length,'plugin')+' with the label Favorite a favourite</label>':'')+
        (tags.length?'<p class="mute" style="font-size:12px;margin:14px 0 4px">Tags to import</p><div class="titags"></div>':'')+
        '<p class="mute" style="font-size:12px;margin:12px 0 0">Nothing is taken away, and tags you removed stay removed.</p>',[{label:'Cancel'},{label:'Import',primary:true,action:go}]);
      var box=m.body.querySelector('.titags'),ok=m.foot.lastChild;
      tags.forEach(function(t){
        var l=document.createElement('label');l.className='ck';l.innerHTML='<input type="checkbox"> <span></span> <span class="mute"></span>';
        l.firstChild.checked=!t.odd;l.firstChild.dataset.t=t.t;l.children[1].textContent=t.t;l.children[2].textContent=t.n;box.appendChild(l);
      });
      function opts(){return {bareOnly:$('tiBare').checked,skip:Array.from(m.body.querySelectorAll('.titags input:not(:checked)')).map(function(x){return x.dataset.t})}}
      function wantFav(){return favs.length&&$('tiFav').checked}
      function sum(){
        var n=TagImport.apply(tagFile.data,r.hits,opts()).count;
        ok.textContent=n?'Import tags for '+count(n,'plugin'):wantFav()?'Add '+count(favs.length,'favourite'):'Nothing new to import';ok.disabled=!n&&!wantFav();
      }
      function go(){
        var o=opts(),n=0,f=wantFav()?favs:[];m.close();
        changeTags(function(x){var a=TagImport.apply(x,r.hits,o);n=a.count;return a.data}).then(function(done){
          if(!done)return;
          if(f.length){settings.favourites=(settings.favourites||[]).concat(f.filter(function(p){return !isFav(p)}).map(favKey));saveSettings();list()}
          tell([n?'Added tags to '+count(n,'plugin')+'.':'',f.length?'Added '+count(f.length,'favourite')+'.':''].join(' ').trim());
        });
      }
      m.body.addEventListener('change',sum);sum();if(!ok.disabled)ok.focus();
    }

    $('twq').addEventListener('input',function(){q=this.value.trim();edit=null;draw()});
    $('twNew').addEventListener('click',function(){tell('');edit='';draw();d.body.querySelector('.tagscroll').scrollTop=0;focusEdit()});
    tagWin={draw:draw,say:tell,read:readFile};
    d.onclose=function(){tagWin=null};
    draw();$('twq').focus();
  }

  // The editor for one plugin (its tags as chips) or several (a list with ticks). at: the row it was opened from.
  function openTagEditor(ps,at){
    var one=ps.length===1?ps[0]:null,where=favKey(ps[0]);
    var head=one?'<h4></h4><p class="tsub"></p><div class="tagset"></div><p class="tgone" hidden></p>':'<h4></h4><p class="tsub">A dash means only some of them have the tag.</p>';
    function tagsOf(p){return PluginTags.tagsFor(p,tagEntries()(p))}
    var first=new Set();ps.forEach(function(p){tagsOf(p).forEach(function(t){first.add(t)})});  // on top; fixed, so rows do not move under the mouse
    openPop({label:'Edit tags',placeholder:one?'Add a tag':'Find or create a tag',head:head,at:at,
      back:function(){var b=Array.from(document.querySelectorAll('#plist .tagbtn')).find(function(x){return x.dataset.k===where});(b||$('q')).focus()},
      rows:function(q){
        if(!tagFile.usable)return [];
        var count=new Map(),all=PluginTags.allTags(tagFile.data);
        ps.forEach(function(p){tagsOf(p).forEach(function(t){count.set(t,(count.get(t)||0)+1)})});
        var rows=all.filter(function(t){return find(t,q)&&!(one&&count.get(t))}).map(function(t){var n=count.get(t)||0;return one?{t:t}:{t:t,state:n===ps.length?true:n?'mixed':false}});
        // the ones they have come first
        if(!one)rows.sort(function(a,b){return (first.has(b.t)?1:0)-(first.has(a.t)?1:0)});
        var fresh=PluginTags.cleanTag(q);
        if(fresh&&!PluginTags.has(all,fresh))rows.push({t:fresh,text:'Create \u201c'+fresh+'\u201d',state:one?undefined:false,fresh:true});
        return rows;
      },
      pick:function(r){
        if(one||r.fresh)tagPop.clear();
        giveTag(ps,r.t,r.state!==true);
      },
      note:function(rows,q){return tagFile.usable?(!rows.length&&q?(one&&PluginTags.has(tagsOf(one),q)?'It has this tag already.':'This cannot be a tag.'):''):tagFile.why+' You can choose another folder in Preferences.'},
      drawn:function(pop){
        pop.querySelector('h4').textContent=one?one.name:ps.length+' plugins selected';
        pop.querySelector('.tagpop>input').hidden=pop.querySelector('.tagpop>input').disabled=!tagFile.usable;
        if(!one)return;
        pop.querySelector('.tsub').textContent=one.vendor||'Unknown developer';
        var e=tagEntries()(one)||{},box=pop.querySelector('.tagset'),gone=pop.querySelector('.tgone');box.innerHTML='';
        tagsOf(one).forEach(function(t){
          var own=PluginTags.has(e.add,t)||PluginTags.has(e.imported,t),s=document.createElement('span');s.className='tg'+(own?'':' auto');s.title=PluginTags.has(e.add,t)?'Added by you':own?'Imported':'Automatic';
          s.innerHTML='<span></span><button type="button">\u00d7</button>';s.firstChild.textContent=t;
          var b=s.lastChild;b.setAttribute('aria-label','Remove '+t);b.disabled=!tagFile.usable;b.addEventListener('click',function(){giveTag(ps,t,false).then(focusBox)});
          box.appendChild(s);
        });
        gone.hidden=!(e.remove||[]).length;gone.innerHTML='';
        (e.remove||[]).forEach(function(t,i){
          gone.appendChild(document.createTextNode((i?' ':'Removed: ')+t+' '));
          var b=document.createElement('button');b.type='button';b.className='linkbtn';b.textContent='Put back';b.setAttribute('aria-label','Put back '+t);b.disabled=!tagFile.usable;
          b.addEventListener('click',function(){giveTag(ps,t,true).then(focusBox)});gone.appendChild(b);
        });
      }});
    function focusBox(){var i=tagPop&&tagPop.el.querySelector('.tagpop>input');if(i&&!i.disabled)i.focus()}
  }
  var cvEl=$('canvas');
  cvEl.addEventListener('dragover',function(e){if(e.dataTransfer.types.indexOf('text/plain')>-1){e.preventDefault();e.dataTransfer.dropEffect='copy'}});
  cvEl.addEventListener('drop',function(e){
    var i=+e.dataTransfer.getData('text/plain'),p=scanData.plugins[i];if(!p)return;e.preventDefault();
    var r=stage.getBoundingClientRect();
    addPlugin(p,Math.max(0,Math.round((e.clientX-r.left)/zoom-80)),Math.max(0,Math.round((e.clientY-r.top)/zoom-20))).then(function(n){if(n){selNode=n.id;selWire=null;inspect();drawWires()}});
  });

  // ---------- project files ----------
  function plain(o){return JSON.parse(JSON.stringify(o,function(k,v){return k==='_prev'?undefined:v}))}
  function cleanLearn(l){return normL(l)}
  function serialize(){
    var jobs=nodes.map(function(n){
      var o={id:n.id,kind:n.io?(n.id==='ain'?'audio-in':n.id==='aout'?'audio-out':n.id.indexOf('midiout:')===0?'midi-out':'midi-in'):'plugin',x:n.x,y:n.y,learn:cleanLearn(n.learn)};
      if(n.io){if(n.id.indexOf('midi:')===0)o.device=n.id.slice(5);else if(n.id.indexOf('midiout:')===0)o.device=n.id.slice(8);return Promise.resolve(o)}
      o.format=n.f;o.path=n.path;o.uid=n.uid;o.title=n.t;o.selfDpi=!!n.selfDpi;if(n.name)o.name=n.name;o.power=n.power;o.bypass=n.bypass;o.guiOpen=n.guiOpen;if(n.guiPos)o.guiPos=n.guiPos;o.ports={ins:n.ins,outs:n.outs};if(n.sh)o.chH=n.sh;if(n.osh)o.outShown=n.osh;
      if(n.missing){if(n.state)o.state=n.state;return Promise.resolve(o)}
      return api.call('plugin.getState',{nodeId:n.eid}).then(function(r){if(r.state)o.state=r.state;return o}).catch(function(){return o});
    });
    return Promise.all(jobs).then(function(ns){
      var cs=$('canvas');
      return plain({format:'rigorous-project',version:1,
        engine:{audio:settings.audio||null,midiInputs:ENAB_IN,midiOutputs:ENAB_OUT},tempo:T.bpm,
        view:{zoom:zoom,scrollLeft:cs.scrollLeft,scrollTop:cs.scrollTop},learn:cleanLearn(G.learn),
        nodes:ns,connections:conns.map(function(c){var o={id:c.id,a:c.a,pa:c.pa,b:c.b,pb:c.pb,type:c.type,en:c.en,learn:cleanLearn(c.learn)};if(c.type==='audio'&&c.gain)o.gain=c.gain;if(c.filter)o.filter=c.filter;return o})});
    });
  }
  function doSave(saveAs){
    return serialize().then(function(obj){return host.saveProject(project.path,JSON.stringify(obj,null,2),saveAs)}).then(function(p){
      if(!p)return false;project.path=p;project.dirty=false;updateTitle();say('Saved '+baseName(p));return true});
  }
  function clearProject(){
    nodes.slice().forEach(function(n){if(!n.io)removeNodeUi(n)});
    conns=[];cid=1;nid=1;G.learn={};selNode='';multi=[];selWire=null;lastGraph='';
    mons.slice().forEach(closeMon);
    api.call('gui.closeAll').catch(function(){});
  }
  function confirmDiscard(){
    if(!project.dirty)return Promise.resolve(true);
    return new Promise(function(res){
      var d=dialog('Unsaved changes',420,'<p style="margin:0">Save changes to this project first?</p>',[
        {label:'Cancel',action:function(dd){dd.close();res(false)}},
        {label:'Discard',action:function(dd){dd.close();res(true)}},
        {label:'Save',primary:true,action:function(dd){dd.close();doSave(false).then(function(ok){res(ok)})}}]);
      d.onclose=function(){};
    });
  }
  function newProject(){
    return confirmDiscard().then(function(ok){if(!ok)return;project.loading=true;clearProject();project.path=null;project.dirty=false;updateTitle();project.loading=false;zoom=pref('defaultZoom')/100;if(window.phFit)window.phFit();inspect();drawWires();say('New project')});
  }
  // a translucent spinner in the middle of the visible canvas while a project loads
  // busy(true,'Loading project...') shows the spinner with a line of text under it; busy(false) removes both
  function busy(on,text){
    var b=document.getElementById('busy'),t=document.getElementById('busytxt');
    if(!on){if(b)b.remove();if(t)t.remove();return}
    if(!b){b=document.createElement('div');b.id='busy';document.body.appendChild(b);t=document.createElement('div');t.id='busytxt';t.setAttribute('role','status');document.body.appendChild(t)}
    var r=$('canvas').getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
    b.style.left=cx+'px';b.style.top=cy+'px';t.style.left=cx+'px';t.style.top=(cy+44)+'px';
    if(text!==undefined)t.textContent=text;
  }
  // Devices are named by the engine without the part that depends on the USB port ("Oxygen 25 2" -> "Oxygen 25"). Names saved by
  // an older version, or from another port, are mapped to the name of the device that is plugged in now, so the wires follow it.
  // f(kind,name) is called for every MIDI device name in the project ('in' or 'out') and returns the name to keep.
  function mapDevNames(x,f){
    function str(v,key,parent){
      if(key==='id'||key==='a'||key==='b'||key==='ref'||key==='eid'){  // node ids and wire ends
        if(v.indexOf('midiout:')===0)return 'midiout:'+f('out',v.slice(8));
        if(v.indexOf('midi:')===0)return 'midi:'+f('in',v.slice(5));
      }
      if(key==='dev'&&v!=='any')return f('in',v);
      if(key==='device'&&parent&&parent.kind==='midi-in')return f('in',v);
      if(key==='device'&&parent&&parent.kind==='midi-out')return f('out',v);
      return v;
    }
    (function go(o,key,parent){
      if(Array.isArray(o)){
        var kind=key==='midiInputs'?'in':key==='midiOutputs'?'out':'';
        for(var i=0;i<o.length;i++){
          if(typeof o[i]==='string')o[i]=kind?f(kind,o[i]):str(o[i],key,parent);
          else if(o[i]&&typeof o[i]==='object')go(o[i],key,o);
        }
        if(kind){var seen={};for(var j=o.length-1;j>=0;j--){if(seen[o[j]])o.splice(j,1);else seen[o[j]]=1}}
      }else if(o&&typeof o==='object'){
        Object.keys(o).forEach(function(k){
          if(typeof o[k]==='string')o[k]=str(o[k],k,o);else if(o[k]&&typeof o[k]==='object')go(o[k],k,o);
        });
      }
    })(x,'',null);
  }
  function resolveDevNames(obj){
    var c={in:[],out:[]};
    mapDevNames(obj,function(k,n){if(c[k].indexOf(n)<0)c[k].push(n);return n});
    return Promise.all([c.in.length?api.call('midi.resolve',{names:c.in}):[],c.out.length?api.call('midi.resolve',{names:c.out,output:true}):[]]).then(function(r){
      var m={in:{},out:{}};
      c.in.forEach(function(n,i){m.in[n]=r[0][i]||n});c.out.forEach(function(n,i){m.out[n]=r[1][i]||n});
      mapDevNames(obj,function(k,n){return m[k][n]||n});
      return obj;
    }).catch(function(){return obj});  // an engine that does not know midi.resolve: keep the names as they are
  }
  function loadProject(obj,path){return resolveDevNames(obj).then(function(){return loadProject0(obj,path)})}
  function loadProject0(obj,path){
    busy(true,'Loading project...');
    project.loading=true;clearProject();
    var saved=obj.nodes||[];
    var names=(obj.engine&&obj.engine.midiInputs)||[];
    // devices the project has panes for are shown even if they are unplugged or off, so their wires are kept
    EXTRA_IN=saved.filter(function(n){return n.kind==='midi-in'&&n.device}).map(function(n){return n.device});
    EXTRA_OUT=saved.filter(function(n){return n.kind==='midi-out'&&n.device}).map(function(n){return n.device});
    return api.call('midi.inputs').then(function(avail){
      AVAIL_IN=avail.map(function(a){return a.name});
      return setMidi(names);
    }).then(function(){
      var namesO=(obj.engine&&obj.engine.midiOutputs)||[];
      return api.call('midi.outputs').then(function(avail){
        AVAIL_OUT=avail.map(function(a){return a.name});
        return setMidiOut(namesO);
      });
    }).then(function(){
      var chain=Promise.resolve(),plugs=saved.filter(function(n){return n.kind==='plugin'}),pi=0;
      plugs.forEach(function(s){
        chain=chain.then(function(){busy(true,'Loading plugin '+(s.name||s.title||'')+' ('+(++pi)+' of '+plugs.length+')...');return addPlugin({format:s.format,path:s.path,uid:s.uid,name:s.title},s.x,s.y,s)});
      });
      return chain;
    }).then(function(){
      saved.filter(function(n){return n.kind!=='plugin'}).forEach(function(s){var n=byId(s.id);if(n){n.x=s.x;n.y=s.y;n.learn=normL(s.learn)}});
      nodes.forEach(function(n){if(els[n.id]){els[n.id].style.left=n.x+'px';els[n.id].style.top=n.y+'px'}});
      (obj.connections||[]).forEach(function(c){
        if(!byId(c.a)||!byId(c.b))return;
        var an=byId(c.a);
        if(c.type==='midi'&&an&&!an.io&&an.outs.some(function(q){return q.id==='mo0'}))c.pa=c.pa.map(function(p){return p==='m0'?'mo0':p});  // projects saved before the MIDI output had its own id
        var w={id:c.id,a:c.a,pa:c.pa,b:c.b,pb:c.pb,type:c.type,en:c.en!==false,gain:typeof c.gain==='number'?c.gain:0,learn:normL(c.learn)};if(c.type==='midi')w.filter=Object.assign(dflt(),c.filter||{});
        conns.push(w);cid=Math.max(cid,c.id+1);
      });
      G.learn=normL(obj.learn);
      T.bpm=obj.tempo||120;syncT();api.call('transport.tempo',{bpm:T.bpm}).catch(function(){});
      var cs=$('canvas');
      if(obj.view){zoom=obj.view.zoom||1;if(window.phFit)window.phFit();cs.scrollLeft=obj.view.scrollLeft||0;cs.scrollTop=obj.view.scrollTop||0}
      addRecent(path);
      busy(false);project.path=path;project.dirty=false;project.loading=false;updateTitle();editSeq++;setTimeout(takeSnapshot,3000);setTimeout(function(){project.dirty=false;updateTitle()},300);
      selNode='';multi=[];selWire=null;lastGraph='';pushBindings();inspect();ensureIo();
      var missing=nodes.filter(function(n){return n.missing}).length;
      if(missing)note('warn','Missing plugins','Opened '+baseName(path)+' ('+missing+' plugin'+(missing>1?'s':'')+' could not be loaded)');else say('Opened '+baseName(path));
    }).catch(function(e){busy(false);project.loading=false;fail('Could not open the project: '+e.message)});
  }
  // the last two projects that were loaded, newest first (kept in the app settings)
  function addRecent(p){if(!p)return;var r=(settings.recent||[]).filter(function(x){return x!==p});r.unshift(p);settings.recent=r.slice(0,pref('recentCount'));saveSettings()}
  function openRecent(p){
    return confirmDiscard().then(function(ok){
      if(!ok)return;
      return host.openProjectPath(p).then(function(f){
        var obj;
        try{obj=JSON.parse(f.text)}catch(e){fail('That file is not a Rigorous project');return}
        if(obj.format!=='rigorous-project'&&obj.format!=='pluginhost-project'){fail('That file is not a Rigorous project');return}
        return loadProject(obj,f.path);
      },function(){settings.recent=(settings.recent||[]).filter(function(x){return x!==p});saveSettings();fail('Could not open '+baseName(p));dialog('File not found',480,'<p style="margin-top:0">The file could not be opened because it no longer exists:</p><p class="mono" style="word-break:break-all">'+escapeHtml(p)+'</p><p class="mute" style="font-size:12px">It has been removed from the recent files list.</p>',[{label:'Close',primary:true}])});
    });
  }
  function openProject(){
    return confirmDiscard().then(function(ok){
      if(!ok)return;
      return host.openProject().then(function(f){
        if(!f)return;var obj;
        try{obj=JSON.parse(f.text)}catch(e){fail('That file is not a Rigorous project');return}
        if(obj.format!=='rigorous-project'&&obj.format!=='pluginhost-project'){fail('That file is not a Rigorous project');return}
        return loadProject(obj,f.path);
      });
    });
  }

  // ---------- menus and toolbar ----------
  var MENUS=[
    {label:'File',items:[{t:'New project',k:'new',kbd:'Ctrl+N'},{t:'Open...',k:'open',kbd:'Ctrl+O'},{t:'Save',k:'save',kbd:'Ctrl+S'},{t:'Save as...',k:'saveas',kbd:'Ctrl+Shift+S'},{sep:1},{t:'Recent files',recent:1},{sep:1},{t:'Exit',k:'exit'}]},
    {label:'View',items:[{t:'Auto layout',k:'autolayout'},{t:'Zoom to fit',k:'zoomfit'},{sep:1},{t:'MIDI triggers...',k:'triggers'},{t:'Performance...',k:'perf'},{sep:1},{t:'Plugin tags...',k:'tags'},{t:'Preferences...',k:'prefs'}]},
    {label:'Engine',items:[{t:'Audio and MIDI settings...',k:'settings'},{t:'Scan for plugins...',k:'scan'},{sep:1},{t:'Close all plugin windows',k:'closeall'},{t:'Panic (all notes off)',k:'panic'}]},
    {label:'Help',items:[{t:'Documentation',k:'docs'},{t:'GitHub repository',k:'repo'},{sep:1},{t:'View engine log...',k:'log'},{sep:1},{t:'About Rigorous',k:'about'}]}];
  function runCmd(k){
    if(k==='new')newProject();else if(k==='open')openProject();else if(k==='save')doSave(false);else if(k==='saveas')doSave(true);
    else if(k==='exit')window.close();else if(k==='autolayout')autoLayout();else if(k==='zoomfit'){if(window.phFitAll)window.phFitAll()}
    else if(k==='triggers')openTrigList();else if(k==='perf')openPerf();else if(k==='tags')openTags();else if(k==='prefs')openPrefs();else if(k==='settings')openSettings();else if(k==='scan')openScan();else if(k==='closeall')closeAllGuis();
    else if(k==='panic'){api.call('engine.panic').then(function(){say('All notes off sent to every plugin')}).catch(function(e){fail(e.message)})}
    else if(k==='about')aboutDlg();else if(k==='log')openLog();else if(k==='docs')host.openExternal('docs');else if(k==='repo')host.openExternal('repo');
  }
  // ---------- engine log window ----------
  // Colours each line of the engine log: the time, [main] / [window] tags, errors, warnings, and and numbers and quoted text.
  function highlightLog(text){
    return text.split('\n').map(function(line){
      var at=(line.match(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} /)||[''])[0];line=line.slice(at.length);
      var h=escapeHtml(line),cls='';
      if(/crash|error|fail|exception|fatal|exited with code [1-9-]|signal/i.test(line))cls='lg-err';
      else if(/warn|skipp|timeout|timed out|not found|unavailable/i.test(line))cls='lg-warn';
      h=h.replace(/^\[(main|window)\]/,'<span class="lg-tag">[$1]</span>').replace(/(?<![&#\w.])(\d+(?:\.\d+)?)(?![\w;])/g,'<span class="lg-num">$1</span>').replace(/(&quot;[^&]*?&quot;)/g,'<span class="lg-str">$1</span>');
      return (at?'<span class="mute">'+at+'</span>':'')+(cls?'<span class="'+cls+'">'+h+'</span>':h);
    }).join('\n');
  }
  function openLog(){
    host.readLog().then(function(r){
      var note=r.error?'<p class="mute" style="font-size:12px">The log could not be read: '+escapeHtml(r.error)+'</p>':(r.truncated?'<p class="mute" style="font-size:12px">The log is long, so only the end of it is shown.</p>':'');
      var d=dialog('Engine log',860,'<p style="margin-top:0">This is the log since Rigorous was started. It is useful when reporting a problem.'+(+pref('logDays')?' Earlier logs, from the last '+(+pref('logDays')===1?'day':pref('logDays')+' days')+', are in the <b>logs</b> folder next to it.':'')+'</p>'+note+'<pre class="logview mono" tabindex="0">'+(r.text?highlightLog(r.text):'<span class="mute">(the log is empty)</span>')+'</pre><p class="mute mono" style="font-size:11.5px;word-break:break-all;margin-bottom:0">'+escapeHtml(r.path)+'</p>',[
        {label:'Show in folder',id:'show',action:function(dd,x){host.showLog()}},
        {label:'Copy',action:function(dd,x){try{navigator.clipboard.writeText(r.text);x.textContent='Copied'}catch(e){}}},
        {label:'Close',primary:true,action:function(dd){dd.close()}}]);
      var pre=d.body.querySelector('.logview');pre.scrollTop=pre.scrollHeight;
    });
  }
  // ---------- preferences ----------
  var PREFS=[
    {title:'Behaviour',items:[
      {k:'confirmDelete',label:'Confirm before deleting a plugin'},
      {k:'confirmExit',label:'Confirm on exit with unsaved changes'},
      {k:'reopenLast',label:'Reopen the last project on startup'},
      {k:'autosaveMin',label:'Autosave interval',note:'Saves a project that already has a file. Untitled projects are never autosaved.',opts:[[0,'Off'],[1,'1 minute'],[2,'2 minutes'],[5,'5 minutes'],[10,'10 minutes']]}]},
    {title:'Canvas',items:[
      {k:'snapGrid',label:'Snap plugins to a grid when moving them'},
      {k:'wireStyle',label:'Wire style',opts:[['curved','Curved'],['straight','Straight']]},
      {k:'chipsHover',label:'Show wire chips only on hover or selection'},
      {k:'defaultZoom',label:'Default zoom for a new project',opts:[[50,'50%'],[75,'75%'],[100,'100%'],[125,'125%'],[150,'150%']]}]},
    {title:'Plugins and windows',items:[
      {k:'centerGuis',label:'Open windows from an Open GUI trigger centred and full screen',note:'Plugin windows opened by a MIDI trigger appear centred on the monitor Rigorous is on, and full screen when the plugin lets its window be resized.'},
      {k:'rememberWinPos',label:'Remember plugin window positions'},
      {k:'tagFolder',label:'Folder for the plugin tag file',folder:true,note:'Your tags are saved here as plugin-tags.json. Pick a folder that is backed up or shared to keep them safe or to use them on another computer. The default is the folder Rigorous is in.'}]},
    {title:'MIDI and audio',items:[
      {k:'autoStartAudio',label:'Start audio when Rigorous starts'},
      {k:'autoReconnect',label:'Reconnect audio and MIDI devices automatically when they come back',note:'For a device that is unplugged, or drops out for a moment, while Rigorous is running.'}]},
    {title:'Appearance',items:[
      {k:'uiScale',label:'UI scale',opts:[[80,'80%'],[90,'90%'],[100,'100%'],[110,'110%'],[125,'125%'],[150,'150%']]},
      {k:'theme',label:'Theme',opts:themeOpts},
      {k:'themeFolder',label:'Custom themes folder',themes:true},
      {k:'colourBlind',label:'Colour-blind-friendly wire colours',note:'Orange and blue, with MIDI wires dashed.'},
      {k:'reduceMotion',label:'Reduce motion',note:'Rigorous also follows the system setting.'}]},
    {title:'Housekeeping',items:[
      {k:'rescanOnStart',label:'Rescan for plugins on startup'},
      {k:'recentCount',label:'Number of recent files kept',opts:[[2,'2'],[5,'5'],[10,'10'],[20,'20']]},
      {k:'logDays',label:'Keep old engine logs for',note:'The log of each run of Rigorous is kept this long, in the logs folder next to the engine log. Older ones are deleted when Rigorous starts.',opts:[[0,'Do not keep them'],[1,'1 day'],[3,'3 days'],[7,'7 days'],[14,'14 days'],[30,'30 days'],[90,'90 days'],[365,'1 year']]}]}];
  var prefTimer=0;
  // ---------- themes ----------
  // Dark and Light are in styles.css. A creative theme is a folder in themes/ (see App/electron/themes.js): its stylesheet is loaded on top
  // of the look it is based on, and data-skin is set. Only the theme in use is loaded. The separate windows follow (syncPop).
  // The user's own themes are in a folder they chose (settings.themeFolder). Their ids are "custom:" and the name of the theme's folder.
  var THEMES=[],MY={dir:'',themes:[],bad:[],why:'',writable:true},myVer=1;
  function themeList(){return THEMES.concat(MY.themes.map(function(x){return {id:'custom:'+x.folder,folder:x.folder,name:x.name,base:x.base}}))}
  function themeNow(){var t=pref('theme');return themeList().filter(function(x){return x.id===t})[0]}
  // the folder of the custom theme that is wanted but is not there, or ''
  function themeGone(){var t=String(pref('theme'));return t.indexOf('custom:')===0&&!themeNow()?t.slice(7):''}
  // Reads the folder again. o.check also finds out whether it can be written to, and o.create puts the help file in it.
  function loadMine(o){
    var dir=settings.themeFolder||'';
    return host.customThemes(dir,o).catch(function(e){return {dir:dir,themes:[],bad:[],why:String(e.message||e),writable:false}}).then(function(r){
      if(!o||!o.check)r.writable=MY.dir===r.dir?MY.writable:true;
      if((settings.themeFolder||'')===dir)MY=r;
      return r});
  }
  // Reads the folder again and puts the theme in use on again, so that an edit shows.
  function reloadMine(o){return loadMine(o).then(function(){myVer++;return applyTheme()}).then(themeRow)}
  function sayGone(){note('warn','Theme','"'+themeGone()+'" is not available, so Rigorous is using Dark. '+(!settings.themeFolder?'No folder for your themes is chosen.':MY.why||'It is not in the folder for your themes, or has a mistake in it.'),{key:'theme'})}
  // The folder may only have been away for a while (a drive that is unplugged or switched off).
  var mineBusy=false;
  window.addEventListener('focus',function(){
    if(!settings.themeFolder||!themeGone()||mineBusy)return;
    mineBusy=true;
    loadMine().then(function(){if(!themeNow())return;say('Theme changed to '+themeNow().name,{key:'theme'});return applyTheme()}).then(function(){mineBusy=false;themeRow()});
  });
  function themeHref(){var l=document.getElementById('themecss');return l?l.href:''}
  // Swaps the theme's stylesheet in a document ('' for none), then calls done(whether it loaded). The old one stays until the new one is there.
  function setThemeCss(doc,href,done){
    function drop(){var o=doc.getElementById('themecss');if(o)o.remove()}
    doc.themeWant=href;
    if(!href){drop();return done(true)}
    var l=doc.createElement('link');l.rel='stylesheet';
    l.onload=l.onerror=function(e){
      if(doc.themeWant!==href){l.remove();return}  // another theme was chosen in the meantime
      if(e.type==='error'){l.remove();return done(false)}
      drop();l.id='themecss';done(true)};
    l.href=href;doc.head.appendChild(l);
  }
  // Resolves once the theme shows.
  function applyTheme(){
    var r=document.documentElement,t=pref('theme'),skin=themeNow();
    if(t==='system')t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';
    else if(t!=='light')t='dark';
    function show(s){
      r.dataset.theme=s?s.base:t;if(s)r.dataset.skin=s.id;else delete r.dataset.skin;
      popSet.forEach(syncPop);
      // the next start uses this colour for the window until the page has drawn
      var c=(getComputedStyle(document.body).backgroundColor.match(/^rgb\((\d+), (\d+), (\d+)\)$/)||[]).slice(1).map(function(n){return (+n+256).toString(16).slice(1)}).join('');
      if(c&&'#'+c!==settings.windowBg){settings.windowBg='#'+c;saveSettings()}
    }
    return new Promise(function(res){
      var href=!skin?'':skin.folder?new URL('rigorous-theme://custom/'+myVer+'/'+encodeURIComponent(skin.folder)+'/theme.css').href:new URL('themes/'+skin.id+'/theme.css',document.baseURI).href;
      if(document.themeWant===href&&themeHref()===href){show(skin);return res()}
      setThemeCss(document,href,function(ok){
        if(!ok){setThemeCss(document,'',function(){});note('warn','Theme','"'+skin.name+'" could not be loaded, so Rigorous is using Dark.'+(skin.folder?' A theme can only use files in its own folder.':''))}
        show(ok?skin:null);res()});
    });
  }
  function setTheme(t){settings.theme=t;saveSettings();['pf_theme','ab_theme'].forEach(function(id){var s=$(id);if(s)s.value=t});themeRow();return applyTheme()}
  // Ctrl+Alt+D goes back to Dark, whatever a theme has done to the window. With Shift too, for Linux desktops that use Ctrl+Alt+D themselves.
  // (AltGr+D types a letter on some keyboards, and also counts as Ctrl+Alt.)
  function themeEscape(e){
    if(!e.ctrlKey||!e.altKey||e.code!=='KeyD'||e.getModifierState('AltGraph')||!document.documentElement.dataset.skin)return;
    e.preventDefault();e.stopPropagation();setTheme('dark');say('Theme changed to Dark');
  }
  window.addEventListener('keydown',themeEscape,true);
  // The choices in a list, as HTML. One with a list of its own, ['Title',[...]], is a group.
  function optsHtml(opts,now){
    return opts.map(function(o){
      if(Array.isArray(o[1]))return '<optgroup label="'+escapeHtml(o[0])+'">'+optsHtml(o[1],now)+'</optgroup>';
      return '<option value="'+escapeHtml(String(o[0]))+'"'+(String(now)===String(o[0])?' selected':'')+'>'+escapeHtml(o[1])+'</option>'}).join('');
  }
  // The creative themes are hidden until settings.themesUnlocked (see aboutDlg). One that is in use anyway, set by hand in settings.json, is always listed.
  function themeOpts(){
    function pair(x){return [x.id,x.name]}
    var l=[['dark','Dark'],['light','Light'],['system','Follow the system']],now=themeNow(),gone=themeGone(),mine=themeList().filter(function(x){return x.folder}).map(pair);
    if(gone)mine.push(['custom:'+gone,gone+' (not available)']);
    if(!settings.themesUnlocked)return l.concat(now?[pair(now)]:[]);
    l.push(['Hidden themes',THEMES.map(pair)]);
    if(mine.length)l.push(['Custom themes',mine]);
    return l;
  }
  // The Theme list and the custom themes folder in Preferences, if that is open. said: what to say under the folder.
  function themeRow(said){
    ['pf_theme','ab_theme'].forEach(function(id){var s=$(id);if(s&&s.options.length)s.innerHTML=optsHtml(themeOpts(),pref('theme'))});
    if(!$('ctDir'))return;
    var on=!!settings.themeFolder,now=themeNow();
    $('ctDir').value=$('ctDir').title=settings.themeFolder||'';
    $('ctStop').hidden=$('ctActs').hidden=!on;
    $('ctCopy').disabled=!on||!now||!!MY.why||!MY.writable;
    var w=!on?[]:MY.why?[MY.why]:(MY.writable?[]:['Rigorous cannot save files in this folder, so a theme cannot be copied to it.']).concat(MY.bad.slice(0,3).map(function(b){return '"'+b.folder+'" is left out: '+b.why+(/[.!?]$/.test(b.why)?'':'.')}),MY.bad.length>3?['Left out as well: '+(MY.bad.length-3)+' more.']:[]);
    $('ctWarn').innerHTML=w.map(escapeHtml).join('<br>');$('ctWarn').hidden=!w.length;
    $('ctNote').textContent=typeof said==='string'?said:!on?'Make your own themes, or add ones other people made. The built-in themes are kept inside Rigorous and are never changed.':
      now?'To make a theme, copy the one in use here and edit its files. Press Reload to see a change.':'To make a theme, pick a hidden or custom one in the Theme list, then copy it here.';
  }
  function found(){var n=MY.themes.length;return MY.why?'':'Found '+n+' theme'+(n===1?'':'s')+'.'}
  function setThemeFolder(f){
    settings.themeFolder=f;
    return loadMine({check:true,create:true}).then(function(r){
      myVer++;
      if(themeGone())settings.theme='dark';
      saveSettings();
      return applyTheme().then(function(){themeRow((r.helped?'Rigorous put "How to make a theme.txt" in this folder. ':'')+found())})});
  }
  function themeButtons(){
    function act(id,f){$(id).addEventListener('click',function(){var b=$(id);b.disabled=true;f().catch(function(e){themeRow('That did not work: '+String(e.message||e).replace(/^Error invoking remote method '[^']*': (Error: )?/,''))}).then(function(){b.disabled=false;if(id==='ctCopy')themeRow($('ctNote')&&$('ctNote').textContent)})})}
    act('ctPick',function(){return host.pickFolder().then(function(f){if(f)return setThemeFolder(f)})});
    act('ctStop',function(){
      if(String(pref('theme')).indexOf('custom:')===0)settings.theme='dark';
      delete settings.themeFolder;saveSettings();
      return loadMine().then(applyTheme).then(function(){themeRow('The folder and its themes were left as they are.')})});
    act('ctCopy',function(){return host.copyTheme(pref('theme')).then(function(r){
      return loadMine({check:true}).then(function(){return setTheme('custom:'+r.folder)}).then(function(){themeRow('"'+r.name+'" is now in this folder and in use. Edit its files, then press Reload.')})})});
    act('ctLoad',function(){return reloadMine({check:true}).then(function(){if(themeGone())sayGone();themeRow(found())})});
    act('ctHelp',function(){return host.themeHelp().then(function(t){dialog('How to make a theme',680,'<pre class="logview mono" tabindex="0">'+escapeHtml(t)+'</pre>',[{label:'Close',primary:true}])})});
    themeRow();
    if(settings.themeFolder)loadMine({check:true}).then(function(){if(themeNow())applyTheme();themeRow()});
  }
  function applyVisual(){
    var r=document.documentElement,shown=applyTheme();
    r.dataset.cb=pref('colourBlind')?'on':'off';r.dataset.motion=pref('reduceMotion')?'reduce':'';
    if(host.setScale)host.setScale(pref('uiScale')/100);
    stage.classList.toggle('chipsh',!!pref('chipsHover'));
    clearInterval(prefTimer);prefTimer=0;
    if(pref('autosaveMin')>0)prefTimer=setInterval(function(){if(project.dirty&&project.path&&!project.loading)doSave(false).then(function(ok){if(ok)say('Autosaved '+baseName(project.path),{key:'autosave'})}).catch(function(){})},pref('autosaveMin')*60000);
    updateTitle();
    return shown;
  }
  function openPrefs(){
    var h='<div class="prefs">'+PREFS.map(function(g){return '<h3>'+g.title+'</h3>'+g.items.map(function(p){
      var note=p.note?'<div class="mute">'+escapeHtml(p.note)+'</div>':'';
      if(p.folder)return '<div class="pref tagdir"><label for="pf_'+p.k+'">'+escapeHtml(p.label)+'</label><div class="dirrow"><input type="text" id="pf_'+p.k+'" readonly><button class="btn" id="tdPick">Choose...</button><button class="btn" id="tdDef">Use default</button></div><div class="status-warn" id="tdWarn" hidden></div>'+note+'</div>';
      if(p.themes)return !settings.themesUnlocked?'':'<div class="pref tagdir"><label for="ctDir">'+p.label+'</label><div class="dirrow"><input type="text" id="ctDir" readonly placeholder="No folder chosen"><button class="btn" id="ctPick">Choose...</button><button class="btn" id="ctStop" hidden>Stop using</button></div>'+
        '<div class="dirrow" id="ctActs" hidden><button class="btn" id="ctCopy">Copy this theme here</button><button class="btn" id="ctLoad">Reload</button><button class="btn" id="ctHelp">How to make a theme</button></div><div class="status-warn" id="ctWarn" hidden></div><div class="mute" id="ctNote" aria-live="polite"></div></div>';
      if(p.opts)return '<div class="pref sel"><label for="pf_'+p.k+'">'+escapeHtml(p.label)+'</label><select id="pf_'+p.k+'" data-pk="'+p.k+'">'+optsHtml(typeof p.opts==='function'?p.opts():p.opts,pref(p.k))+'</select>'+note+'</div>';
      return '<div class="pref"><label><input type="checkbox" data-pk="'+p.k+'"'+(pref(p.k)?' checked':'')+'> '+escapeHtml(p.label)+'</label>'+note+'</div>'}).join('')}).join('')+'</div>';
    var d=dialog('Preferences',620,h,[{label:'Reset all preferences',id:'reset',action:function(dd){
      Object.keys(PREF_DEF).forEach(function(k){delete settings[k]});delete settings.themeFolder;MY={dir:'',themes:[],bad:[],why:'',writable:true};saveSettings();applyVisual();sendOptions();ensureIo();drawWires();dd.close();
      (settings.tagFolder?setTagFolder(''):Promise.resolve()).then(function(){openPrefs();say('Preferences reset to their defaults')})}},{label:'Close',primary:true}]);
    d.foot.firstChild.style.marginRight='auto';
    function folderRow(){
      $('pf_tagFolder').value=$('pf_tagFolder').title=tagFile.dir;$('tdDef').disabled=tagFile.isDefault;
      var w=tagFile.why||(tagFile.fallback?'Files cannot be saved in the folder Rigorous is in, so your tags are kept in its data folder.':'');
      $('tdWarn').textContent=w;$('tdWarn').hidden=!w;
    }
    function toFolder(f){setTagFolder(f).then(function(){if($('pf_tagFolder'))folderRow()})}
    folderRow();
    $('tdPick').addEventListener('click',function(){host.pickFolder().then(function(f){if(f)toFolder(f)})});
    $('tdDef').addEventListener('click',function(){toFolder('')});
    function changed(i){
      var k=i.dataset.pk,v=i.type==='checkbox'?i.checked:(typeof PREF_DEF[k]==='number'?+i.value:i.value);
      settings[k]=v;saveSettings();applyVisual();
      if(k==='wireStyle')drawWires();
      else if(k==='theme')themeRow();
      else if(k==='autoReconnect')sendOptions();
      else if(k==='recentCount'&&(settings.recent||[]).length>v){settings.recent=settings.recent.slice(0,v);saveSettings()}
    }
    d.body.querySelectorAll('[data-pk]').forEach(function(i){i.addEventListener('change',function(){changed(i)})});
    if($('ctDir'))themeButtons();
  }
  function aboutDlg(){
    host.version().then(function(v){dialog('About Rigorous',520,'<div style="display:flex;align-items:center;gap:14px;margin-bottom:10px"><button id="abLogo" aria-label="Rigorous logo"><svg width="56" height="56" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#181b21" stroke="#2b303a"/><path d="M12 18C34 18 30 46 52 46" fill="none" stroke="#f0a73a" stroke-width="4" stroke-linecap="round"/><path d="M12 46C34 46 30 18 52 18" fill="none" stroke="#43c6ac" stroke-width="4" stroke-linecap="round"/><g fill="#101216" stroke-width="3"><circle cx="12" cy="18" r="4.5" stroke="#f0a73a"/><circle cx="52" cy="46" r="4.5" stroke="#f0a73a"/><circle cx="12" cy="46" r="4.5" stroke="#43c6ac"/><circle cx="52" cy="18" r="4.5" stroke="#43c6ac"/></g></svg></button><div style="position:relative;flex:1"><h2 style="margin:0">Rigorous '+escapeHtml(v)+'</h2><div class="mute" id="abSay" role="status"></div></div></div><div class="prefs" id="abPick" hidden><div class="pref sel"><label for="ab_theme">Theme</label><select id="ab_theme"></select></div></div><p>A plugin canvas for VST3, CLAP and (on Linux) LV2 plugins. Wire audio and MIDI between plugins and your audio interface, trigger things from MIDI controllers, and save the whole setup as a file.</p><p style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="abDocs">Documentation</button><button class="btn" id="abRepo">GitHub repository</button></p><p class="mute" style="font-size:12px">Free software under the GNU GPL v3 or later. Uses the Steinberg VST3 SDK (MIT), the CLAP headers (MIT), the LV2 libraries (ISC), RtAudio and RtMidi (MIT-style), nlohmann/json (MIT) and Electron (MIT). VST is a trademark of Steinberg Media Technologies GmbH. CLAP is a trademark of u-he and Bitwig. Written with the help of Claude Code.</p>',[{label:'Close',primary:true}]);
      // five clicks on the logo unlock the creative themes
      var n=0;
      $('abLogo').addEventListener('click',function(){
        if(++n>5)return;
        $('abLogo').firstChild.style.transform='rotate('+n*72+'deg) scale('+(n<5?1+n*.04:1)+')';
        $('abSay').textContent=['Hm?','Something moved.','The wires are humming.','One more...','Hidden themes unlocked. They are in View > Preferences too.'][n-1];
        if(n<5)return;
        settings.themesUnlocked=true;saveSettings();
        $('ab_theme').innerHTML=optsHtml(themeOpts(),pref('theme'));$('abPick').hidden=false;
      });
      $('ab_theme').addEventListener('change',function(){setTheme(this.value)});
    });
  }
  (function(){
    var bar=$('menubar'),open=null,api2=[];
    function go(i){i=(i+MENUS.length)%MENUS.length;api2[i].show()}
    MENUS.forEach(function(m,mi){
      var w=document.createElement('span');w.className='mwrap';
      w.innerHTML='<span class="mtop" role="menuitem" tabindex="0" aria-haspopup="true" aria-expanded="false"></span><div class="menu dd" role="menu" hidden></div>';
      var top=w.querySelector('.mtop'),dd=w.querySelector('.dd');top.textContent=m.label.slice(1);var u=document.createElement('u');u.className='mn';u.textContent=m.label[0];top.insertBefore(u,top.firstChild);top.title='Alt+'+m.label[0];
      function step(d,dir){var n=dir>0?d.nextElementSibling:d.previousElementSibling;while(n&&n.getAttribute('role')!=='menuitem')n=dir>0?n.nextElementSibling:n.previousElementSibling;return n}
      function fill(){dd.innerHTML='';var subEl=null,subTimer=0;
        function hideSub(){clearTimeout(subTimer);if(subEl)subEl.hidden=true}
        m.items.forEach(function(it){
          var d=document.createElement('div');
          if(it.sep){d.className='sep';d.setAttribute('role','separator');dd.appendChild(d);return}
          d.setAttribute('role','menuitem');d.tabIndex=0;d.innerHTML='<span></span><span class="kbd"></span>';d.firstChild.textContent=it.t;d.lastChild.textContent=it.kbd||'';
          if(it.recent){
            // a fly-out: the last projects that were opened
            d.lastChild.textContent='\u25B8';d.setAttribute('aria-haspopup','true');
            subEl=document.createElement('div');subEl.className='menu sub';subEl.setAttribute('role','menu');subEl.hidden=true;
            subEl.style.cssText='position:absolute;left:100%;margin-left:2px;z-index:41;width:280px';
            var rs=settings.recent||[];
            if(!rs.length){var none=document.createElement('div');none.textContent='(none yet)';none.style.opacity='.5';subEl.appendChild(none)}
            rs.forEach(function(p){
              var r=document.createElement('div');r.setAttribute('role','menuitem');r.tabIndex=0;r.title=p;r.textContent=baseName(p);
              r.addEventListener('click',function(){close();openRecent(p)});
              r.addEventListener('keydown',function(e){
                if(e.key==='Enter'||e.key===' '){e.preventDefault();close();openRecent(p)}
                else if(e.key==='Escape'||e.key==='ArrowLeft'){e.preventDefault();e.stopPropagation();hideSub();d.focus()}
                else if(e.key==='ArrowDown'){e.preventDefault();var n=r.nextElementSibling;if(n)n.focus()}
                else if(e.key==='ArrowUp'){e.preventDefault();var q=r.previousElementSibling;if(q)q.focus()}
              });
              subEl.appendChild(r);
            });
            var sub=subEl;
            var showSub=function(focus){clearTimeout(subTimer);sub.style.top=(d.offsetTop-4)+'px';sub.hidden=false;if(focus){var f=sub.querySelector('[role=menuitem]');if(f)f.focus()}};
            var later=function(){clearTimeout(subTimer);subTimer=setTimeout(function(){sub.hidden=true},250)};
            d.addEventListener('mouseenter',function(){showSub(false)});d.addEventListener('mouseleave',later);
            sub.addEventListener('mouseenter',function(){clearTimeout(subTimer)});sub.addEventListener('mouseleave',later);
            d.addEventListener('click',function(){showSub(false)});
            d.addEventListener('keydown',function(e){
              if(e.key==='Enter'||e.key===' '||e.key==='ArrowRight'){e.preventDefault();showSub(true)}
              else if(e.key==='Escape'){close();top.focus()}
              else if(e.key==='ArrowDown'){e.preventDefault();var n=step(d,1);if(n)n.focus()}
              else if(e.key==='ArrowUp'){e.preventDefault();var p=step(d,-1);if(p)p.focus()}
            });
            dd.appendChild(d);dd.appendChild(sub);return;
          }
          d.addEventListener('mouseenter',hideSub);d.addEventListener('focus',hideSub);
          d.addEventListener('click',function(){close();runCmd(it.k)});
          d.addEventListener('keydown',function(e){
            if(e.key==='Enter'||e.key===' '){e.preventDefault();close();runCmd(it.k)}
            else if(e.key==='Escape'){close();top.focus()}
            else if(e.key==='ArrowRight'){e.preventDefault();go(mi+1)}
            else if(e.key==='ArrowLeft'){e.preventDefault();go(mi-1)}
            else if(e.key==='ArrowDown'){e.preventDefault();var n=step(d,1);if(n)n.focus()}
            else if(e.key==='ArrowUp'){e.preventDefault();var p=step(d,-1);if(p)p.focus()}
          });
          dd.appendChild(d);
        });
      }
      fill();
      function show(){close();fill();dd.hidden=false;top.setAttribute('aria-expanded','true');open={dd:dd,top:top};var f=dd.querySelector('[role=menuitem]');if(f)f.focus()}
      top.addEventListener('click',function(e){e.stopPropagation();if(open&&open.dd===dd)close();else show()});
      top.addEventListener('mouseenter',function(){if(open&&open.dd!==dd)show()});
      top.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '||e.key==='ArrowDown'){e.preventDefault();show()}else if(e.key==='ArrowRight'){e.preventDefault();go(mi+1)}else if(e.key==='ArrowLeft'){e.preventDefault();go(mi-1)}});
      api2[mi]={show:function(){show();},top:top};
      bar.appendChild(w);
    });
    bar.appendChild($('tbPanic'));  // after the menus, so Tab reaches it last
    function close(){if(open){open.dd.hidden=true;open.top.setAttribute('aria-expanded','false');open=null}}
    // Alt+letter, as in a Windows app: a menu (the underlined letter shows while Alt is held), the plugin search box (S), the Panic button (P, selected, not pressed)
    var ALT={KeyF:0,KeyV:1,KeyE:2,KeyH:3};
    document.addEventListener('keydown',function(e){
      if(e.key==='Alt'){document.body.classList.add('alt');return}
      if(!e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
      if(e.code in ALT){e.preventDefault();api2[ALT[e.code]].show();return}
      if(e.code==='KeyS'){e.preventDefault();close();var q=$('q');q.focus();q.select();return}
      if(e.code==='KeyP'){e.preventDefault();close();$('tbPanic').focus()}
    });
    document.addEventListener('keyup',function(e){if(e.key==='Alt')document.body.classList.remove('alt')});
    window.addEventListener('blur',function(){document.body.classList.remove('alt')});
    document.addEventListener('click',function(e){if(open&&!e.target.closest('.mwrap'))close()});
    document.addEventListener('keydown',function(e){if(e.key==='Escape'&&open)close()});
  })();
  $('tbOpen').addEventListener('click',openProject);
  $('tbSave').addEventListener('click',function(){doSave(false)});
  $('tbPanic').addEventListener('click',function(){runCmd('panic')});
  document.addEventListener('keydown',function(e){
    if(!(e.ctrlKey||e.metaKey))return;
    var k=e.key.toLowerCase();
    if(k==='s'){e.preventDefault();doSave(e.shiftKey)}else if(k==='o'){e.preventDefault();openProject()}else if(k==='n'){e.preventDefault();newProject()}
  });
  host.onMenu(function(name,p){if(name==='save-and-quit')doSave(false).then(function(ok){if(ok)host.quit()});else if(name==='open-file'&&p)openRecent(p)});
  // ---------- crash recovery ----------
  // A plugin that crashes takes the engine process down with it. The app (App/electron/main.js) notices, learns from the engine which
  // plugin it was running, and starts a new engine. The page then rebuilds the project in the new engine, with the guilty plugin left
  // out as a placeholder that keeps its wires and settings. Plugin settings come from a snapshot taken in the background, so changes
  // made inside a plugin window since the last snapshot (about 30 seconds) are lost.
  var snapSeq=-1,snap=null,recovering=false,quarantine={};  // quarantine: plugin files that crashed while loading (this session)
  function takeSnapshot(){
    if(project.loading||recovering||editSeq===snapSeq||!nodes.some(function(n){return !n.io&&!n.missing}))return;
    var seq=editSeq;
    serialize().then(function(o){snap=o;snapSeq=seq;host.writeRecovery(JSON.stringify(o))}).catch(function(){});
  }
  setInterval(takeSnapshot,30000);
  function crashDialog(title,html){return dialog(title,460,html,[{label:'OK',primary:true,action:function(dd){dd.close()}}])}
  // the state each plugin had at the last snapshot, for any plugin that could not be asked just now
  function mergeStates(o){
    if(!snap)return o;
    var old={};(snap.nodes||[]).forEach(function(n){if(n.state)old[n.id]=n.state});
    (o.nodes||[]).forEach(function(n){if(n.kind==='plugin'&&!n.state&&old[n.id])n.state=old[n.id]});
    return o;
  }
  var restartCbs=[];
  function onceRestarted(fn){restartCbs.push(fn)}
  // audio and MIDI settings for a fresh engine
  function reinitEngine(wasRunning){
    var cfg=settings.audio||{sampleRate:48000,bufferSize:512,useInput:true};
    var p=(wasRunning||pref('autoStartAudio'))?api.call('audio.start',cfg).then(function(st){audioState=st;updateAudioPill()}).catch(function(e){fail('Audio could not restart: '+e.message)}):Promise.resolve();
    sendOptions();
    return p.then(function(){return api.call('midi.inputs').then(function(a){AVAIL_IN=a.map(function(x){return x.name});return setMidi(ENAB_IN)})})
      .then(function(){return api.call('midi.outputs').then(function(a){AVAIL_OUT=a.map(function(x){return x.name});return setMidiOut(ENAB_OUT)})})
      .then(function(){return api.call('transport.tempo',{bpm:T.bpm}).catch(function(){})})
      .then(function(){lastGraph='';ensureIo();drawWires();pushBindings()});
  }
  function onEngineExit(p){
    var wasRunning=!!audioState.running,crash=p&&p.crash;
    audioState={running:false,inputs:0,outputs:0};updateAudioPill();
    var culprit=crash&&crash.node!=null?nodes.filter(function(n){return n.eid===crash.node&&!n.io})[0]:null;
    if(crash&&crash.where==='load'&&crash.path)quarantine[crash.path]=1;
    if(!p||!p.restarting){
      busy(false);project.loading=false;recovering=false;
      crashDialog('The audio engine keeps stopping','<p style="margin:0">The audio engine has stopped several times in a minute, so Rigorous has stopped restarting it. Save your work if you can, then restart Rigorous. Your project was backed up automatically, and Rigorous offers to recover it when it starts again.</p><p class="mute" style="font-size:12px">Details: Help &gt; View engine log</p>');
      fail('The audio engine keeps stopping: restart Rigorous');return;
    }
    var who=culprit?'"'+dispName(culprit)+'"':(crash&&crash.where==='load'?'a plugin that was loading':'a plugin');
    note('warn','Engine stopped','The audio engine stopped (it was running '+who+'). Restarting...');
    if(project.loading){
      // a project is being opened: the plugin that was loading becomes a placeholder (its call failed) and the rest carry on in the new engine
      onceRestarted(function(){return reinitEngine(wasRunning).then(function(){
        if(crash&&crash.path)crashDialog('A plugin crashed while loading','<p style="margin:0"><b>'+escapeHtml(crash.path.split(/[\/]/).pop())+'</b> crashed the audio engine while it was loading. Rigorous restarted the engine and left that plugin out (it stays on the canvas as an unavailable plugin, with its wires and settings).</p><p class="mute" style="font-size:12px;margin-bottom:0">Details: Help &gt; View engine log</p>');
      })});return;
    }
    if(recovering)return;
    recovering=true;busy(true,'The audio engine stopped. Restoring your project...');
    var path=project.path;
    var built=serialize();   // the engine is gone, so plugin states come back empty and are filled in from the snapshot
    onceRestarted(function(){
      return built.then(function(o){
        o=mergeStates(o);
        if(culprit)(o.nodes||[]).forEach(function(n){if(n.id===culprit.id)n.crashed=true});
        return reinitEngine(wasRunning).then(function(){return loadProject(o,path)});
      }).then(function(){
        recovering=false;busy(false);
        setTimeout(function(){project.dirty=true;updateTitle();editSeq++},500);
        var msg=culprit?'<p style="margin:0"><b>'+escapeHtml(dispName(culprit))+'</b> crashed the audio engine. Rigorous restarted the engine and restored your project, with that plugin switched off (it is still on the canvas with its wires, shown as unavailable).</p>':'<p style="margin:0">A plugin crashed the audio engine, and Rigorous could not tell which one. It restarted the engine and restored your project.</p>';
        crashDialog('A plugin crashed',msg+'<p class="mute" style="font-size:12px;margin-bottom:0">Changes made inside plugin windows in the last half minute may be lost. Save the project to keep the recovered version. Details: Help &gt; View engine log</p>');
        note(culprit?'warn':'good',culprit?'Plugin crashed':'Restored',culprit?dispName(culprit)+' crashed and was switched off; the project was restored':'The project was restored after the audio engine stopped');
      }).catch(function(e){recovering=false;busy(false);fail('Could not restore the project: '+e.message)});
    });
  }
  api.on(function(name,p){
    if(name==='engine.exit')onEngineExit(p);
    else if(name==='engine.restarted'){var cbs=restartCbs;restartCbs=[];cbs.reduce(function(pr,f){return pr.then(f)},Promise.resolve()).catch(function(e){fail('Could not set up the new audio engine: '+e.message)})}
  });

  // Offers the project kept by the crash-recovery snapshot, when the last run of Rigorous did not end normally. Resolves true if it asked.
  function recoveryOffer(){
    return host.readRecovery().then(function(t){
      if(!t)return false;
      var o;try{o=JSON.parse(t)}catch(e){host.clearRecovery();return false}
      if(!(o.nodes||[]).some(function(n){return n.kind==='plugin'})){host.clearRecovery();return false}
      dialog('Recover your project?',460,'<p style="margin:0">Rigorous did not close properly last time. It kept a copy of the project that was open. Recover it? The recovered project opens as a new, unsaved project.</p>',[
        {label:'Discard it',action:function(dd){host.clearRecovery();dd.close()}},
        {label:'Recover',primary:true,action:function(dd){dd.close();host.clearRecovery();loadProject(o,null).then(function(){setTimeout(function(){project.dirty=true;updateTitle()},500)})}}]);
      return true;
    }).catch(function(){return false});
  }
  // ---------- start up ----------
  function boot(){
    say('Starting the audio engine...');
    // the look first: the window stays hidden until it is right
    Promise.all([host.getSettings(),host.listThemes()]).then(function(a){
      settings=a[0]||{};THEMES=a[1];
      // only a custom theme in use is worth waiting for
      var mine=settings.themeFolder?loadMine().then(function(){if(themeGone())sayGone()}):Promise.resolve(themeGone()&&sayGone());
      return String(pref('theme')).indexOf('custom:')===0?mine.then(applyVisual):applyVisual();
    }).then(function(){host.themed();return api.ready()}).then(function(){
      sendOptions();ptab=GROUPERS[settings.pluginTab]?settings.pluginTab:'tag';favOnly=!!settings.favOnly;syncPane();loadTagFile();
      return api.call('engine.info').then(function(i){engineInfo=i;var lc=$('chipLv2');if(lc&&i.lv2)lc.hidden=false}).then(function(){return api.call('scan.list')});
    }).then(function(d){
      setScanData(d);
      return api.call('audio.devices').then(function(a){audioDevs=a});  // before audio starts: see refreshDevices
    }).then(function(){
      var cfg=settings.audio||{sampleRate:48000,bufferSize:512,useInput:true};
      if(!pref('autoStartAudio')){updateAudioPill();return}
      return api.call('audio.start',cfg).then(function(st){audioState=st;updateAudioPill();if(cfg.device&&st.device)cfg.device=st.device;settings.audio=cfg}).catch(function(e){fail('Audio could not start: '+e.message);openSettings()});
    }).then(function(){
      return api.call('midi.inputs').then(function(avail){
        AVAIL_IN=avail.map(function(a){return a.name});
        var o={midiInputs:settings.midiInputs||[]};
        return resolveDevNames(o).then(function(){settings.midiInputs=o.midiInputs;return setMidi(settings.midiInputs)});
      });
    }).then(function(){
      return api.call('midi.outputs').then(function(avail){
        AVAIL_OUT=avail.map(function(a){return a.name});
        var o={midiOutputs:settings.midiOutputs||[]};
        return resolveDevNames(o).then(function(){settings.midiOutputs=o.midiOutputs;return setMidiOut(settings.midiOutputs)});
      });
    }).then(function(){
      ensureIo();project.dirty=false;updateTitle();inspect();drawWires();setTimeout(function(){project.dirty=false;updateTitle()},300);
      zoom=pref('defaultZoom')/100;if(window.phFit)window.phFit();
      var last=(settings.recent||[])[0];
      return (host.initialFile?host.initialFile():Promise.resolve(null)).then(function(init){
      if(init){last=init;return host.openProjectPath(init).then(function(f){var o=JSON.parse(f.text);if(o.format==='rigorous-project'||o.format==='pluginhost-project')return loadProject(o,f.path)}).catch(function(){fail('Could not open '+baseName(init))})}
      // a copy of the last project is kept while Rigorous runs and removed when it closes normally: if it is still there, the last run ended badly
      recoveryOffer().then(function(offered){
        if(!offered&&pref('reopenLast')&&last)host.openProjectPath(last).then(function(f){var o=JSON.parse(f.text);if(o.format==='rigorous-project'||o.format==='pluginhost-project')return loadProject(o,f.path)}).catch(function(){fail('Could not reopen '+baseName(last))});
      });
      if(!scanData.plugins.length&&!settings.scanned){openScan();startScan(false)}
      // saved by a version that did not read categories: the tags need them (this happens once after updating)
      else if(scanData.plugins.some(function(p){return !p.cats}))startScan(false,'Checking your plugins once, to tag them');
      else if(pref('rescanOnStart'))startScan(false);
      else say('Ready. '+scanData.plugins.length+' plugins known.'+(engineInfo.pluginWindows?'':' Plugin windows are not available on this system yet: use the parameter list in the side panel.'));
      });
    }).catch(function(e){fail('Start-up problem: '+e.message)});
  }
  window.__rigorous={setTheme:setTheme,setThemeFolder:setThemeFolder,say:say,note:note,msgOver:msgOver,openTags:function(){openTags()},openPrefs:function(){openPrefs()},setTagFolder:setTagFolder,openPerf:function(){openPerf()},dispatch:dispatchMidi,serialize:serialize,loadProject:loadProject,monitors:function(){return mons},nodes:function(){return nodes},counts:function(){return {nodes:nodes.length,conns:conns.length,missing:nodes.filter(function(n){return n.missing}).length}}};
  boot();
  // ---------- auto layout ----------
  function estH(n){return 34+Math.max(n.ins.length,n.outs.length)*28+(n.f?30:6)}
  function segX(a,b,c,d){function o(p,q,r){return (q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0])}var d1=o(a,b,c),d2=o(a,b,d),d3=o(c,d,a),d4=o(c,d,b);return d1*d2<0&&d3*d4<0}
  function crossCount(pos,edges){var k=0;for(var i=0;i<edges.length;i++)for(var j=i+1;j<edges.length;j++){var e=edges[i],f=edges[j];if(e[0]===f[0]||e[0]===f[1]||e[1]===f[0]||e[1]===f[1])continue;if(segX(pos[e[0]],pos[e[1]],pos[f[0]],pos[f[1]]))k++}return k}
  function autoLayout(){
    var sz={},ids=nodes.map(function(n){return n.id});
    nodes.forEach(function(n){var e=els[n.id];sz[n.id]={w:(e&&e.offsetWidth)||168,h:(e&&e.offsetHeight)||estH(n)}});
    var edges=[],seen={};conns.forEach(function(c){var k=c.a+'>'+c.b;if(c.a!==c.b&&!seen[k]){seen[k]=1;edges.push([c.a,c.b])}});
    function centres(){var pos={};nodes.forEach(function(n){pos[n.id]=[n.x+sz[n.id].w/2,n.y+sz[n.id].h/2]});return pos}
    var before=crossCount(centres(),edges);
    // 1. layers: longest path from the sources; output devices go last
    var preds={},succs={};ids.forEach(function(i){preds[i]=[];succs[i]=[]});
    edges.forEach(function(e){succs[e[0]].push(e[1]);preds[e[1]].push(e[0])});
    // input devices are always the first column, output devices (wired or not, enabled or not) the last, plugins the columns between
    var isIn={},isOut={};nodes.forEach(function(n){if(n.io){if(n.id==='ain'||n.id.indexOf('midi:')===0)isIn[n.id]=1;else isOut[n.id]=1}});
    var layer={};function LY(i,st){if(layer[i]!==undefined)return layer[i];if(isIn[i])return layer[i]=0;if(st[i])return 1;st[i]=1;var v=1;preds[i].forEach(function(p){if(!isIn[p])v=Math.max(v,LY(p,st)+1)});st[i]=0;layer[i]=v;return v}
    ids.forEach(function(i){if(!isOut[i])LY(i,{})});
    var maxL=0;ids.forEach(function(i){if(!isOut[i])maxL=Math.max(maxL,layer[i])});
    maxL++;ids.forEach(function(i){if(isOut[i])layer[i]=maxL});
    // 2. dummy vertices for wires that skip layers, so each gets a lane of its own
    var V={},layers=[];for(var l=0;l<=maxL;l++)layers.push([]);
    nodes.forEach(function(n){V[n.id]={id:n.id,dummy:false,up:[],down:[],h:sz[n.id].h,w:sz[n.id].w,key:n.y+sz[n.id].h/2};layers[layer[n.id]].push(n.id)});
    var dn=0;
    edges.forEach(function(e){var a=e[0],b=e[1],la=layer[a],lb=layer[b];if(lb<=la)return;var prev=a;
      for(var l=la+1;l<lb;l++){var id='~'+(dn++);V[id]={id:id,dummy:true,up:[],down:[],h:0,w:0,key:V[a].key+(V[b].key-V[a].key)*(l-la)/(lb-la)};layers[l].push(id);V[prev].down.push(id);V[id].up.push(prev);prev=id}
      V[prev].down.push(b);V[b].up.push(prev)});
    layers.forEach(function(L){L.sort(function(x,y){return V[x].key-V[y].key})});
    // 3. order inside layers: barycentre sweeps, keep the order with the fewest crossings, then adjacent swaps
    function idx(){var o={};layers.forEach(function(L){L.forEach(function(v,i){o[v]=i})});return o}
    function total(){var o=idx(),k=0;for(var l=0;l<maxL;l++){var es=[];layers[l].forEach(function(u){V[u].down.forEach(function(v){es.push([o[u],o[v]])})});
      for(var i=0;i<es.length;i++)for(var j=i+1;j<es.length;j++){if((es[i][0]-es[j][0])*(es[i][1]-es[j][1])<0)k++}}return k}
    var best=layers.map(function(L){return L.slice()}),bc=total();
    function sweep(down){var o=idx(),all=layers.map(function(_,i){return i}),order=down?all.slice(1):all.slice(0,-1).reverse();
      order.forEach(function(l){var key={};layers[l].forEach(function(v,i){var nb=down?V[v].up:V[v].down;key[v]=nb.length?nb.reduce(function(s,x){return s+o[x]},0)/nb.length:i});
        layers[l].sort(function(a,b){return key[a]-key[b]});layers[l].forEach(function(v,i){o[v]=i})})}
    for(var it=0;it<8;it++){sweep(it%2===0);var c=total();if(c<bc){bc=c;best=layers.map(function(L){return L.slice()})}}
    layers=best;
    var improved=true,guard=0;
    while(improved&&guard++<20){improved=false;layers.forEach(function(L){for(var i=0;i<L.length-1;i++){var c0=total(),t=L[i];L[i]=L[i+1];L[i+1]=t;if(total()<c0)improved=true;else{t=L[i];L[i]=L[i+1];L[i+1]=t}}})}
    // nodes with no wires are kept out of the layers (a tall unused pane would push the real chain far down) and stacked under the first column afterwards
    var iso={};nodes.forEach(function(n){if(!preds[n.id].length&&!succs[n.id].length)iso[n.id]=1});
    var GX=110,GY=46,GD=22,M=50,x=M,cy={},lx=[];
    layers.forEach(function(L,li){if(!L.length){lx[li]=x;return}var w=0;L.forEach(function(v){w=Math.max(w,V[v].w)});lx[li]=x;x+=w+GX});
    layers=layers.map(function(L){return L.filter(function(v){return !iso[v]})});
    // 4. coordinates: columns left to right with room for wires; rows stacked with room around every plugin
    function gap(a,b){return(V[a].dummy||V[b].dummy)?GD:GY}
    function place(L,want){var prev=null;L.forEach(function(v){var t=want[v]!==undefined?want[v]-V[v].h/2:M;
      if(prev!==null){var minT=cy[prev]+V[prev].h/2+gap(prev,v);if(t<minT)t=minT}else if(t<M)t=M;cy[v]=t+V[v].h/2;prev=v})}
    layers.forEach(function(L){place(L,{})});
    for(var r=0;r<6;r++){
      for(var l=1;l<=maxL;l++){var w={};layers[l].forEach(function(v){var u=V[v].up;if(u.length)w[v]=u.reduce(function(s,q){return s+cy[q]},0)/u.length});place(layers[l],w)}
      for(var l=maxL-1;l>=0;l--){var w2={};layers[l].forEach(function(v){var d=V[v].down;if(d.length)w2[v]=d.reduce(function(s,q){return s+cy[q]},0)/d.length});place(layers[l],w2)}
    }
    var miny=1e9;layers.forEach(function(L){L.forEach(function(v){if(!V[v].dummy)miny=Math.min(miny,cy[v]-V[v].h/2)})});
    if(miny===1e9)miny=M;
    var colBottom={};
    nodes.forEach(function(n){if(iso[n.id])return;n.x=Math.round(lx[layer[n.id]]);n.y=Math.round(cy[n.id]-sz[n.id].h/2-miny+M);colBottom[layer[n.id]]=Math.max(colBottom[layer[n.id]]||M,n.y+sz[n.id].h+GY)});
    nodes.forEach(function(n){if(!iso[n.id])return;var l=layer[n.id];n.x=Math.round(lx[l]);n.y=colBottom[l]||M;colBottom[l]=n.y+sz[n.id].h+GY});
    var after=crossCount(centres(),edges);
    // 5. animate to the new positions, then fit the view
    stage.classList.add('anim');
    nodes.forEach(function(n){els[n.id].style.left=n.x+'px';els[n.id].style.top=n.y+'px'});
    if(window.phFit)window.phFit();
    var t0=performance.now();(function f(t){drawWires();if(t-t0<520)requestAnimationFrame(f);else{stage.classList.remove('anim');if(window.phFitAll)window.phFitAll();drawWires()}})(t0);
    say('Auto layout: '+nodes.length+' plugins arranged; crossed wires '+before+' → '+after);
    return {before:before,after:after};
  }
  window.phAutoLayout=autoLayout;

  window.phAutoLayout=autoLayout;
})();
