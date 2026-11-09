// Rigorous renderer. The patch canvas, inspector, monitors and layout started as the approved mockups
// (see /mockups) and are now driven by the audio engine through window.engine.
(function(){
  'use strict';
  var api=window.engine,host=window.host;
  function $(id){return document.getElementById(id)}
  function say(m){var s=$('say');if(s)s.textContent=m}

  // ---------- state ----------
  var T={bpm:120,taps:[]},G={learn:{}};
  var nodes=[],conns=[],cid=1,nid=1;
  var DEVS=[];                       // names of the enabled MIDI input devices
  var DEVS_OUT=[];                   // names of the enabled MIDI output devices
  var project={path:null,dirty:false,loading:false};
  var scanData={plugins:[],failed:[]};
  var settings={};
  var audioState={running:false,inputs:0,outputs:0};
  var engineInfo={platform:'windows',pluginWindows:true};
  function ch(prefix,labels,type,off){return labels.map(function(l,i){var p={id:prefix+i,label:l,type:type,on:!(off&&off.indexOf(i)>-1)};if(type==='audio')p.pg=Math.floor(i/2);return p})}
  function dflt(){return {ch:'any',lo:0,hi:127,tr:0,allow:{pc:true,cc:true,pb:true,notes:true}}}
  function link(a,pa,b,pb,type,f){var c={id:cid++,a:a,pa:pa,b:b,pb:pb,type:type,en:true,learn:{}};if(type==='midi')c.filter=f||dflt();conns.push(c);return c}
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
    if(host){host.setTitle(t);host.setDirty(project.dirty)}document.title=t;
  }
  function markDirty(){if(project.loading)return;if(!project.dirty){project.dirty=true;updateTitle()}}

  // ---------- tempo ----------
  $('tempo').innerHTML='<span class="mute">Tempo</span><input class="bpm" type="number" min="20" max="300" step="0.1" data-bpm aria-label="Tempo in BPM"><span class="mute">BPM</span><button class="btn" data-t="tap" title="Tap to set the tempo. Right-click to MIDI learn.">Tap</button>';
  function syncT(){document.querySelectorAll('[data-bpm]').forEach(function(e){if(document.activeElement!==e)e.value=T.bpm.toFixed(1)})}
  function setBpm(v){v=parseFloat(v);if(isNaN(v))return;T.bpm=Math.max(20,Math.min(300,v));api.call('transport.tempo',{bpm:T.bpm}).catch(function(){});markDirty()}
  function tapTempo(){
    var now=Date.now();T.taps=T.taps.filter(function(t){return now-t<2000});T.taps.push(now);T.taps=T.taps.slice(-5);
    if(T.taps.length>1)setBpm(60000/((T.taps[T.taps.length-1]-T.taps[0])/(T.taps.length-1)));
    syncT();
  }
  document.addEventListener('click',function(e){if(e.target.closest('[data-t="tap"]'))tapTempo()});
  document.addEventListener('contextmenu',function(e){if(e.target.closest('[data-t="tap"]')){e.preventDefault();learn(G,'tap')}});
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
    if(s!==lastGraph){lastGraph=s;markDirty();api.call('graph.set',g).catch(function(){})}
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
    var on=(k==='power'&&n.power)||(k==='bypass'&&n.bypass),m=n.learn[k];
    var title=k==='delete'?'Delete plugin...':(k==='power'?'Power: turn the plugin off completely':'Bypass: pass audio and MIDI straight through')+'. Right-click to MIDI learn.';
    return '<button class="wb '+cls+(on?' on':'')+'" data-k="'+k+'" data-n="'+n.id+'" title="'+title+'" aria-label="'+label+'"'+(k!=='delete'?' aria-pressed="'+on+'"':'')+'><svg viewBox="0 0 24 24">'+svgp+'</svg>'+(m?'<span class="map'+(m.w?' wait':'')+'"></span>':'')+'</button>';
  }
  function guiBtn(n){return '<button class="gear'+(n.guiOpen?' on':'')+'" data-k="gui" data-n="'+n.id+'" title="'+(n.guiOpen?'Close':'Open')+' plugin window" aria-label="Plugin window" aria-pressed="'+n.guiOpen+'"><svg viewBox="0 0 24 24">'+P_GUI+'</svg></button>'}
  function renderNode(n){
    var d=els[n.id];
    if(!d){d=document.createElement('div');d.dataset.id=n.id;d.style.left=n.x+'px';d.style.top=n.y+'px';stage.appendChild(d);els[n.id]=d}
    d.className='node'+(n.io?' io':'')+(n.missing?' missing':'')+(!n.power?' off':'')+(n.bypass&&n.power?' byp':'')+(selNode===n.id||multi.indexOf(n.id)>-1?' sel':'');
    var btns=n.io?'':'<div class="winbtns">'+(n.missing?'':wbtn(n,'power','Power',P_PWR,'pw')+wbtn(n,'bypass','Bypass',P_BYP,'by'))+wbtn(n,'delete','Delete',P_DEL,'x')+'</div>';
    var ctl='';
    var ft='';
    if(n.f){ft='<div class="ft">'+(n.gui&&!n.missing?'<span class="ftl">':'<span>')+(n.missing?'<span class="status-warn">Missing: not installed</span>':n.rescan?'<span class="status-warn">Rescanning channels...</span>':!n.power?'<span>Powered off</span>':n.bypass?'<span class="status-warn">Bypassed: passing through</span>':'<span class="dot"></span>Running')+'</span>'+(n.gui&&!n.missing?guiBtn(n):'')+'</div>'}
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
  function cubic(a,b,ya,yb){var dx=Math.max(60,Math.abs(b[0]-a[0])/2);return 'M'+a[0]+','+a[1]+' C'+(a[0]+dx)+','+ya+' '+(b[0]-dx)+','+yb+' '+b[0]+','+b[1]}
  function nn(v){return ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'][v%12]+(Math.floor(v/12)-1)}
  function fsum(f){if(!f)return '';var p=[];if(f.ch!=='any')p.push('Ch '+f.ch);if(f.lo>0||f.hi<127)p.push(nn(f.lo)+'-'+nn(f.hi));if(f.tr)p.push((f.tr>0?'+':'')+f.tr);
    var s=[];if(!f.allow.pc)s.push('PC');if(!f.allow.cc)s.push('CC');if(!f.allow.pb)s.push('bend');if(!f.allow.notes)s.push('notes');if(s.length)p.push('no '+s.join('/'));return p.join(' · ')}
  function mk(tag,cls,d,id){var p=document.createElementNS('http://www.w3.org/2000/svg',tag);p.setAttribute('d',d);p.setAttribute('class',cls);if(id)p.setAttribute('data-c',id);svg.appendChild(p);return p}
  var tmp=null,GAP=2.6;
  function isOff(c){return !c.en||!byId(c.a).power||!byId(c.b).power}
  var SLID='<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>';
  function drawWires(){syncGraph();
    svg.innerHTML='';stage.querySelectorAll('.wchip').forEach(function(c){c.remove()});
    conns.forEach(function(c){
      var A=c.pa.map(function(p){return pt(c.a,p)}),B=c.pb.map(function(p){return pt(c.b,p)});
      if(A.some(function(x){return !x})||B.some(function(x){return !x}))return;
      var cls=c.type+(isOff(c)?' off':'')+(c.id===selWire?' sel':'');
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
      var cx=(A[0][0]+B[0][0])/2,cy=(ma+mb)/2,chip=document.createElement('button');
      chip.className='wchip '+c.type+(c.id===selWire?' sel':'')+(!c.en?' dis':'')+(c.type==='midi'&&fsum(c.filter)?' act':'');
      chip.dataset.c=c.id;chip.style.left=cx+'px';chip.style.top=cy+'px';chip.innerHTML=SLID;
      chip.setAttribute('aria-label','Wire properties');chip.title='Wire properties'+(c.type==='midi'&&fsum(c.filter)?': '+fsum(c.filter):'');stage.appendChild(chip);
    });
    if(tmp){var ta=tmp.rev?tmp.b:tmp.a,tb=tmp.rev?tmp.a:tmp.b,td=cubic(ta,tb,ta[1],tb[1]);mk('path','tmp '+tmp.t+(tmp.ps.length===2?' pair':''),td);if(tmp.ps.length===2)mk('path','div',td)}
    var wc=document.getElementById('wc');if(wc)wc.textContent=nodes.filter(function(n){return !n.io}).length+' plugins · '+conns.length+' wires';
  }
  function selectWire(id){selWire=id;selNode='';multi=[];Object.keys(els).forEach(function(k){els[k].classList.remove('sel')});inspect();drawWires()}
  function flashDot(el,pid){var i=el.querySelector('.port[data-p="'+pid+'"] i');if(!i)return;i.classList.add('fl');clearTimeout(i._fl);i._fl=setTimeout(function(){i.classList.remove('fl')},110)}
  function refresh(n){renderNode(n);if(selNode===n.id)inspect();drawWires()}

  // ---------- node actions ----------
  function toggleGui(n,fromMidi){
    if(n.missing||n.eid===undefined)return Promise.resolve();
    if(n.guiOpen){return api.call('plugin.guiClose',{nodeId:n.eid}).then(function(){n.guiOpen=false;refresh(n)})}
    var p={nodeId:n.eid,title:dispName(n),selfScale:!!n.selfDpi};if(fromMidi&&settings.centerGuis)p.center=true;else if(n.guiPos){p.x=n.guiPos[0];p.y=n.guiPos[1]}
    return api.call('plugin.guiOpen',p).then(function(r){n.guiOpen=true;
      if(r&&r.selfScale&&!n.selfDpi){n.selfDpi=true;settings.selfDpi=settings.selfDpi||{};settings.selfDpi[n.uid]=true;saveSettings();markDirty();say(dispName(n)+' scales its own window: remembered for next time')}
      refresh(n)}).catch(function(e){say(e.message)});
  }
  function act(n,k,fromMidi){
    if(k==='gui'){toggleGui(n,fromMidi);return}
    if(k==='power'){n.power=!n.power;if(n.eid!==undefined)api.call('plugin.flags',{nodeId:n.eid,power:n.power}).catch(function(){})}
    else if(k==='bypass'){n.bypass=!n.bypass;if(n.eid!==undefined)api.call('plugin.flags',{nodeId:n.eid,bypass:n.bypass}).catch(function(){})}
    markDirty();
    say(dispName(n)+': '+(k==='power'?(n.power?'powered on':'powered off, audio and MIDI stopped'):(n.bypass?'bypassed':'bypass off')));
    refresh(n);
  }
  api.on(function(name,p){
    if(name==='gui.closed'){var n=byEid(p.nodeId);if(n){n.guiOpen=false;n.guiPos=[p.x,p.y];refresh(n)}}
    if(name==='midi.activity')p.nodes.forEach(function(a){
      var n=a.id!==undefined?byEid(a.id):nodes.filter(function(x){return x.id===a.ref})[0],el=n&&els[n.id];if(!el)return;
      // a plugin has its MIDI input port 'm0' and its MIDI output port 'mo0'; a MIDI device node has the one port 'm0'
      if(a.in)flashDot(el,'m0');
      if(a.out)flashDot(el,n.io?'m0':'mo0');
    });
  });

  // ---------- MIDI learn: a window waits for a message, then offers every version of it ----------
  function fmtB(m){
    var d=m.dev==='any'?'Any device':m.dev,c=m.ch==='any'?'any channel':'Ch '+m.ch,t;
    if(m.type==='cc')t='CC '+m.num+(m.val==='any'?'':' = '+m.val);
    else if(m.type==='note')t='Note '+nn(m.num);
    else if(m.type==='pc')t='Program change '+m.num;
    else t='Pitch bend';
    return d+' · '+c+' · '+t;
  }
  var LB={power:'Power',bypass:'Bypass',gui:'Open GUI',enable:'Enable/disable',tap:'Set tempo (tap tempo)',closeall:'Close all plugin windows'};
  function ownName(o){return o===G?'Global':o.pa?'Wire':dispName(o)}
  function refreshOwn(o){if(o===G||o.pa)inspect();else refresh(o)}
  function ownerOf(kind,id){return kind==='g'?G:kind==='w'?wireById(+id):byId(id)}
  var LS=null,ldlg=null;
  function learn(o,k){
    var m=o.learn[k];
    if(m&&m.w){endLearn(true);return}
    if(LS)endLearn(true);
    LS={o:o,k:k,prev:m,got:null,anyCh:false,sel:0};
    o.learn[k]={w:true};say('MIDI learn: waiting for a MIDI message...');refreshOwn(o);
    api.call('midi.setLearn',{on:true}).catch(function(){});
    openLearn();
  }
  function endLearn(cancel){
    if(!LS)return;var q=LS;LS=null;
    api.call('midi.setLearn',{on:false}).catch(function(){});
    if(cancel){if(q.prev)q.o.learn[q.k]=q.prev;else delete q.o.learn[q.k];say('MIDI learn cancelled')}
    if(ldlg)ldlg.classList.remove('on');
    refreshOwn(q.o);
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
      h=head+'<div class="lwait"><span class="dot"></span><b>Waiting for a MIDI message...</b></div><p class="mute" style="margin:0">Move a control or press a key on your controller. Existing MIDI bindings are paused while this window is open. MIDI clock and other background messages are ignored.</p>'+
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
    ldlg.innerHTML=h;$('ltitle').textContent='MIDI learn: '+ownName(LS.o)+' — '+LB[LS.k];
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
    $('luse').addEventListener('click',function(){var q=LS,bd=bindingOf(vs2[q.sel]);q.o.learn[q.k]=bd;LS=null;api.call('midi.setLearn',{on:false}).catch(function(){});ldlg.classList.remove('on');say(ownName(q.o)+': '+LB[q.k]+' bound to '+fmtB(bd));pushBindings();markDirty();refreshOwn(q.o)});
    ldlg.querySelector('input[name="lv"]:checked').focus();
  }
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&LS)endLearn(true)});

  // every learned trigger, as the engine needs it (it swallows matching messages and reports them to us)
  function allOwners(){var o=[G];nodes.forEach(function(n){o.push(n)});conns.forEach(function(c){o.push(c)});return o}
  function pushBindings(){
    var b=[];
    allOwners().forEach(function(o){Object.keys(o.learn||{}).forEach(function(k){var m=o.learn[k];if(m&&!m.w)b.push({device:m.dev,ch:m.ch,type:m.type,num:m.num})})});
    api.call('midi.setBindings',{bindings:b}).catch(function(){});
  }
  function fire(o,k){
    if(o===G){if(k==='tap')tapTempo();else if(k==='closeall')closeAllGuis();return}
    if(o.pa){if(k==='enable'){o.en=!o.en;say('Wire '+(o.en?'enabled':'disabled'));if(selWire===o.id)inspect();drawWires()}return}
    if(k==='power'||k==='bypass'||k==='gui')act(o,k,true);
  }
  function closeAllGuis(){api.call('gui.closeAll').then(function(){nodes.forEach(function(n){n.guiOpen=false;if(!n.io)refresh(n)})}).catch(function(){})}
  function dispatchMidi(msgs){
    msgs.forEach(function(m){
      allOwners().forEach(function(o){Object.keys(o.learn||{}).forEach(function(k){
        var b=o.learn[k];if(!b||b.w||b.type!==m.type)return;
        if(b.dev!=='any'&&b.dev!==m.device)return;
        if(b.ch!=='any'&&b.ch!==m.ch)return;
        if(b.type!=='pb'&&b.num!==m.num)return;
        var go=false;
        if(b.type==='pc')go=true;
        else if(b.type==='note')go=m.val>0;  // a note press, whatever its velocity (a release arrives as velocity 0)
        else if(b.val!=='any')go=m.val===b.val;
        else{var prev=b._prev===undefined?(b.type==='pb'?-1:0):b._prev;go=b.type==='pb'?(m.val>=0&&prev<0):(m.val>=64&&prev<64);b._prev=m.val}
        if(go)fire(o,k);
      })});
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
    $('stat').textContent='Selected: '+(c?'wire':n?dispName(n):multi.length>1?multi.length+' nodes':'nothing');
    if(c){inspectWire(c);return}
    if(!n){insp.innerHTML='<h3>Nothing selected</h3><p class="mute">Click a node or a wire chip to see its properties.</p><h3 style="margin-top:14px">MIDI learn</h3><div class="mute" style="font-size:11.5px;margin-bottom:4px">Global actions</div><table>'+lrow(G,'tap','Set tempo (tap tempo)')+lrow(G,'closeall','Close all plugin windows')+'</table><label style="display:flex;gap:8px;align-items:center;font-size:12.5px;margin-top:10px"><input type="checkbox" id="centergui"'+(settings.centerGuis?' checked':'')+'> Open windows from an Open GUI trigger in the middle of the screen</label><p class="mute" style="font-size:11.5px;margin:4px 0 0">Only for plugin windows opened by a learned Open GUI trigger. When off, and for windows you open with the button, a window opens where it was last.</p>';
      $('centergui').addEventListener('change',function(e){settings.centerGuis=e.target.checked;saveSettings()});return}
    if(n.io){insp.innerHTML='<h3>Device node</h3><h2></h2><p class="mute">Hardware connection. Change devices and channels in Audio and MIDI settings.</p><button class="btn" id="opensettings">Audio and MIDI settings...</button>';insp.querySelector('h2').textContent=n.t;$('opensettings').addEventListener('click',openSettings);return}
    var h='<div style="display:flex;gap:6px;align-items:center;margin-bottom:12px"><input type="text" id="pname" class="nameinput" maxlength="40" autocomplete="off" aria-label="Plugin name">'+(n.gui&&!n.missing?guiBtn(n):'')+'</div>';
    if(n.missing){h+='<p class="status-warn">This plugin could not be loaded. Its wires and settings are kept when you save.</p><p class="mono mute" style="font-size:11.5px;word-break:break-all">'+escapeHtml(n.path||'')+'</p><p class="mute" style="font-size:12px">'+escapeHtml(n.error||'')+'</p>'}
    else{
      if(n.ob&&n.ob.length>1){var cur=n.osh||n.auto;
        h+='<h3>Outputs</h3><div class="row"><label for="oshow">Outputs shown</label><select id="oshow">'+n.ob.map(function(end,i){return '<option value="'+end+'"'+(end===cur?' selected':'')+'>'+(i+1)+(i?' outputs':' output')+' ('+end+' ch)</option>'}).join('')+'</select></div><p class="mute" style="font-size:11.5px;margin-top:0">A plugin cannot tell Rigorous which outputs it has switched on, so choose here the same number as in the plugin. Wires to hidden outputs are kept.</p>';
      }
      h+='<h3 style="margin-top:12px">MIDI learn</h3><table>'+lrow(n,'power','Power')+lrow(n,'bypass','Bypass')+(n.gui?lrow(n,'gui','Open GUI'):'')+'</table>';
      h+='<h3 id="phdr" role="button" tabindex="0" aria-expanded="'+!!n.pOpen+'" style="margin-top:12px;cursor:pointer;user-select:none"></h3><div id="pbody"'+(n.pOpen?'':' hidden')+'><input type="search" id="pfilter" placeholder="Filter parameters" aria-label="Filter parameters" style="margin-bottom:6px"><div id="paramlist"><p class="mute" style="font-size:12px">Loading...</p></div></div>';
    }
    insp.innerHTML=h;
    var pn=$('pname');
    pn.value=dispName(n);pn.placeholder=n.t;pn.title='Plugin: '+n.t;
    pn.addEventListener('focus',function(){pn.select()});
    pn.addEventListener('input',function(){var v=pn.value.trim();n.name=(v===''||v===n.t)?'':pn.value;var t=els[n.id].querySelector('.n');t.textContent=dispName(n);t.title=n.name?'Plugin: '+n.t:'';$('stat').textContent='Selected: '+dispName(n);markDirty()});
    pn.addEventListener('blur',function(){if(pn.value.trim()==='')pn.value=n.t});
    var osel=$('oshow');
    if(osel)osel.addEventListener('change',function(){
      var v=+osel.value;n.osh=v===n.auto?0:v;
      var k=0;n.outs.forEach(function(p){if(p.type==='audio')p.on=k++<v});
      markDirty();refresh(n);
    });
    var ph=$('phdr');
    if(ph){
      var setHdr=function(){ph.textContent=(n.pOpen?'\u25BE ':'\u25B8 ')+'Parameters'+(n.params?' ('+n.params.length+')':'');ph.setAttribute('aria-expanded',!!n.pOpen);$('pbody').hidden=!n.pOpen};
      n.setHdr=setHdr;setHdr();
      var tog=function(){n.pOpen=!n.pOpen;setHdr()};
      ph.addEventListener('click',tog);ph.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();tog()}});
    }
    if(!n.missing)loadParams(n);
  }
  function loadParams(n){
    api.call('plugin.params',{nodeId:n.eid}).then(function(ps){
      if(selNode!==n.id||!$('paramlist'))return;
      n.params=ps;if(n.setHdr)n.setHdr();renderParams(n,'');
      $('pfilter').addEventListener('input',function(e){renderParams(n,e.target.value.toLowerCase())});
    }).catch(function(e){if($('paramlist'))$('paramlist').innerHTML='<p class="status-warn">'+escapeHtml(e.message)+'</p>'});
  }
  function renderParams(n,q){
    var box=$('paramlist');if(!box)return;
    var list=(n.params||[]).filter(function(p){return !q||p.name.toLowerCase().indexOf(q)>-1});
    if(!list.length){box.innerHTML='<p class="mute" style="font-size:12px">'+((n.params||[]).length?'No parameters match.':'This plugin exposes no parameters. Use its own window.')+'</p>';return}
    var shown=list.slice(0,150);
    box.innerHTML=shown.map(function(p,i){return '<div class="prm"><label for="pp'+i+'" title="'+escapeHtml(p.name)+'">'+escapeHtml(p.name)+'</label><output id="po'+i+'">'+escapeHtml(p.text||'')+'</output><input id="pp'+i+'" type="range" min="0" max="1000" value="'+Math.round(p.value*1000)+'"></div>'}).join('')+(list.length>shown.length?'<p class="mute" style="font-size:11.5px">'+(list.length-shown.length)+' more: use the filter.</p>':'');
    shown.forEach(function(p,i){var r=$('pp'+i),busy=false;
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
    o.power=o.power!==false;o.bypass=!!o.bypass;o.guiOpen=false;o.learn=o.learn||{};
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
  function addPlugin(desc,x,y,saved){
    var p0={format:desc.format,path:desc.path,uid:desc.uid};
    return api.call('plugin.add',p0).then(function(info){
      var ports=pluginPorts(info,saved&&saved.outShown),pos=x===undefined?freePos():[x,y];
      var n=newNode({id:(saved&&saved.id)||('n'+(nid++)),eid:info.nodeId,t:info.name||desc.name,f:desc.format,gui:info.hasGui,path:desc.path,uid:desc.uid,x:Math.round(pos[0]),y:Math.round(pos[1]),ins:ports.ins,outs:ports.outs,sh:(saved&&saved.chH)||0,ob:info.outBusEnds||[],auto:info.autoOut||0,osh:(saved&&saved.outShown)||0,vendor:info.vendor||'',selfDpi:dpiSetting(desc,info,saved),
        name:saved&&saved.name||'',power:saved?saved.power!==false:true,bypass:saved&&saved.bypass,learn:saved&&saved.learn||{},guiPos:saved&&saved.guiPos});
      if(n.id.match(/^n\d+$/))nid=Math.max(nid,+n.id.slice(1)+1);
      if(!n.power||n.bypass)api.call('plugin.flags',{nodeId:n.eid,power:n.power,bypass:n.bypass}).catch(function(){});
      var st=saved&&saved.state?api.call('plugin.setState',{nodeId:n.eid,state:saved.state}).catch(function(){}):Promise.resolve();
      return st.then(function(){markDirty();return n});
    }).catch(function(e){
      if(saved){
        var n=newNode({id:saved.id,t:saved.title||desc.name,f:desc.format,gui:false,missing:1,path:desc.path,uid:desc.uid,error:e.message,x:saved.x,y:saved.y,ins:(saved.ports&&saved.ports.ins)||[],outs:(saved.ports&&saved.ports.outs)||[],name:saved.name||'',power:saved.power!==false,learn:saved.learn||{},state:saved.state});
        return n;
      }
      say('Could not load '+desc.name+': '+e.message);return null;
    });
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
  function askDelete(n){delId=n.id;$('cmsg').textContent='Delete "'+dispName(n)+'" and its wires? Its settings and state are lost unless you reopen a saved project.';cdlg.classList.add('on');$('ccancel').focus()}
  function closeC(){cdlg.classList.remove('on');delId=null}
  $('ccancel').addEventListener('click',closeC);
  cdlg.addEventListener('click',function(e){if(e.target===cdlg)closeC()});
  $('cok').addEventListener('click',function(){
    var n=byId(delId);if(!n)return closeC();
    removeNodeUi(n);say(dispName(n)+' deleted');closeC();inspect();drawWires();
  });
  document.addEventListener('click',function(e){
    var b=e.target.closest('.wb[data-k],.gear[data-k],[data-a]');if(!b||!b.dataset.n)return;var n=ownerOf(b.dataset.o||'n',b.dataset.n);if(!n)return;
    if(b.dataset.a==='learn')learn(n,b.dataset.k);else if(b.dataset.a==='clear'){delete n.learn[b.dataset.k];pushBindings();markDirty();refreshOwn(n)}
    else if(b.dataset.k==='delete')askDelete(n);else act(n,b.dataset.k);
  });
  document.addEventListener('contextmenu',function(e){var b=e.target.closest('.wb[data-k],.gear[data-k]');if(b&&b.dataset.k!=='delete'){e.preventDefault();learn(byId(b.dataset.n),b.dataset.k)}});
  function lrow(n,k,label){
    var ok=n===G?'g':n.pa?'w':'n',oid=n===G?'g':n.id,m=n.learn[k],attr=' data-k="'+k+'" data-o="'+ok+'" data-n="'+oid+'"';
    var miss=m&&!m.w&&m.dev!=='any'&&DEVS.indexOf(m.dev)<0,txt=m?(m.w?'Waiting for MIDI...':fmtB(m)):'Not mapped';
    return '<tr><td style="border-bottom:0;padding-bottom:0">'+label+'</td><td style="white-space:nowrap;text-align:right;border-bottom:0;padding-bottom:0"><button class="btn" data-a="learn"'+attr+'>'+(m&&m.w?'Cancel':'Learn')+'</button> '+(m&&!m.w?'<button class="btn" data-a="clear"'+attr+'>Clear</button>':'')+'</td></tr>'+
      '<tr><td colspan="2" class="mono lmap'+(m?'':' mute')+(miss?' miss':'')+'">'+txt+(miss?' (device not connected)':'')+'</td></tr>';
  }
  function chName(id,pid){var p=findPort(id,pid);return p?p.label:pid}
  function nopt(){var s='';for(var q=0;q<128;q++)s+='<option value="'+q+'">'+nn(q)+' · '+q+'</option>';return s}
  function inspectWire(c){
    var h='<h3>Wire</h3><h2 style="display:flex;gap:8px;align-items:center"><span class="tag" style="color:var(--'+(c.type==='midi'?'midi':'audio')+')">'+c.type+'</span><span id="wt" style="font-size:14px"></span></h2>';
    h+='<p class="mono mute" id="wch" style="margin:0 0 10px"></p>';
    h+='<div class="toggle"><span>Enabled</span><input type="checkbox" id="wen" aria-label="Wire enabled"'+(c.en?' checked':'')+'></div>';
    h+='<button class="btn monbtn" id="wmon" style="margin-top:10px;width:100%">'+MONI+(c.type==='midi'?'MIDI monitor':'Audio monitor')+'</button><div class="mute" style="font-size:11.5px;margin-top:4px">Opens in its own window.</div>';
    if(c.type==='midi'){
      h+='<fieldset style="margin-top:10px"><legend>MIDI filters</legend>'+
        '<div class="row"><label for="fch">MIDI channel</label><select id="fch"><option value="any">Any</option>'+[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16].map(function(i){return '<option value="'+i+'">'+i+'</option>'}).join('')+'</select></div>'+
        '<div class="nrange"><label for="flo">Lowest<select id="flo">'+nopt()+'</select></label><label for="fhi">Highest<select id="fhi">'+nopt()+'</select></label></div>'+
        '<div class="piano" id="piano"><span class="pdim l" id="pdl"></span><span class="pdim r" id="pdr"></span><span class="phd" id="phl" role="slider" tabindex="0" aria-label="Lowest note" aria-valuemin="0" aria-valuemax="127"></span><span class="phd" id="phh" role="slider" tabindex="0" aria-label="Highest note" aria-valuemin="0" aria-valuemax="127"></span></div>'+
        '<div class="row"><label for="ftr">Transpose <output id="ftro" class="mono"></output></label><input id="ftr" type="range" min="-24" max="24" value="0" style="width:100%;accent-color:var(--sel)"></div>'+
        '<div class="mute" style="font-size:12px;margin:6px 0">Allow MIDI events</div><div class="supp"><label><input type="checkbox" id="s-pc"> Program changes</label><label><input type="checkbox" id="s-cc"> Controllers (CC)</label><label><input type="checkbox" id="s-pb"> Pitch bend</label><label><input type="checkbox" id="s-notes"> Notes</label></div>'+
        '<button class="btn" id="freset" style="margin-top:10px">Reset filters</button></fieldset>';
    }
    h+='<h3 style="margin-top:14px">MIDI learn</h3><table>'+lrow(c,'enable','Enable/disable')+'</table>';
    h+='<button class="btn danger" id="wdel" style="margin-top:12px;width:100%">Delete wire</button>';
    insp.innerHTML=h;
    document.getElementById('wt').textContent=dispName(byId(c.a))+' → '+dispName(byId(c.b));
    document.getElementById('wch').textContent=c.type==='midi'?'MIDI port → MIDI port':(c.pa.length===1&&c.pb.length===2)?chName(c.a,c.pa[0])+' → '+c.pb.map(function(q){return chName(c.b,q)}).join(' + ')+' (mono signal sent to both)':c.pa.map(function(p,i){return chName(c.a,p)+' → '+chName(c.b,c.pb[Math.min(i,c.pb.length-1)])}).join(',  ');
    document.getElementById('wmon').addEventListener('click',function(){openMonitor(c.type==='midi'?'midi':'audio',c)});
    document.getElementById('wen').addEventListener('change',function(e){c.en=e.target.checked;say('Wire '+(c.en?'enabled':'disabled'));drawWires()});
    document.getElementById('wdel').addEventListener('click',function(){conns=conns.filter(function(x){return x!==c});selWire=null;say('Wire deleted');purgeMons();inspect();drawWires()});
    if(c.type==='midi'){
      var fch=document.getElementById('fch'),flo=document.getElementById('flo'),fhi=document.getElementById('fhi'),ftr=document.getElementById('ftr'),f=c.filter;
      function show(){fch.value=f.ch;flo.value=f.lo;fhi.value=f.hi;ftr.value=f.tr;['pc','cc','pb','notes'].forEach(function(k){document.getElementById('s-'+k).checked=f.allow[k]});keys()}
      function keys(){pianoShow(f);document.getElementById('ftro').textContent=(f.tr>0?'+':'')+f.tr+' semitones'}
      pianoInit(f,function(lo,hi){f.lo=lo;f.hi=hi;show();drawWires();say('MIDI filters: '+(fsum(f)||'none'))});
      function save(){f.ch=fch.value;f.lo=+flo.value;f.hi=+fhi.value;if(f.lo>f.hi){if(this===flo)f.hi=f.lo;else f.lo=f.hi}f.tr=+ftr.value;
        ['pc','cc','pb','notes'].forEach(function(k){f.allow[k]=document.getElementById('s-'+k).checked});show();drawWires();say('MIDI filters: '+(fsum(f)||'none'))}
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
      var w=cv.clientWidth,h=cv.clientHeight,mx=0,my=0;
      nodes.forEach(function(n){var e=els[n.id];if(!e)return;mx=Math.max(mx,n.x+e.offsetWidth);my=Math.max(my,n.y+e.offsetHeight)});
      var sw=Math.max(w/zoom,mx+40),sh=Math.max(h/zoom,my+40);
      stage.style.width=sw+'px';stage.style.height=sh+'px';stage.style.transform='scale('+zoom+')';
      zm.style.width=sw*zoom+'px';zm.style.height=sh*zoom+'px';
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
    if(window.ResizeObserver)new ResizeObserver(function(){fit();drawWires()}).observe(cv);else window.addEventListener('resize',function(){fit();drawWires()});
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
  stage.addEventListener('pointerdown',function(e){
    if(e.button!==0)return;  // middle button pans the canvas (below), right button does nothing
    var wc=e.target.closest('.wchip'),wp=e.target.closest('path[data-c]');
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
    if(nd&&!inGroup&&(selNode!==nd.dataset.id||selWire||multi.length)){multi=[];selNode=nd.dataset.id;selWire=null;inspect();drawWires()}
    if(hd&&inGroup){drag={group:multi.map(function(id){var m=byId(id);return {n:m,x:m.x,y:m.y}}),cx:e.clientX,cy:e.clientY};stage.setPointerCapture(e.pointerId)}
    else if(hd){var n=byId(nd.dataset.id);drag={n:n,ox:e.clientX/zoom-n.x,oy:e.clientY/zoom-n.y};stage.setPointerCapture(e.pointerId)}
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
  stage.addEventListener('pointermove',function(e){
    if(!drag){
      var tg=targetAt(e.clientX,e.clientY);paint(tg,'hot');
      if(!tg){hint.hidden=true;return}
      var l=lab(tg.nd,tg.ports),m;
      if(tg.side==='out')m=tg.kind==='pair'?'Drag to wire '+l+' together as a stereo pair':'Drag to wire '+(tg.inPair?l+' only':'port '+l);
      else m=tg.kind==='pair'?'Drag from '+l+' (stereo pair) to an output port, or drop an output here':'Drag from input port '+l+' to an output port, or drop an output here';
      say2(m,'',e);return;
    }
    if(drag.group){
      var dx=(e.clientX-drag.cx)/zoom,dy=(e.clientY-drag.cy)/zoom;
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
    drag.n.x=Math.max(0,e.clientX/zoom-drag.ox);drag.n.y=Math.max(0,e.clientY/zoom-drag.oy);
    els[drag.n.id].style.left=drag.n.x+'px';els[drag.n.id].style.top=drag.n.y+'px';if(window.phFit)window.phFit();drawWires();
  });
  stage.addEventListener('pointerleave',function(){if(!drag){paint(null);hint.hidden=true}});
  function dup(a,pa,b,pb){return conns.some(function(c){return c.a===a&&c.b===b&&c.pa.join()===pa.join()&&c.pb.join()===pb.join()})}
  stage.addEventListener('pointerup',function(e){
    if(drag&&drag.wire){
      var tg=targetAt(e.clientX,e.clientY),j=judge(tg);
      if(j&&j.ok){
        var oa=tmp.rev?tg.ports:tmp.ps,ia=tmp.rev?tmp.ps:tg.ports,on=tmp.rev?tg.nd:tmp.from,inn=tmp.rev?tmp.from:tg.nd;
        if(!dup(on,oa,inn,ia)){var c=link(on,oa,inn,ia,tmp.t);selWire=c.id;selNode='';say(ia.length===2?(oa.length===1?'Mono wire created (sent to both ports of the pair)':'Stereo wire created (L+R)'):'Wire created');endWire();inspect();return}
      }else if(j)say(j.msg);
      endWire();return;
    }
    var had=drag;drag=null;
    if(had&&had.box){
      had.el.remove();
      if(had.moved&&multi.length){selNode='';selWire=null;if(multi.length===1){selNode=multi[0];multi=[]}inspect();say(selNode?'Selected '+dispName(byId(selNode)):multi.length+' nodes selected. Drag one by its title bar to move them all.');drawWires();return}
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
  function pianoSvg(){var wk='',bk='',W=PK.w;PK.g.forEach(function(k){if(!k.b)wk+='<rect x="'+k.l+'" y="0" width="1" height="40" fill="#e7e9ee" stroke="#0e1013" stroke-width=".07"/>';else bk+='<rect x="'+k.l+'" y="0" width=".6" height="24" fill="#14171c" stroke="#05070a" stroke-width=".05"/>'});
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
    l.style.left=a+'%';h.style.left=b+'%';
    document.getElementById('pdl').style.width=a+'%';document.getElementById('pdr').style.width=(100-b)+'%';
    l.setAttribute('aria-valuenow',f.lo);l.setAttribute('aria-valuetext',nn(f.lo));l.title='Lowest note: '+nn(f.lo);
    h.setAttribute('aria-valuenow',f.hi);h.setAttribute('aria-valuetext',nn(f.hi));h.title='Highest note: '+nn(f.hi);
  }


  // ---------- wire monitors: separate windows fed by the engine ----------
  var MONI='<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8M12 18v3"/></svg>';
  var mons=[],monZ=60,monN=0,monRun=false;
  function monTitle(m){var a=byId(m.c.a),b=byId(m.c.b);return (m.kind==='midi'?'MIDI monitor':'Audio monitor')+' — '+(a?dispName(a):'?')+' → '+(b?dispName(b):'?')}
  function closeMon(m){m.el.remove();mons=mons.filter(function(x){return x!==m});api.call('monitor.stop',{wire:m.c.id,kind:m.kind}).catch(function(){})}
  function openMonitor(kind,c){
    var ex=mons.filter(function(m){return m.c===c&&m.kind===kind})[0];
    if(ex){ex.el.style.zIndex=++monZ;return}
    var el=document.createElement('div'),m={kind:kind,c:c,el:el,paused:false,t0:performance.now(),count:0,title:''};
    el.className='mwin';el.setAttribute('role','dialog');
    el.style.left=Math.min(Math.max(8,innerWidth-620),120+(monN%5)*30)+'px';el.style.top=(90+(monN%5)*30)+'px';monN++;
    el.style.width=(kind==='midi'?420:580)+'px';el.style.height=(kind==='midi'?330:270)+'px';el.style.zIndex=++monZ;
    el.innerHTML='<div class="title"><span class="mt"></span><button class="mx" aria-label="Close window" title="Close">×</button></div>'+
      (kind==='midi'?'<div class="mbar"><button class="btn mp">Pause</button><button class="btn mc">Clear</button><span class="mst mono"></span></div><div class="mhead mono"><span>Time</span><span>Event</span><span>Ch</span><span>Data</span></div><div class="mlog mono" tabindex="0"></div>'
        :'<div class="mbar"><span class="mono mute" style="font-size:11.5px">Last 10 seconds</span><span class="mst mono"></span></div><div class="mcv"><canvas></canvas></div>');
    document.body.appendChild(el);mons.push(m);
    m.st=el.querySelector('.mst');m.log=el.querySelector('.mlog');m.cv=el.querySelector('canvas');
    m.lanes=1;
    if(kind==='audio'){m.N=1000;m.lanes=c.pa.length===2?2:1;m.mn=[];m.mx=[];for(var i=0;i<m.lanes;i++){m.mn.push(new Float32Array(m.N));m.mx.push(new Float32Array(m.N))}m.head=0}
    el.querySelector('.mx').addEventListener('click',function(){closeMon(m)});
    el.addEventListener('pointerdown',function(){el.style.zIndex=++monZ});
    var mp=el.querySelector('.mp');if(mp){mp.addEventListener('click',function(){m.paused=!m.paused;mp.textContent=m.paused?'Resume':'Pause'});el.querySelector('.mc').addEventListener('click',function(){m.log.innerHTML='';m.count=0})}
    var tb=el.querySelector('.title');
    tb.addEventListener('pointerdown',function(e){if(e.target.closest('.mx'))return;var x0=e.clientX,y0=e.clientY,l0=el.offsetLeft,t0=el.offsetTop;if(tb.setPointerCapture)tb.setPointerCapture(e.pointerId);
      function mv(ev){el.style.left=Math.max(0,Math.min(innerWidth-80,l0+ev.clientX-x0))+'px';el.style.top=Math.max(0,Math.min(innerHeight-40,t0+ev.clientY-y0))+'px'}
      function up(){tb.removeEventListener('pointermove',mv);tb.removeEventListener('pointerup',up)}
      tb.addEventListener('pointermove',mv);tb.addEventListener('pointerup',up);e.preventDefault()});
    api.call('monitor.start',{wire:c.id,kind:kind,lanes:m.lanes}).catch(function(e){say(e.message)});
    say((kind==='midi'?'MIDI':'Audio')+' monitor opened in a new window');
    if(!monRun){monRun=true;requestAnimationFrame(monLoop)}
  }
  function purgeMons(){mons.slice().forEach(function(m){if(conns.indexOf(m.c)<0)closeMon(m)})}
  function monLoop(){
    mons.slice().forEach(function(m){
      if(conns.indexOf(m.c)<0){closeMon(m);return}
      var t=monTitle(m);if(t!==m.title){m.title=t;m.el.querySelector('.mt').textContent=t;m.el.setAttribute('aria-label',t)}
      var off=isOff(m.c);
      if(m.kind==='midi')m.st.textContent=off?'Wire disabled: no events':(m.paused?'Paused':'Streaming')+' · '+m.count+' events';
      else{m.st.textContent=off?'Wire disabled: silence':(m.lanes===2?'Stereo':'Mono');drawAudio(m,off)}
    });
    if(mons.length)requestAnimationFrame(monLoop);else monRun=false;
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
  function drawAudio(m,off){
    var cv=m.cv,ctx=cv.getContext&&cv.getContext('2d');if(!ctx)return;
    var dpr=window.devicePixelRatio||1,w=cv.clientWidth,h=cv.clientHeight;if(!w||!h)return;
    if(cv.width!==Math.round(w*dpr)||cv.height!==Math.round(h*dpr)){cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr)}
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    var ax=18,top=4,lh=(h-ax-top)/m.lanes,left=34,pw=w-left-6;
    ctx.font='10px monospace';ctx.textBaseline='middle';
    ctx.strokeStyle='#232832';ctx.fillStyle='#8d95a3';ctx.lineWidth=1;
    for(var s=0;s<=10;s+=1){var gx=left+pw*(1-s/10);ctx.beginPath();ctx.moveTo(Math.round(gx)+.5,top);ctx.lineTo(Math.round(gx)+.5,h-ax);ctx.stroke();
      if(s%2===0){ctx.textAlign=s===10?'left':s===0?'right':'center';ctx.fillText(s===0?'now':'-'+s+'s',gx,h-ax/2)}}
    for(var L=0;L<m.lanes;L++){
      var y0=top+L*lh,mid=y0+lh/2,amp=lh/2-4;
      ctx.strokeStyle='#232832';ctx.beginPath();ctx.moveTo(left,Math.round(mid)+.5);ctx.lineTo(left+pw,Math.round(mid)+.5);ctx.stroke();
      ctx.fillStyle='#8d95a3';ctx.textAlign='right';ctx.fillText(m.lanes===2?chName(m.c.a,m.c.pa[L]):'Mono',left-6,mid);
      ctx.fillStyle='#f0a73a';
      for(var x=0;x<pw;x++){var a=Math.floor(x/pw*m.N),b=Math.max(a+1,Math.floor((x+1)/pw*m.N)),lo=0,hi=0;
        for(var q=a;q<b;q++){var ix=(m.head+q)%m.N;if(m.mx[L][ix]>hi)hi=m.mx[L][ix];if(m.mn[L][ix]<lo)lo=m.mn[L][ix]}
        var yh=mid-Math.min(1,hi)*amp,yl=mid-Math.max(-1,lo)*amp;ctx.fillRect(left+x,yh,1,Math.max(1,yl-yh))}
    }
    if(off){ctx.fillStyle='#e7e9eec0';ctx.textAlign='center';ctx.font='12px sans-serif';ctx.fillText('Wire disabled',left+pw/2,top+(h-ax-top)/2-16)}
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
  var scanUi=null,scanning=false;
  function allScanPaths(cb){
    api.call('scan.defaultPaths').then(function(d){
      var gone=settings.removedDefaults||[],all=d.vst3.map(function(x){return {path:x,format:'vst3'}}).concat(d.clap.map(function(x){return {path:x,format:'clap'}}));
      cb({defaults:all.filter(function(x){return gone.indexOf(x.path)<0}),extra:(settings.scanPaths||[]).slice()});
    });
  }
  function startScan(force){
    if(scanning)return;
    scanning=true;
    allScanPaths(function(p){
      api.call('scan.start',{paths:p.defaults.map(function(x){return x.path}).concat(p.extra),force:!!force}).catch(function(e){scanning=false;say(e.message);if(scanUi)scanUi.status(e.message)});
    });
    say('Scanning for plugins...');
  }
  api.on(function(name,p){
    if(name==='scan.progress'){
      var t=p.total?Math.round(p.done/p.total*100):0;
      say('Scanning plugins: '+p.done+' of '+p.total);
      if(scanUi)scanUi.progress(t,p.done+' of '+p.total+(p.current?'  '+baseName(p.current):''));
    }else if(name==='scan.done'){
      scanning=false;scanData={plugins:p.plugins,failed:p.failed};list();
      say('Scan finished: '+p.plugins.length+' plugins'+(p.failed.length?', '+p.failed.length+' files failed':''));
      settings.scanned=true;saveSettings();
      if(scanUi)scanUi.done();
    }
  });
  function openScan(){
    var d=dialog('Scan for plugins',640,'<div class="scanlist" id="scpaths"></div><div class="sc-def"><button class="btn" id="scadd">Add folder...</button><select id="scdef" aria-label="Default paths"><option value="">Add default paths...</option><option value="vst3">VST3 folders</option><option value="clap">CLAP folders</option><option value="all">All formats</option></select></div><label style="display:flex;gap:8px;align-items:center;font-size:13px;margin:6px 0"><input type="checkbox" id="scforce"> Rescan every file (otherwise unchanged files are skipped)</label><div class="bar" style="margin-top:10px"><b id="scbar"></b></div><p class="mute mono" id="sctxt" style="font-size:11.5px;min-height:18px;margin:6px 0 0"></p><div id="scres"></div>',[{label:'Close'},{label:'Scan',primary:true,id:'scan',action:function(){startScan($('scforce').checked)}}]);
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
        var want=(which==='all'?df.vst3.concat(df.clap):df[which]),gone=settings.removedDefaults||[],back=want.filter(function(x){return gone.indexOf(x)>-1});
        settings.removedDefaults=gone.filter(function(x){return want.indexOf(x)<0});saveSettings();
        d.status(back.length?'Added '+back.length+' default folder'+(back.length===1?'':'s')+'.':'Those default folders are already in the list.');paths();
      });
    });
    if(scanning)d.progress(0,'Scanning...');
  }
  $('scanBtn').addEventListener('click',openScan);

  // audio and MIDI settings
  function saveSettings(){return host.setSettings(settings)}
  function updateAudioPill(){
    var p=$('audtxt'),dot=$('audpill').querySelector('.dot');
    if(!audioState.running){p.textContent='Audio stopped';dot.style.background='var(--mute)';return}
    p.textContent=String(audioState.api||'').toUpperCase()+' · '+audioState.device+' · '+(audioState.sampleRate/1000)+' kHz · '+audioState.bufferSize+' smp · '+(audioState.bufferSize/audioState.sampleRate*1000).toFixed(1)+' ms';
    dot.style.background='var(--ok)';
  }
  $('audpill').addEventListener('click',function(){openSettings()});
  function applyAudio(cfg){
    return api.call('audio.start',cfg).then(function(st){audioState=st;updateAudioPill();ensureIo();settings.audio=cfg;saveSettings();
      return api.call('graph.set',JSON.parse(lastGraph||'{"wires":[]}')).then(function(){return st})});
  }
  function driverNote(){
    var t=engineInfo.platform==='windows'?'ASIO gives the lowest latency (choose your audio interface ASIO driver) but the driver is used by one program at a time. WASAPI shares the device with other programs and has more delay; use a larger buffer if you hear crackles. With ASIO the driver may change the buffer size: the toolbar shows the size in use.'
      :engineInfo.platform==='macos'?'CoreAudio shares your audio devices with other programs. A smaller buffer means less delay but a greater chance of crackles.'
      :'Pulse (PulseAudio and PipeWire) shares the sound card with other programs. ALSA talks to the hardware directly and only works if nothing else is using the device. JACK (listed while a JACK server is running) uses the sample rate and buffer size of the JACK server. A smaller buffer means less delay but a greater chance of crackles.';
    return '<p class="mute" style="font-size:11.5px">'+t+'</p>';
  }
  function openSettings(){
    Promise.all([api.call('audio.devices'),api.call('midi.inputs'),api.call('midi.outputs')]).then(function(r){
      var apis=r[0],midi=r[1],midiO=r[2],cur=Object.assign({},settings.audio||{});
      if(audioState.running){cur.api=audioState.api;cur.device=audioState.device;cur.sampleRate=audioState.sampleRate;cur.bufferSize=audioState.bufferSize}
      var d=dialog('Audio and MIDI settings',560,'<h3>Audio</h3><div class="row"><label for="sapi">Driver</label><select id="sapi"></select></div><div class="row"><label for="sdev">Device</label><select id="sdev"></select></div><div class="row"><label for="ssr">Sample rate</label><select id="ssr"></select></div><div class="row"><label for="sbuf">Buffer size</label><select id="sbuf"></select></div><div class="row"><label>Input</label><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="suse"> Use this device\'s inputs</label></div><p class="mute mono" id="slat" style="font-size:11.5px"></p>'+driverNote()+'<h3 style="margin-top:14px">MIDI inputs</h3><div id="smidi"></div><h3 style="margin-top:14px">MIDI outputs</h3><div id="smidio"></div><p class="mute" style="font-size:11.5px">Each enabled device appears as a node on the canvas.</p><p class="status-warn" id="serr" style="min-height:18px"></p>',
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
      $('smidi').innerHTML=midi.length?midi.map(function(m,i){return '<label style="display:flex;gap:8px;align-items:center;font-size:13px;margin:4px 0"><input type="checkbox" data-mi="'+i+'"'+(DEVS.indexOf(m.name)>-1?' checked':'')+'> '+escapeHtml(m.name)+'</label>'}).join(''):'<p class="mute" style="font-size:12px">No MIDI input devices found.</p>';
      $('smidio').innerHTML=midiO.length?midiO.map(function(m,i){return '<label style="display:flex;gap:8px;align-items:center;font-size:13px;margin:4px 0"><input type="checkbox" data-mo="'+i+'"'+(DEVS_OUT.indexOf(m.name)>-1?' checked':'')+'> '+escapeHtml(m.name)+'</label>'}).join(''):'<p class="mute" style="font-size:12px">No MIDI output devices found.</p>';
      function apply(dd){
        $('serr').textContent='';
        var cfg={api:sapi.value,device:sdev.value,sampleRate:+ssr.value,bufferSize:+sbuf.value,useInput:suse.checked};
        var names=[].slice.call(dd.el.querySelectorAll('[data-mi]')).filter(function(c){return c.checked}).map(function(c){return midi[+c.dataset.mi].name});
        var namesO=[].slice.call(dd.el.querySelectorAll('[data-mo]')).filter(function(c){return c.checked}).map(function(c){return midiO[+c.dataset.mo].name});
        applyAudio(cfg).then(function(){return setMidi(names)}).then(function(){return setMidiOut(namesO)}).then(function(){say('Audio and MIDI settings applied');dd.close()}).catch(function(e){$('serr').textContent=e.message});
      }
    });
  }
  function setMidiOut(names){
    return api.call('midi.setOutputs',{names:names}).then(function(){DEVS_OUT=names;settings.midiOutputs=names;saveSettings();ensureIo()});
  }
  function setMidi(names){
    return api.call('midi.setInputs',{names:names}).then(function(){DEVS=names;settings.midiInputs=names;saveSettings();ensureIo();pushBindings()});
  }

  // ---------- device nodes (audio in/out, MIDI inputs) ----------
  function setIo(id,want,make){
    var n=byId(id);
    if(!want){if(n)removeNodeUi(n);return}
    var o=make();
    if(!n){o.id=id;newNode(o);return}
    if(n.ins.length!==o.ins.length||n.outs.length!==o.outs.length){
      n.ins=o.ins;n.outs=o.outs;n.t=o.t;
      conns=conns.filter(function(c){return (c.a!==id||c.pa.every(function(p){return n.outs.some(function(q){return q.id===p})}))&&(c.b!==id||c.pb.every(function(p){return n.ins.some(function(q){return q.id===p})}))});
      renderNode(n);
    }
  }
  function ioNames(prefix,count){var l=[];for(var i=1;i<=count;i++)l.push(prefix+i);return l}
  function ensureIo(){
    var before=nodes.length;
    setIo('ain',audioState.running&&audioState.inputs>0,function(){return {eid:'audio-in',t:'Audio input',io:1,x:30,y:40,ins:[],outs:ch('o',ioNames('In ',audioState.inputs),'audio')}});
    setIo('aout',audioState.running,function(){return {eid:'audio-out',t:'Main out',io:1,x:Math.max(700,Math.round($('canvas').clientWidth/zoom-230)),y:60,ins:ch('i',ioNames('Out ',audioState.outputs),'audio'),outs:[]}});
    DEVS.forEach(function(name,i){setIo('midi:'+name,true,function(){return {eid:'midi:'+name,t:'MIDI: '+name,io:1,x:30,y:260+i*90,ins:[],outs:[{id:'m0',label:'MIDI',type:'midi',on:true}]}})});
    nodes.filter(function(n){return n.id.indexOf('midi:')===0&&DEVS.indexOf(n.id.slice(5))<0}).forEach(removeNodeUi);
    DEVS_OUT.forEach(function(name,i){setIo('midiout:'+name,true,function(){return {eid:'midiout:'+name,t:'MIDI out: '+name,io:1,x:Math.max(700,Math.round($('canvas').clientWidth/zoom-230)),y:260+i*90,ins:[{id:'m0',label:'MIDI',type:'midi',on:true}],outs:[]}})});
    nodes.filter(function(n){return n.id.indexOf('midiout:')===0&&DEVS_OUT.indexOf(n.id.slice(8))<0}).forEach(removeNodeUi);
    if(nodes.length!==before){selWire=selWire&&wireById(selWire)?selWire:null}
    drawWires();
  }

  // ---------- plugin list ----------
  var filt='all',query='',ptab='type',favOnly=false;
  function favKey(p){return p.format+'|'+(p.uid||p.path)}
  function isFav(p){return (settings.favourites||[]).indexOf(favKey(p))>-1}
  function toggleFav(p){var f=settings.favourites=settings.favourites||[],k=favKey(p),i=f.indexOf(k);if(i<0)f.push(k);else f.splice(i,1);saveSettings();list()}
  function dirOf(p){var bs=String.fromCharCode(92),s=String(p.path||'');while(s.length>1&&(s.slice(-1)==='/'||s.slice(-1)===bs))s=s.slice(0,-1);var i=Math.max(s.lastIndexOf(bs),s.lastIndexOf('/'));return i>0?s.slice(0,i):s}
  // Which group a plugin goes under, for each tab.
  var GROUPERS={
    type:function(p){return p.kind==='Effect'?'Effects':'Instruments'},
    developer:function(p){return (p.vendor||'').trim()||'Unknown developer'},
    folder:function(p){return dirOf(p)||'Unknown folder'}
  };
  function syncPane(){
    $('favonly').checked=favOnly;
    document.querySelectorAll('#ptabs button').forEach(function(b){b.setAttribute('aria-selected',b.dataset.t===ptab?'true':'false')});
  }
  function list(){
    var ul=$('plist');ul.innerHTML='';
    var groups={},names=[];
    scanData.plugins.forEach(function(p,i){
      if(filt!=='all'&&p.format!==filt)return;
      if(query&&(p.name+' '+p.vendor).toLowerCase().indexOf(query)<0)return;
      if(favOnly&&!isFav(p))return;
      var g=GROUPERS[ptab](p);
      if(!groups[g]){groups[g]=[];names.push(g)}
      groups[g].push({p:p,i:i});
    });
    if(ptab==='type')names.sort(function(a,b){return a==='Instruments'?-1:b==='Instruments'?1:0});
    else names.sort(function(a,b){return /^Unknown /.test(a)-/^Unknown /.test(b)||a.toLowerCase().localeCompare(b.toLowerCase())});
    names.forEach(function(g){
      var items=groups[g];
      items.sort(function(a,b){return a.p.name.localeCompare(b.p.name)});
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
        var li=document.createElement('li');li.draggable=true;li.title=x.p.name+(x.p.vendor?' — '+x.p.vendor:'')+'\n'+x.p.path;
        li.innerHTML='<button type="button" class="star" draggable="false"></button><span class="nm"></span><span class="tag f-'+x.p.format+'"></span>';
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
    if(!ul.children.length){var e=document.createElement('li');e.className='grp noop';e.textContent=favOnly&&!(settings.favourites||[]).length?'No favourites yet. Click a star next to a plugin.':scanData.plugins.length?'No plugins match':'No plugins yet. Scan for plugins.';ul.appendChild(e)}
  }
  $('q').addEventListener('input',function(e){query=e.target.value.toLowerCase();list()});
  $('favonly').addEventListener('change',function(e){favOnly=e.target.checked;settings.favOnly=favOnly;saveSettings();list()});
  $('ptabs').addEventListener('click',function(e){
    var b=e.target.closest('button');if(!b)return;ptab=b.dataset.t;settings.pluginTab=ptab;saveSettings();syncPane();list();
  });
  $('chips').addEventListener('click',function(e){
    var c=e.target.closest('.chip');if(!c)return;filt=c.dataset.f;
    document.querySelectorAll('#chips .chip').forEach(function(x){x.classList.toggle('on',x===c)});list();
  });
  var cvEl=$('canvas');
  cvEl.addEventListener('dragover',function(e){if(e.dataTransfer.types.indexOf('text/plain')>-1){e.preventDefault();e.dataTransfer.dropEffect='copy'}});
  cvEl.addEventListener('drop',function(e){
    var i=+e.dataTransfer.getData('text/plain'),p=scanData.plugins[i];if(!p)return;e.preventDefault();
    var r=stage.getBoundingClientRect();
    addPlugin(p,Math.max(0,Math.round((e.clientX-r.left)/zoom-80)),Math.max(0,Math.round((e.clientY-r.top)/zoom-20))).then(function(n){if(n){selNode=n.id;selWire=null;inspect();drawWires()}});
  });

  // ---------- project files ----------
  function plain(o){return JSON.parse(JSON.stringify(o,function(k,v){return k==='_prev'?undefined:v}))}
  function cleanLearn(l){var o={};Object.keys(l||{}).forEach(function(k){if(l[k]&&!l[k].w)o[k]=l[k]});return o}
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
        engine:{audio:settings.audio||null,midiInputs:DEVS,midiOutputs:DEVS_OUT},tempo:T.bpm,
        view:{zoom:zoom,scrollLeft:cs.scrollLeft,scrollTop:cs.scrollTop},learn:cleanLearn(G.learn),
        nodes:ns,connections:conns.map(function(c){var o={id:c.id,a:c.a,pa:c.pa,b:c.b,pb:c.pb,type:c.type,en:c.en,learn:cleanLearn(c.learn)};if(c.filter)o.filter=c.filter;return o})});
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
    return confirmDiscard().then(function(ok){if(!ok)return;project.loading=true;clearProject();project.path=null;project.dirty=false;updateTitle();project.loading=false;inspect();drawWires();say('New project')});
  }
  function loadProject(obj,path){
    project.loading=true;clearProject();
    var saved=obj.nodes||[];
    var names=(obj.engine&&obj.engine.midiInputs)||[];
    return api.call('midi.inputs').then(function(avail){
      var have=avail.map(function(a){return a.name});
      return setMidi(names.filter(function(n){return have.indexOf(n)>-1}));
    }).then(function(){
      var namesO=(obj.engine&&obj.engine.midiOutputs)||[];
      return api.call('midi.outputs').then(function(avail){
        var have=avail.map(function(a){return a.name});
        return setMidiOut(namesO.filter(function(n){return have.indexOf(n)>-1}));
      });
    }).then(function(){
      var chain=Promise.resolve();
      saved.filter(function(n){return n.kind==='plugin'}).forEach(function(s){
        chain=chain.then(function(){return addPlugin({format:s.format,path:s.path,uid:s.uid,name:s.title},s.x,s.y,s)});
      });
      return chain;
    }).then(function(){
      saved.filter(function(n){return n.kind!=='plugin'}).forEach(function(s){var n=byId(s.id);if(n){n.x=s.x;n.y=s.y;n.learn=s.learn||{}}});
      nodes.forEach(function(n){if(els[n.id]){els[n.id].style.left=n.x+'px';els[n.id].style.top=n.y+'px'}});
      (obj.connections||[]).forEach(function(c){
        if(!byId(c.a)||!byId(c.b))return;
        var an=byId(c.a);
        if(c.type==='midi'&&an&&!an.io&&an.outs.some(function(q){return q.id==='mo0'}))c.pa=c.pa.map(function(p){return p==='m0'?'mo0':p});  // projects saved before the MIDI output had its own id
        var w={id:c.id,a:c.a,pa:c.pa,b:c.b,pb:c.pb,type:c.type,en:c.en!==false,learn:c.learn||{}};if(c.type==='midi')w.filter=Object.assign(dflt(),c.filter||{});
        conns.push(w);cid=Math.max(cid,c.id+1);
      });
      G.learn=obj.learn||{};
      T.bpm=obj.tempo||120;syncT();api.call('transport.tempo',{bpm:T.bpm}).catch(function(){});
      var cs=$('canvas');
      if(obj.view){zoom=obj.view.zoom||1;if(window.phFit)window.phFit();cs.scrollLeft=obj.view.scrollLeft||0;cs.scrollTop=obj.view.scrollTop||0}
      addRecent(path);
      project.path=path;project.dirty=false;project.loading=false;updateTitle();setTimeout(function(){project.dirty=false;updateTitle()},300);
      selNode='';multi=[];selWire=null;lastGraph='';pushBindings();inspect();drawWires();
      var missing=nodes.filter(function(n){return n.missing}).length;
      say('Opened '+baseName(path)+(missing?' ('+missing+' plugin'+(missing>1?'s':'')+' could not be loaded)':''));
    }).catch(function(e){project.loading=false;say('Could not open the project: '+e.message)});
  }
  // the last two projects that were loaded, newest first (kept in the app settings)
  function addRecent(p){if(!p)return;var r=(settings.recent||[]).filter(function(x){return x!==p});r.unshift(p);settings.recent=r.slice(0,2);saveSettings()}
  function openRecent(p){
    return confirmDiscard().then(function(ok){
      if(!ok)return;
      return host.openProjectPath(p).then(function(f){
        var obj;
        try{obj=JSON.parse(f.text)}catch(e){say('That file is not a Rigorous project');return}
        if(obj.format!=='rigorous-project'&&obj.format!=='pluginhost-project'){say('That file is not a Rigorous project');return}
        return loadProject(obj,f.path);
      },function(){settings.recent=(settings.recent||[]).filter(function(x){return x!==p});saveSettings();say('Could not open '+baseName(p)+': the file is not there any more')});
    });
  }
  function openProject(){
    return confirmDiscard().then(function(ok){
      if(!ok)return;
      return host.openProject().then(function(f){
        if(!f)return;var obj;
        try{obj=JSON.parse(f.text)}catch(e){say('That file is not a Rigorous project');return}
        if(obj.format!=='rigorous-project'&&obj.format!=='pluginhost-project'){say('That file is not a Rigorous project');return}
        return loadProject(obj,f.path);
      });
    });
  }

  // ---------- menus and toolbar ----------
  var MENUS=[
    {label:'File',items:[{t:'New project',k:'new',kbd:'Ctrl+N'},{t:'Open...',k:'open',kbd:'Ctrl+O'},{t:'Save',k:'save',kbd:'Ctrl+S'},{t:'Save as...',k:'saveas',kbd:'Ctrl+Shift+S'},{sep:1},{t:'Recent files',recent:1},{sep:1},{t:'Exit',k:'exit'}]},
    {label:'View',items:[{t:'Auto layout',k:'autolayout'},{t:'Zoom to fit',k:'zoomfit'}]},
    {label:'Engine',items:[{t:'Audio and MIDI settings...',k:'settings'},{t:'Scan for plugins...',k:'scan'},{sep:1},{t:'Close all plugin windows',k:'closeall'},{t:'Panic (all notes off)',k:'panic'}]},
    {label:'Help',items:[{t:'About Rigorous',k:'about'},{t:'Where is the engine log?',k:'log'}]}];
  function runCmd(k){
    if(k==='new')newProject();else if(k==='open')openProject();else if(k==='save')doSave(false);else if(k==='saveas')doSave(true);
    else if(k==='exit')window.close();else if(k==='autolayout')autoLayout();else if(k==='zoomfit'){if(window.phFitAll)window.phFitAll()}
    else if(k==='settings')openSettings();else if(k==='scan')openScan();else if(k==='closeall')closeAllGuis();
    else if(k==='panic'){api.call('engine.panic').then(function(){say('All notes off sent to every plugin')}).catch(function(e){say(e.message)})}
    else if(k==='about')aboutDlg();else if(k==='log')host.logPath().then(function(p){dialog('Engine log',560,'<p style="margin-top:0">The engine writes its log here (useful when reporting a problem):</p><p class="mono" style="word-break:break-all">'+escapeHtml(p)+'</p>',[{label:'Close'}])});
  }
  function aboutDlg(){
    host.version().then(function(v){dialog('About Rigorous',520,'<h2 style="margin:0 0 6px">Rigorous '+escapeHtml(v)+'</h2><p>A patch canvas for VST3 and CLAP plugins. Wire audio and MIDI between plugins and your audio interface, and save the whole setup as a file.</p><p class="mute" style="font-size:12px">Free software under the GNU GPL v3 or later. Uses the Steinberg VST3 SDK (MIT), the CLAP headers (MIT), RtAudio and RtMidi (MIT-style), nlohmann/json (MIT) and Electron (MIT). VST is a trademark of Steinberg Media Technologies GmbH. CLAP is a trademark of u-he and Bitwig.</p>',[{label:'Close',primary:true}])});
  }
  (function(){
    var bar=$('menubar'),open=null;
    MENUS.forEach(function(m,mi){
      var w=document.createElement('span');w.className='mwrap';
      w.innerHTML='<span class="mtop" role="menuitem" tabindex="0" aria-haspopup="true" aria-expanded="false"></span><div class="menu dd" role="menu" hidden></div>';
      var top=w.querySelector('.mtop'),dd=w.querySelector('.dd');top.textContent=m.label;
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
      top.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '||e.key==='ArrowDown'){e.preventDefault();show()}});
      bar.appendChild(w);
    });
    function close(){if(open){open.dd.hidden=true;open.top.setAttribute('aria-expanded','false');open=null}}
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
  host.onMenu(function(name){if(name==='save-and-quit')doSave(false).then(function(ok){if(ok)host.quit()})});
  api.on(function(name,p){if(name==='engine.exit'){audioState={running:false,inputs:0,outputs:0};updateAudioPill();say('The audio engine stopped unexpectedly (see Help > Where is the engine log?)')}});

  // ---------- start up ----------
  function boot(){
    say('Starting the audio engine...');
    api.ready().then(function(){return host.getSettings()}).then(function(s){
      settings=s||{};ptab=GROUPERS[settings.pluginTab]?settings.pluginTab:'type';favOnly=!!settings.favOnly;syncPane();
      return api.call('engine.info').then(function(i){engineInfo=i}).then(function(){return api.call('scan.list')});
    }).then(function(d){
      scanData=d;list();
      var cfg=settings.audio||{sampleRate:48000,bufferSize:512,useInput:true};
      return api.call('audio.start',cfg).then(function(st){audioState=st;updateAudioPill();settings.audio=cfg}).catch(function(e){say('Audio could not start: '+e.message);openSettings()});
    }).then(function(){
      return api.call('midi.inputs').then(function(avail){
        var have=avail.map(function(a){return a.name}),want=(settings.midiInputs||[]).filter(function(n){return have.indexOf(n)>-1});
        return setMidi(want);
      });
    }).then(function(){
      return api.call('midi.outputs').then(function(avail){
        var have=avail.map(function(a){return a.name});
        return setMidiOut((settings.midiOutputs||[]).filter(function(n){return have.indexOf(n)>-1}));
      });
    }).then(function(){
      ensureIo();project.dirty=false;updateTitle();inspect();drawWires();setTimeout(function(){project.dirty=false;updateTitle()},300);
      if(!scanData.plugins.length&&!settings.scanned){openScan();startScan(false)}
      else say('Ready. '+scanData.plugins.length+' plugins known.'+(engineInfo.pluginWindows?'':' Plugin windows are not available on this system yet: use the parameter list in the side panel.'));
    }).catch(function(e){say('Start-up problem: '+e.message)});
  }
  window.__rigorous={serialize:serialize,loadProject:loadProject,counts:function(){return {nodes:nodes.length,conns:conns.length,missing:nodes.filter(function(n){return n.missing}).length}}};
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
    var layer={};function LY(i,st){if(layer[i]!==undefined)return layer[i];if(st[i])return 0;st[i]=1;var v=0;preds[i].forEach(function(p){v=Math.max(v,LY(p,st)+1)});st[i]=0;layer[i]=v;return v}
    ids.forEach(function(i){LY(i,{})});
    var maxL=0;ids.forEach(function(i){maxL=Math.max(maxL,layer[i])});
    nodes.forEach(function(n){if(n.io&&!n.outs.length&&preds[n.id].length)layer[n.id]=maxL});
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
    // 4. coordinates: columns left to right with room for wires; rows stacked with room around every plugin
    var GX=110,GY=46,GD=22,M=50,x=M,cy={};
    layers.forEach(function(L){var w=0;L.forEach(function(v){w=Math.max(w,V[v].w)});L.x=x;x+=w+GX});
    function gap(a,b){return(V[a].dummy||V[b].dummy)?GD:GY}
    function place(L,want){var prev=null;L.forEach(function(v){var t=want[v]!==undefined?want[v]-V[v].h/2:M;
      if(prev!==null){var minT=cy[prev]+V[prev].h/2+gap(prev,v);if(t<minT)t=minT}else if(t<M)t=M;cy[v]=t+V[v].h/2;prev=v})}
    layers.forEach(function(L){place(L,{})});
    for(var r=0;r<6;r++){
      for(var l=1;l<=maxL;l++){var w={};layers[l].forEach(function(v){var u=V[v].up;if(u.length)w[v]=u.reduce(function(s,q){return s+cy[q]},0)/u.length});place(layers[l],w)}
      for(var l=maxL-1;l>=0;l--){var w2={};layers[l].forEach(function(v){var d=V[v].down;if(d.length)w2[v]=d.reduce(function(s,q){return s+cy[q]},0)/d.length});place(layers[l],w2)}
    }
    var miny=1e9;layers.forEach(function(L){L.forEach(function(v){if(!V[v].dummy)miny=Math.min(miny,cy[v]-V[v].h/2)})});
    nodes.forEach(function(n){n.x=Math.round(layers[layer[n.id]].x);n.y=Math.round(cy[n.id]-sz[n.id].h/2-miny+M)});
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
