// Builds the documentation site (GitHub Pages) from the Markdown in docs/guide into docs/_site. No dependencies.
//   node docs/build.mjs            build the site
//   node docs/build.mjs --check    build and also check every link and image
// The site is published by .github/workflows/pages.yml on every push to main.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '_site');
const repo = 'https://github.com/yorkshiretwist/Rigorous';
const check = process.argv.includes('--check');

// ---------- a small Markdown converter: what the guide uses, no more ----------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (m, c) => { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
  s = esc(s);
  s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (m, alt, src) => `<img src="${src}" alt="${alt}" loading="lazy">`);
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, t, href) => {
    href = href.replace(/\.md(#|$)/, '.html$1');
    const ext = /^https?:/.test(href);
    return `<a href="${href}"${ext ? ' rel="noopener"' : ''}>${t}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
  s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => `<code>${esc(codes[+i])}</code>`);
  return s;
}

function markdown(src) {
  const lines = src.replace(/\r/g, '').split('\n');
  const html = [];
  const toc = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = l.match(/^```(\w*)/))) {
      const code = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) code.push(lines[i++]);
      i++;
      html.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
    } else if ((m = l.match(/^(#{2,3}) (.+)/))) {
      const id = slug(m[2]);
      if (m[1] === '##') toc.push({ id, text: m[2].replace(/`/g, '') });
      html.push(`<h${m[1].length} id="${id}">${inline(m[2])}<a class="anchor" href="#${id}" aria-label="Link to this section">#</a></h${m[1].length}>`);
      i++;
    } else if (l.startsWith('> ')) {
      const q = [];
      while (i < lines.length && lines[i].startsWith('>')) q.push(lines[i++].replace(/^>\s?/, ''));
      const first = q[0].match(/^\*\*(Tip|Note|Warning|Careful)[:.]?\*\*\s*/i);
      const kind = first ? first[1].toLowerCase() : 'note';
      html.push(`<aside class="callout ${kind === 'careful' ? 'warning' : kind}">${markdown(q.join('\n')).html}</aside>`);
    } else if (l.startsWith('|') && /^\|[\s:|-]+\|?$/.test(lines[i + 1] || '')) {
      const row = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = row(l);
      i += 2;
      const body = [];
      while (i < lines.length && lines[i].startsWith('|')) body.push(row(lines[i++]));
      html.push(`<div class="table"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
    } else if (/^\*\*[^*]+\*\*\s*$/.test(l) && /^: /.test(lines[i + 1] || '')) {
      // a definition list: **Term** then ": meaning" lines
      const items = [];
      while (i < lines.length && /^\*\*[^*]+\*\*\s*$/.test(lines[i]) && /^: /.test(lines[i + 1] || '')) {
        items.push([lines[i].trim().slice(2, -2), lines[i + 1].slice(2)]);
        i += 2;
        while (i < lines.length && !lines[i].trim()) i++;
      }
      html.push(`<dl>${items.map(([t, d]) => `<dt id="${slug(t)}">${inline(t)}</dt><dd>${inline(d)}</dd>`).join('')}</dl>`);
    } else if (/^(\s*)([-*]|\d+\.) /.test(l)) {
      const ordered = /^\s*\d+\./.test(l);
      const items = [];
      while (i < lines.length && (/^\s*([-*]|\d+\.) /.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        if (/^\s*([-*]|\d+\.) /.test(lines[i])) items.push(lines[i].replace(/^\s*([-*]|\d+\.) /, ''));
        else items[items.length - 1] += ' ' + lines[i].trim();
        i++;
      }
      html.push(`<${ordered ? 'ol' : 'ul'}>${items.map((t) => `<li>${inline(t)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`);
    } else if (/^!\[[^\]]*\]\([^)]+\)\s*$/.test(l)) {
      // a picture on its own line, optionally followed by an italic caption line
      const [, alt, src] = l.match(/^!\[([^\]]*)\]\(([^)]+)\)/);
      let cap = '';
      if (/^\*[^*].*\*\s*$/.test(lines[i + 1] || '')) cap = lines[++i].trim().slice(1, -1);
      html.push(`<figure><a href="${src}"><img src="${src}" alt="${esc(alt)}" loading="lazy"></a>${cap || alt ? `<figcaption>${inline(cap || alt)}</figcaption>` : ''}</figure>`);
      i++;
    } else {
      const p = [];
      while (i < lines.length && lines[i].trim() && !/^(#{2,3} |```|> |\||\s*([-*]|\d+\.) )/.test(lines[i])) p.push(lines[i++]);
      if (!p.length) { p.push(lines[i++]); }
      html.push(`<p>${inline(p.join(' '))}</p>`);
    }
  }
  return { html: html.join('\n'), toc };
}

// ---------- pages ----------
function frontMatter(text) {
  text = text.replace(/\r/g, '');
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  const meta = {};
  if (!m) return { meta, body: text };
  for (const line of m[1].split('\n')) { const k = line.match(/^(\w+):\s*(.*)$/); if (k) meta[k[1]] = k[2]; }
  return { meta, body: text.slice(m[0].length) };
}

const guideDir = path.join(here, 'guide');
const pages = readdirSync(guideDir).filter((f) => f.endsWith('.md')).map((f) => {
  const { meta, body } = frontMatter(readFileSync(path.join(guideDir, f), 'utf8'));
  return { file: f, name: f.replace(/\.md$/, ''), title: meta.title || f, order: Number(meta.order || 99), section: meta.section || 'Guide', summary: meta.summary || '', body };
}).sort((a, b) => a.order - b.order);

const sections = [];
for (const p of pages) { let s = sections.find((x) => x.name === p.section); if (!s) sections.push((s = { name: p.section, pages: [] })); s.pages.push(p); }

const head = (title, root, desc) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="icon" type="image/svg+xml" href="${root}favicon.svg">
<link rel="stylesheet" href="${root}style.css">
</head>`;

const header = (root) => `<header class="top"><a class="brand" href="${root}index.html"><img src="${root}favicon.svg" alt="" width="28" height="28"> Rigorous</a>
<nav aria-label="Site"><a href="${root}guide/getting-started.html">User guide</a><a href="${root}guide/glossary.html">Glossary</a><a href="${repo}/releases">Download</a><a href="${repo}">GitHub</a></nav></header>`;

function sidebar(current) {
  return `<nav class="side" aria-label="User guide">${sections.map((s) => `<h2>${esc(s.name)}</h2><ul>${s.pages.map((p) => `<li><a href="${p.name}.html"${p.name === current ? ' aria-current="page"' : ''}>${esc(p.title)}</a></li>`).join('')}</ul>`).join('')}</nav>`;
}

rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, 'guide'), { recursive: true });
cpSync(path.join(here, 'images'), path.join(out, 'images'), { recursive: true });
cpSync(path.join(here, 'site', 'style.css'), path.join(out, 'style.css'));
cpSync(path.join(here, '..', 'App', 'assets', 'icon.svg'), path.join(out, 'favicon.svg'));
writeFileSync(path.join(out, '.nojekyll'), '');

pages.forEach((p, idx) => {
  const { html, toc } = markdown(p.body);
  const prev = pages[idx - 1], next = pages[idx + 1];
  const page = `${head(p.title + ' · Rigorous', '../', p.summary)}
<body>
${header('../')}
<div class="layout">
${sidebar(p.name)}
<main>
<article>
<h1>${esc(p.title)}</h1>
${p.summary ? `<p class="lead">${esc(p.summary)}</p>` : ''}
${toc.length > 2 ? `<nav class="toc" aria-label="On this page"><strong>On this page</strong><ul>${toc.map((t) => `<li><a href="#${t.id}">${esc(t.text)}</a></li>`).join('')}</ul></nav>` : ''}
${html}
</article>
<nav class="pager" aria-label="Previous and next">${prev ? `<a rel="prev" href="${prev.name}.html"><span>Previous</span>${esc(prev.title)}</a>` : '<span></span>'}${next ? `<a rel="next" href="${next.name}.html"><span>Next</span>${esc(next.title)}</a>` : '<span></span>'}</nav>
<footer>Found a mistake or something unclear? <a href="${repo}/issues/new/choose">Open an issue</a>, or <a href="${repo}/edit/main/docs/guide/${p.file}">edit this page on GitHub</a>.</footer>
</main>
</div>
</body>
</html>`;
  writeFileSync(path.join(out, 'guide', p.name + '.html'), page);
});

writeFileSync(path.join(out, 'index.html'), readFileSync(path.join(here, 'site', 'index.html'), 'utf8').replace('<!--SIDEBAR-->', sections.map((s) => `<h3>${esc(s.name)}</h3><ul>${s.pages.map((p) => `<li><a href="guide/${p.name}.html">${esc(p.title)}</a>${p.summary ? ` <span>${esc(p.summary)}</span>` : ''}</li>`).join('')}</ul>`).join('')));
console.log(`Built ${pages.length} pages into ${out}`);

// ---------- optional link check ----------
if (check) {
  let bad = 0;
  const files = [path.join(out, 'index.html'), ...pages.map((p) => path.join(out, 'guide', p.name + '.html'))];
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    const ids = new Set([...text.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
    for (const m of text.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const u = m[1];
      if (/^(https?:|mailto:)/.test(u)) continue;
      const [file, hash] = u.split('#');
      const target = file ? path.resolve(path.dirname(f), file) : f;
      if (!existsSync(target)) { console.error(`${path.relative(out, f)}: missing ${u}`); bad++; }
      else if (hash && target === f && !ids.has(hash)) { console.error(`${path.relative(out, f)}: no anchor #${hash}`); bad++; }
    }
  }
  if (bad) process.exit(1);
  console.log('All links and images resolve.');
}
