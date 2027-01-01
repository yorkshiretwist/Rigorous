// Works out the tags of a plugin (Reverb, Amp, Synth...) from what the plugin says it is, the list of known plugins, its name, and
// what the user added or removed. No DOM code here, so that it can be tested by itself (tests/unit/tags.test.js).
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(function () { return require('./known-plugins.js'); });
  else root.PluginTags = make(function () { return root.KNOWN_PLUGINS || []; });
})(typeof self === 'object' ? self : this, function (knownList) {
  'use strict';

  var STANDARD = ['Amp', 'Analyzer', 'Channel strip', 'Chorus', 'Compressor', 'Delay', 'Distortion', 'Drums', 'Dynamics', 'EQ', 'Filter', 'Gate',
    'Guitar', 'Instrument', 'Limiter', 'Mastering', 'Modulation', 'Multi-effect', 'Piano', 'Pitch', 'Restoration', 'Reverb', 'Sampler', 'Spatial',
    'Synth', 'Utility', 'Vocal'];

  // a specific tag brings its general one
  var GENERAL = { Compressor: 'Dynamics', Limiter: 'Dynamics', Gate: 'Dynamics', Chorus: 'Modulation' };

  // ---- the words plugins (and REAPER) use for themselves
  // Written as squash() leaves them: small letters and digits only. Left out on purpose: words that say nothing about the use of a
  // plugin (fx, stereo, surround, external...) and those with no fitting tag (granular, glitch, strings...).
  var WORDS = {
    Amp: 'ampsimulator ampsim',
    Analyzer: 'analyzer analyser analysis tuner',
    'Channel strip': 'channelstrip',
    Chorus: 'chorus',
    Compressor: 'compressor compression',
    Delay: 'delay echo',
    Distortion: 'distortion waveshaper saturation',
    Drums: 'drum drums drummachine percussion',
    Dynamics: 'dynamics transientshaper deesser',
    EQ: 'eq equalizer parameq multieq',
    Filter: 'filter allpass bandpass comb highpass lowpass',
    Gate: 'gate expander',
    Guitar: 'guitar',
    Instrument: 'instrument',
    Limiter: 'limiter',
    Mastering: 'mastering',
    Modulation: 'modulation modulator flanger phaser tremolo frequencyshifter',
    'Multi-effect': 'multieffect multieffects multifx',
    Piano: 'piano',
    Pitch: 'pitch pitchshift pitchshifter pitchcorrection',
    Restoration: 'restoration',
    Reverb: 'reverb',
    Sampler: 'sampler',
    Spatial: 'spatial panner',
    Synth: 'synth synthesizer',
    // LV2's "AmplifierPlugin" is a volume control, not a guitar amp
    Utility: 'utility tools mixer mixing generator amplifier',
    Vocal: 'vocal vocals'
  };
  var BY_WORD = new Map();
  Object.keys(WORDS).forEach(function (t) { WORDS[t].split(' ').forEach(function (w) { BY_WORD.set(w, t); }); });

  // ---- comparing names
  function fold(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function squash(s) { return fold(s).replace(/[^a-z0-9]+/g, ''); }

  // The name without what differs between builds of one plugin: "Chorus 4 (Stereo)" and "Chorus v5 x64" are both "Chorus". A number of
  // three digits or more is a model ("API 2500") and stays.
  function baseName(name) {
    var s = String(name || '').replace(/\([^()]*\)|\[[^\[\]]*\]/g, ' ').trim(), before;
    do {
      before = s;
      s = s.replace(/\s+(mono\/stereo|mono|stereo|dual|m\/s|surround|vst3?|clap|lv2|x64|64[- ]?bit|v\d+[\d.]*|\d{1,2}|\d+\.[\d.]+)$/i, '').trim();
    } while (s !== before);
    return s;
  }

  var COMPANY = /^(llc|inc|ltd|limited|gmbh|ug|ag|ab|bv|oy|sarl|sas|srl|corp|corporation|co|company|the)$/;
  function vendorWords(v) {
    return fold(v).replace(/['’.]/g, '').split(/[^a-z0-9]+/).filter(function (w) { return w && !COMPANY.test(w); });
  }
  // "Valhalla DSP, LLC" is "Valhalla DSP", and "Waves Audio" is "Waves"; an empty developer is nobody's.
  function sameVendor(a, b) {
    var x = vendorWords(a), y = vendorWords(b);
    if (!x.length || !y.length) return false;
    if (x.join('') === y.join('')) return true;
    var n = Math.min(x.length, y.length);
    return x.slice(0, n).join(' ') === y.slice(0, n).join(' ');
  }

  // splits "NeuralAmpModeler", "UFX-DELAY" and "bx_console" into words
  function words(name) {
    return String(name || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
      .split(/[^A-Za-z0-9\u00c0-\u024f]+/).filter(Boolean).map(fold);
  }

  // ---- the sources
  // "Dynamics - Multiband" (Waves) counts as "Dynamics"
  function fromCats(cats) {
    var out = [];
    (cats || []).forEach(function (c) {
      var w = squash(String(c).split(' - ')[0]), t = BY_WORD.get(w) || BY_WORD.get(w.replace(/plugin$/, ''));
      if (t) out.push(t);
    });
    return out;
  }

  // name key -> the known plugins with that name
  var known = null;
  function knownIndex() {
    if (known) return known;
    known = new Map();
    knownList().forEach(function (v) {
      Object.keys(v.tags).forEach(function (tags) {
        v.tags[tags].split('; ').forEach(function (name) {
          // Without the right developer, only a name of several words is taken as proof: "Spark" or "Morph" could be anyone's.
          var e = { vendor: v.vendor, tags: tags.split(', '), sure: !v.strict && words(name).length > 1 && squash(name).length >= 8 };
          new Set([squash(name), squash(baseName(name))]).forEach(function (k) {
            if (!k) return;
            if (!known.has(k)) known.set(k, []);
            known.get(k).push(e);
          });
        });
      });
    });
    return known;
  }
  function flat(entries) { return entries.reduce(function (a, e) { return a.concat(e.tags); }, []); }
  function fromKnown(p) {
    if (p.kind === 'Instrument') return [];  // the list has effects only
    var index = knownIndex(), keys = [squash(p.name), squash(baseName(p.name))], v = squash(vendorWords(p.vendor).join(''));
    // many plugins put their developer in front: "FabFilter Pro-Q 3" is listed as "Pro-Q"
    if (v) keys.slice().forEach(function (k) { if (k.length > v.length && k.indexOf(v) === 0) keys.push(k.slice(v.length)); });
    // ... or a product line: "UADx Pure Plate Reverb"
    var rest = String(p.name || '').trim().replace(/^\S+\s+/, '');
    keys.push(squash(rest), squash(baseName(rest)));
    var i, found;
    for (i = 0; i < keys.length; i++) {
      found = (index.get(keys[i]) || []).filter(function (e) { return sameVendor(e.vendor, p.vendor); });
      if (found.length) return flat(found);
    }
    for (i = 0; i < 2; i++) {
      found = (index.get(keys[i]) || []).filter(function (e) { return e.sure; });
      // two developers use the name for different things: no telling which this is
      if (found.length && found.every(function (e) { return e.tags.join() === found[0].tags.join(); })) return found[0].tags.slice();
    }
    return [];
  }

  // Words in a name, tried when nothing else gave a tag, or to be more precise about one that did (see FINER). The first group is about removing something ("Reverb Remover" is not a reverb),
  // so nothing after it counts.
  var REPAIR = / (de ?(noise|click|clip|crackle|hum|verb|reverb)\w*|(noise|reverb|hum|click) (reduc|remov|suppress)\w*) /;
  var EFFECT_NAMES = [
    ['Reverb', /\w*verb|reverb\w*/], ['Delay', /delays?|echo(es)?/], ['Chorus', /chorus/],
    ['Modulation', /flang\w*|phaser|tremolo|vibrato|rotary|leslie|ring ?mod\w*|modulat(or|ion)/],
    ['Compressor', /compress(or|ion)|comp/], ['Limiter', /limiter|maximi[sz]er/], ['Gate', /gate|expander/],
    ['Dynamics', /dynamics|transients?|de ?ess(er)?/], ['EQ', /[pg]?eq\d*|equali[sz]er/], ['Filter', /filter|wah/],
    ['Distortion', /distort\w*|overdrive|drive|fuzz|satura\w*|lo ?fi|bit ?crush\w*|crusher|pre ?amp/],
    ['Amp', /(?<!pre )amps?|amplifier|cab(inet)?s?/], ['Guitar', /guitar/], ['Analyzer', /analy[sz]er|meter|oscilloscope|spectrum|tuner/],
    ['Spatial', /widener|imager|panner|binaural/], ['Pitch', /pitch\w*|harmoni[sz]er|octaver/], ['Channel strip', /channel ?strip|console/],
    ['Mastering', /mastering/], ['Multi-effect', /multi ?(fx|effects?)/], ['Vocal', /vocals?|vocoder|voice/], ['Utility', /utility|gain/]
  ];
  var INSTRUMENT_NAMES = [
    ['Piano', /pianos?/], ['Synth', /synth|synthesi[sz]er/], ['Drums', /drums?|drummer|percussion/], ['Sampler', /sampler/], ['Guitar', /guitars?/],
    ['Vocal', /vocals?|choirs?/]
  ];
  [EFFECT_NAMES, INSTRUMENT_NAMES].forEach(function (list) { list.forEach(function (r) { r[1] = new RegExp('(?<= )(' + r[1].source + ')\\d*(?= )'); }); });
  function fromName(p) {
    var text = ' ' + words(p.name).join(' ') + ' ', inst = p.kind === 'Instrument';
    if (!inst && REPAIR.test(text)) return ['Restoration'];
    return (inst ? INSTRUMENT_NAMES : EFFECT_NAMES).filter(function (r) { return r[1].test(text); }).map(function (r) { return r[0]; });
  }

  // ---- putting it together
  // Tags are the same whatever their capitals; a standard tag is always written our way.
  function same(a, b) { return fold(a).trim() === fold(b).trim(); }
  function standard(tag) {
    var t = String(tag || '').trim().replace(/\s+/g, ' ');
    return STANDARD.find(function (s) { return same(s, t); }) || t;
  }
  function has(list, tag) { return (list || []).some(function (t) { return same(t, tag); }); }
  function put(out, tag) { tag = standard(tag); if (tag && !has(out, tag)) out.push(tag); }

  // Many plugins only say Dynamics or Guitar. A word in the name can then be more precise: "LA-2A Tube Compressor".
  var FINER = { Compressor: 'Dynamics', Limiter: 'Dynamics', Gate: 'Dynamics', Chorus: 'Modulation', Amp: 'Guitar' };

  // The tags Rigorous gives a plugin by itself, before the general ones are added.
  function automatic(p) {
    var out = [];
    fromCats(p.cats).concat(fromKnown(p)).forEach(function (t) { put(out, t); });
    var nothing = !out.some(function (t) { return t !== 'Instrument'; });
    fromName(p).forEach(function (t) { if (nothing || out.indexOf(FINER[t]) >= 0) put(out, t); });
    if (p.kind === 'Instrument') put(out, 'Instrument');
    return out;
  }

  // The tags of a plugin from the scan ({format, uid, name, vendor, kind, cats}), in alphabetical order. entry: what the tag file says
  // about it ({add, imported, remove}), if anything. Taking away Compressor also takes away the Dynamics it brought.
  function tagsFor(p, entry) {
    var e = entry || {}, out = [];
    automatic(p).concat(e.imported || [], e.add || []).forEach(function (t) { if (!has(e.remove, t)) put(out, t); });
    out.slice().forEach(function (t) { var g = GENERAL[t]; if (g && !has(e.remove, g)) put(out, g); });
    return out.sort(function (a, b) { return a.localeCompare(b); });
  }

  // How the tag file names a plugin. Not its path, which differs between computers.
  function idOf(p) { return p.format + '|' + p.uid; }

  // Finds the tag file's entry for a plugin: by ID, or else by name and developer, so that the VST3 and CLAP versions share tags.
  // The exact name counts here, version included: "Pro-Q 3" and "Pro-Q 4" may be tagged differently.
  function nameKey(x) { return squash(x.name) + '|' + vendorWords(x.vendor).join(''); }
  function entryFinder(entries) {
    var ids = new Map(), names = new Map(), key = nameKey;
    (entries || []).forEach(function (e) {
      (e.ids || []).forEach(function (id) { if (!ids.has(id)) ids.set(id, e); });
      if (squash(e.name) && vendorWords(e.vendor).length && !names.has(key(e))) names.set(key(e), e);
    });
    return function (p) { return ids.get(idOf(p)) || names.get(key(p)) || null; };
  }

  // ---- the tag file
  // {format, version, tags: [the user's own tags], plugins: [{name, vendor, ids, add, remove, imported}]}. Nothing here changes the data it is
  // given: a changed copy is returned, so a save that fails leaves things as they were.
  var FORMAT = 'rigorous-plugin-tags', VERSION = 1, LISTS = ['add', 'remove', 'imported'];
  function emptyFile() { return { format: FORMAT, version: VERSION, tags: [], plugins: [] }; }

  // A name the user typed, made fit to be a tag, or '' if it cannot be one.
  function cleanTag(t) {
    t = standard(String(t || '').replace(/[\u0000-\u001f\u007f|]/g, ' ')).slice(0, 40).trim();
    return same(t, 'Untagged') ? '' : t;
  }
  function strings(a) { return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string' && x; }) : []; }

  // {data}, or {error: 'damaged' | 'newer'}. Unknown fields are kept; anything that is not as it should be is left out.
  function parseFile(text) {
    var o;
    try { o = JSON.parse(String(text).replace(/^\ufeff/, '')); } catch (e) { return { error: 'damaged' }; }
    if (!o || o.format !== FORMAT || typeof o.version !== 'number') return { error: 'damaged' };
    if (o.version > VERSION) return { error: 'newer' };
    // one spelling for each tag, or "live rig" and "Live rig" would be two groups
    var spelt = new Map();
    function tags(list) {
      var out = [];
      strings(list).forEach(function (t) {
        t = cleanTag(t);
        if (!t) return;
        var k = fold(t);
        if (!spelt.has(k)) spelt.set(k, t);
        put(out, spelt.get(k));
      });
      return out;
    }
    var own = tags(o.tags);
    var plugins = (Array.isArray(o.plugins) ? o.plugins : []).filter(function (e) { return e && typeof e === 'object'; }).map(function (e) {
      var c = Object.assign({}, e, { name: String(e.name || ''), vendor: String(e.vendor || ''), ids: strings(e.ids) });
      LISTS.forEach(function (l) { var v = tags(e[l]); if (v.length) c[l] = v; else delete c[l]; });
      return c;
    });
    return { data: Object.assign({}, o, { tags: own, plugins: plugins }) };
  }
  function fileText(data) {
    var plugins = data.plugins.slice().sort(function (a, b) { return a.name.localeCompare(b.name) || a.vendor.localeCompare(b.vendor); });
    return JSON.stringify(Object.assign({}, data, { plugins: plugins }), null, 2) + '\n';
  }
  function copy(data) { return JSON.parse(JSON.stringify(data)); }
  function without(list, tag) { return (list || []).filter(function (t) { return !same(t, tag); }); }
  function tidy(data) {
    data.plugins.forEach(function (e) { LISTS.forEach(function (l) { if (e[l] && !e[l].length) delete e[l]; }); });
    data.plugins = data.plugins.filter(function (e) { return e.add || e.remove || e.imported; });
    return data;
  }

  // Every tag there is to choose from: ours, the user's own, and any other the file has.
  function allTags(data) {
    var out = STANDARD.slice();
    data.tags.forEach(function (t) { put(out, t); });
    data.plugins.forEach(function (e) { (e.add || []).concat(e.imported || []).forEach(function (t) { put(out, t); }); });
    return out.sort(function (a, b) { return a.toLowerCase().localeCompare(b.toLowerCase()); });
  }

  // Gives the plugins a tag, or takes it from them.
  function setTag(data, plugins, tag, on) {
    data = copy(data);
    tag = allTags(data).find(function (t) { return same(t, tag); }) || cleanTag(tag);
    if (!tag) return data;
    if (on && !has(STANDARD, tag)) put(data.tags, tag);
    plugins.forEach(function (p) {
      var e = entryFinder(data.plugins)(p), id = idOf(p);
      if (!e) { e = { name: p.name || '', vendor: p.vendor || '', ids: [] }; data.plugins.push(e); }
      if (e.ids.indexOf(id) < 0) e.ids.push(id);
      if (on) {
        e.remove = without(e.remove, tag);
        if (!has(tagsFor(p, e), tag)) e.add = (e.add || []).concat(tag);
      } else {
        e.add = without(e.add, tag);
        if (has(tagsFor(p, e), tag)) e.remove = (e.remove || []).concat(tag);
      }
    });
    return tidy(data);
  }

  // Tags from another program: work is [{p, tags}]. Kept apart from those the user added, so that it stays known where they came from.
  function addImported(data, work) {
    data = copy(data);
    var all = allTags(data), byEntry = entryFinder(data.plugins), fresh = [];
    work.forEach(function (w) {
      var id = idOf(w.p), e = byEntry(w.p) || entryFinder(fresh)(w.p);
      if (!e) { e = { name: w.p.name || '', vendor: w.p.vendor || '', ids: [] }; data.plugins.push(e); fresh.push(e); }
      if (e.ids.indexOf(id) < 0) e.ids.push(id);
      e.imported = e.imported || [];
      w.tags.forEach(function (t) {
        t = all.find(function (x) { return same(x, t); }) || cleanTag(t);
        if (!t) return;
        put(all, t); put(e.imported, t);
        if (!has(STANDARD, t)) put(data.tags, t);
      });
    });
    return tidy(data);
  }

  function addTag(data, tag) { data = copy(data); tag = cleanTag(tag); if (tag && !has(allTags(data), tag)) data.tags.push(tag); return data; }
  // Takes a tag off every plugin, those not installed here included, and out of the list.
  function deleteTag(data, tag) {
    data = copy(data);
    data.tags = without(data.tags, tag);
    data.plugins.forEach(function (e) { LISTS.forEach(function (l) { if (e[l]) e[l] = without(e[l], tag); }); });
    return tidy(data);
  }
  // Gives a tag another name. If there is a tag with that name already, the two become one.
  function renameTag(data, tag, to) {
    var there = allTags(data).find(function (t) { return same(t, to) && !same(t, tag); });
    to = there || cleanTag(to);
    if (!to) return data;
    data = copy(data);
    data.tags = without(data.tags, tag);
    if (!has(STANDARD, to)) put(data.tags, to);
    data.plugins.forEach(function (e) {
      // taken off this plugin: that says nothing about the other tag, so the old one is simply forgotten here
      var off = there && has(e.remove, tag);
      if (!off && (has(e.add, tag) || has(e.imported, tag)) && !has(e.remove, tag)) e.remove = without(e.remove, to);
      LISTS.forEach(function (l) {
        if (!has(e[l], tag)) return;
        e[l] = without(e[l], tag);
        if (!off) put(e[l], to);
      });
    });
    return tidy(data);
  }

  // Both sets of tags in one. Where they disagree about a tag of a plugin, the second wins.
  function merge(data, more) {
    data = copy(data); more = copy(more);
    more.tags.forEach(function (t) { put(data.tags, t); });
    more.plugins.forEach(function (m) {
      var e = data.plugins.find(function (x) { return x.ids.some(function (id) { return m.ids.indexOf(id) >= 0; }); });
      if (!e && vendorWords(m.vendor).length) e = data.plugins.find(function (x) { return nameKey(x) === nameKey(m); });
      if (!e) { data.plugins.push(m); return; }
      m.ids.forEach(function (id) { if (e.ids.indexOf(id) < 0) e.ids.push(id); });
      (m.add || []).forEach(function (t) { e.remove = without(e.remove, t); });
      (m.remove || []).forEach(function (t) { e.add = without(e.add, t); });
      LISTS.forEach(function (l) { var v = e[l] || []; (m[l] || []).forEach(function (t) { put(v, t); }); e[l] = v; });
    });
    return parseFile(JSON.stringify(tidy(data))).data;  // makes the spelling of the tags the same again
  }

  return { emptyFile: emptyFile, parseFile: parseFile, fileText: fileText, cleanTag: cleanTag, allTags: allTags, setTag: setTag, merge: merge, addImported: addImported, addTag: addTag,
    deleteTag: deleteTag, renameTag: renameTag, nameKey: nameKey, hasVendor: function (v) { return vendorWords(v).length > 0; }, same: same, has: has,
    STANDARD: STANDARD, tagsFor: tagsFor, entryFinder: entryFinder, idOf: idOf, standard: standard, fromCats: fromCats, fromKnown: fromKnown,
    fromName: fromName, baseName: baseName, sameVendor: sameVendor };
});
