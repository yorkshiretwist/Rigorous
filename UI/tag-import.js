// Brings in tags from other programs: REAPER's plugin categories, and the labels in a plugin list exported by OwlPlug. Each is read into
// the same list of entries, which are then matched to the plugins Rigorous has. No DOM code here (tests/unit/tag-import.test.js).
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(require('./tags.js'));
  else root.TagImport = make(root.PluginTags);
})(typeof self === 'object' ? self : this, function (T) {
  'use strict';

  function lower(s) { return String(s || '').toLowerCase(); }
  function slashes(s) { return lower(s).replace(/\\/g, '/').replace(/\/+$/, ''); }
  function lastPart(s) { return slashes(s).split('/').pop(); }
  // REAPER writes _ for most signs in a file name. How many it writes for a letter with an accent varies, so a run counts as one.
  function fileKey(s) { return lower(s).replace(/[^a-z0-9.]+/g, '_'); }
  function noExt(s) { return s.replace(/\.(dll|vst3?|clap|so|dylib|component)$/, ''); }

  // [section] key=value, as {section: [[key, value]]}
  function ini(text) {
    var out = {}, now = [];
    String(text || '').replace(/^\ufeff/, '').split(/\r?\n/).forEach(function (line) {
      var m = /^\[(.*)\]\s*$/.exec(line), i = line.indexOf('=');
      if (m) now = out[m[1]] = out[m[1]] || [];
      else if (i > 0) now.push([line.slice(0, i), line.slice(i + 1)]);
    });
    return out;
  }
  // "ValhallaFreqEcho (Valhalla DSP, LLC)!!!VSTi" -> name and developer
  function nameAndVendor(s) {
    s = String(s || '').replace(/!!!VSTi.*$/, '').trim();
    var m = /^(.*\S)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)$/.exec(s);
    return m ? { name: m[1], vendor: m[2] } : { name: s, vendor: '' };
  }

  // An entry: {names, vendor, format, path, file, uid, words}. words are tags, or {t, odd: true} for one that is not a standard tag.
  // files: {tags: reaper-fxtags.ini, vst: [reaper-vstplugins*.ini], clap: [reaper-clap*.ini]}. null if there are no categories.
  function readReaper(files) {
    var all = ini(files.tags);
    if (!all.category) return null;
    var cache = new Map(), makers = new Map();
    // file.vst3=stamp,number{ID,Name (Developer)   A file with several plugins has a key for each: file.vst3<number
    (files.vst || []).forEach(function (text) {
      (ini(text).vstcache || []).forEach(function (kv) {
        var m = /^[^,]*,[^,{]*(?:\{([0-9A-Fa-f]{32}))?,(.*)$/.exec(kv[1]);
        if (m) cache.set(lower(kv[0]), Object.assign({ uid: m[1] || '' }, nameAndVendor(m[2])));
      });
    });
    // [file.clap] with ID=number|Name (Developer)
    (files.clap || []).forEach(function (text) {
      var s = ini(text);
      Object.keys(s).forEach(function (file) {
        s[file].forEach(function (kv) {
          var i = kv[1].indexOf('|');
          if (i < 0) return;
          var c = Object.assign({ uid: kv[0] }, nameAndVendor(kv[1].slice(i + 1)));
          cache.set(lower(kv[0]), c); cache.set(lower(file) + '<' + lower(kv[0]), c);
          if (!cache.has(lower(file))) cache.set(lower(file), c);
        });
      });
    });
    (all.developer || []).forEach(function (kv) { makers.set(lower(kv[0]), kv[1]); });
    return all.category.map(function (kv) {
      var key = lower(kv[0]), c = cache.get(key) || {}, file = key.split('<')[0], vendor = c.vendor || makers.get(key) || '', words = [];
      kv[1].split('|').forEach(function (w) {
        w = w.trim();
        var std = T.fromCats([w])[0];
        // a developer's name is sometimes among the categories
        if (std) words.push({ t: std });
        else if (T.cleanTag(w) && !T.sameVendor(w, vendor)) words.push({ t: T.cleanTag(w), odd: true });
      });
      return { names: c.name ? [c.name] : [], vendor: vendor, file: fileKey(file), shell: key.indexOf('<') > 0, uid: c.uid || (/\.(dll|vst3|clap)/.test(key) ? '' : kv[0]), words: words };
    }).filter(function (e) { return e.words.length; });
  }

  var STATES = ['trial', 'needs review', 'archived'];  // what OwlPlug offers that says nothing about the sound
  // null if the text is not OwlPlug's JSON. Entries without labels are left out.
  function readOwlPlug(text) {
    var o;
    try { o = JSON.parse(String(text).replace(/^\ufeff/, '')); } catch (e) { return null; }
    if (!Array.isArray(o) || !o.length || !o.every(function (x) { return x && typeof x === 'object' && 'path' in x && 'format' in x; })) return null;
    var list = [];
    o.forEach(function (x) {
      var labels = x.footprint && Array.isArray(x.footprint.labels) ? x.footprint.labels : [], words = [], fav = false;
      labels.forEach(function (l) {
        var name = T.cleanTag(l && l.name);
        if (!name) return;
        if (/^favou?rites?$/i.test(name)) fav = true;
        else words.push({ t: name, odd: STATES.indexOf(name.toLowerCase()) >= 0 });
      });
      if (!words.length && !fav) return;
      // its own name is often only that of the file; the plugins in the file have the real ones
      var inside = (Array.isArray(x.components) ? x.components : []).filter(Boolean), whole = inside.length ? inside : [x];
      list.push({ names: whole.map(function (k) { return k.name; }).filter(Boolean), vendor: whole[0].manufacturerName || x.manufacturerName || '',
        format: lower(x.format), path: slashes(x.path), words: words, fav: fav });
    });
    return list;
  }

  // Finds the entries for each plugin: {hits: [{p, words, fav}], skipped: entries for plugins that are not here}.
  // The surest way that finds something counts: ID, then file, then name and developer.
  function match(entries, plugins) {
    var by = [new Map(), new Map(), new Map(), new Map(), new Map()], used = new Set(), hits = [];
    function add(m, k, e) { if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k).push(e); }
    entries.forEach(function (e) {
      add(by[0], lower(e.uid), e);
      if (e.path) add(by[1], e.format + '|' + e.path, e);
      if (e.file && !e.shell) { add(by[2], e.file, e); add(by[4], noExt(e.file), e); }
      e.names.forEach(function (n) { if (T.hasVendor(e.vendor)) add(by[3], T.nameKey({ name: n, vendor: e.vendor }), e); });
    });
    plugins.forEach(function (p) {
      var file = fileKey(lastPart(p.path)), found = by[0].get(lower(p.uid)) || by[1].get(p.format + '|' + slashes(p.path)) || by[2].get(file)
        || (T.hasVendor(p.vendor) && by[3].get(T.nameKey(p)))
        // the VST2 version: the same file name says little, so the developer must be the same too
        || (by[4].get(noExt(file)) || []).filter(function (e) { return T.sameVendor(e.vendor, p.vendor); });
      if (!found.length) return;
      var words = [], fav = false;
      found.forEach(function (e) {
        used.add(e); fav = fav || !!e.fav;
        e.words.forEach(function (w) { if (!words.some(function (x) { return T.same(x.t, w.t); })) words.push(w); });
      });
      hits.push({ p: p, words: words, fav: fav });
    });
    return { hits: hits, skipped: entries.length - used.size };
  }

  // Whether there is something to group a plugin by. Being an instrument is known for each of them, so that alone does not count.
  function bare(p, entry) { return T.tagsFor(p, entry).every(function (t) { return t === 'Instrument'; }); }

  // The tags the hits would bring: [{t, n: plugins, odd}]
  function tagList(hits) {
    var out = new Map();
    hits.forEach(function (h) {
      h.words.forEach(function (w) {
        var k = lower(w.t), x = out.get(k) || { t: w.t, n: 0, odd: !!w.odd };
        x.n++; out.set(k, x);
      });
    });
    return Array.from(out.values()).sort(function (a, b) { return lower(a.t).localeCompare(lower(b.t)); });
  }

  // Adds the tags to the tag file's data (a changed copy is returned) and never takes one away. o: {bareOnly, skip: tags not wanted}.
  // count: how many plugins get a tag they did not have.
  function apply(data, hits, o) {
    var find = T.entryFinder(data.plugins), work = [];
    hits.forEach(function (h) {
      var e = find(h.p);
      if (o.bareOnly && !bare(h.p, e)) return;
      var tags = h.words.map(function (w) { return w.t; }).filter(function (t) { return !T.has(o.skip, t) && !T.has(T.tagsFor(h.p, e), t) && !(e && T.has(e.remove, t)); });
      if (tags.length) work.push({ p: h.p, tags: tags });
    });
    return { data: T.addImported(data, work), count: work.length };
  }

  return { readReaper: readReaper, readOwlPlug: readOwlPlug, match: match, tagList: tagList, bare: bare, apply: apply };
});
