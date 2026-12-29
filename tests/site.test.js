// The website: search tags, links, the sitemap, versions and the offline file list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, ORIGIN, PAGES } from '../tools/build-site.mjs';
import { VERSION } from '../app/js/version.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = (f) => readFileSync(ROOT + f, 'utf8');
const plain = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"');
const files = PAGES.map((p) => [p, `${p.path.slice(1)}index.html`]);

test('Generated pages are up to date', () => {
  for (const [f, text] of build()) assert.equal(read(f), text, `${f} is out of date. Run npm run build.`);
});

test('Every page has complete and unique search tags', () => {
  const titles = new Set(), about = new Set();
  for (const [p, f] of files) {
    const s = read(f), one = (re) => { const m = [...s.matchAll(re)]; assert.equal(m.length, 1, `${f} ${re}`); return plain(m[0][1]); };
    const title = one(/<title>(.*?)<\/title>/g), text = one(/<meta name="description" content="(.*?)">/g);
    assert.ok(title.length >= 30 && title.length <= 60, `${f} title is ${title.length} characters`);
    assert.ok(text.length >= 110 && text.length <= 165, `${f} description is ${text.length} characters`);
    assert.equal(one(/<link rel="canonical" href="(.*?)">/g), ORIGIN + p.path);
    assert.equal(one(/<meta property="og:url" content="(.*?)">/g), ORIGIN + p.path);
    const img = one(/<meta property="og:image" content="(.*?)">/g).replace(`${ORIGIN}/`, '');
    assert.ok(existsSync(ROOT + img), img);
    assert.ok(statSync(ROOT + img).size < 300_000, `${img} is too big for link previews`);
    if (p.path !== '/app/') one(/<h1>(.*?)<\/h1>/g);
    titles.add(title); about.add(text);
  }
  assert.equal(titles.size, PAGES.length);
  assert.equal(about.size, PAGES.length);
});

test('Structured data is valid and matches the page', () => {
  for (const [p, f] of files) {
    const s = read(f), data = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(s)[1]);
    assert.equal(data['@context'], 'https://schema.org');
    const ids = new Set(data['@graph'].map((g) => g['@id']).filter(Boolean));
    for (const [, id] of JSON.stringify(data).matchAll(/\{"@id":"([^"]+)"\}/g)) assert.ok(ids.has(id), `${f} points to a missing ${id}`);
    assert.equal(data['@graph'].find((g) => g['@type'] === 'WebApplication').softwareVersion, VERSION);
    if (p.path === '/') assert.equal(data['@graph'].find((g) => g['@type'] === 'FAQPage').mainEntity.length, [...s.matchAll(/<summary>/g)].length);
  }
});

test('Links, images and page anchors exist', () => {
  for (const [p, f] of files) {
    for (const [, url] of read(f).matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (/^(https?:|data:)/.test(url)) continue;
      const u = new URL(url, `http://x${p.path}`), file = u.pathname.slice(1) + (u.pathname.endsWith('/') ? 'index.html' : '');
      assert.ok(existsSync(ROOT + file), `${f} links to ${url}`);
      if (u.hash && !u.hash.includes('=')) assert.match(read(file), new RegExp(`id="${u.hash.slice(1)}"`), `${f} links to ${url}`);
    }
    for (const [tag] of read(f).matchAll(/<img [^>]+>/g)) assert.match(tag, /width="\d+" height="\d+" alt="/, `${f} ${tag}`);
  }
});

test('The sitemap lists every page and robots.txt points to it', () => {
  const urls = [...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(urls, PAGES.map((p) => ORIGIN + p.path));
  assert.match(read('robots.txt'), new RegExp(`Sitemap: ${ORIGIN}/sitemap.xml`));
});

test('The version is the same everywhere', () => {
  assert.equal(JSON.parse(read('package.json')).version, VERSION);
  assert.ok(read('app/sw.js').includes(`'roboroute-${VERSION}'`));
  assert.ok(read('CHANGELOG.md').includes(`## ${VERSION} (`));
});

test('The offline list has every file the app loads', () => {
  const listed = new Set(/const FILES = `([\s\S]*?)`/.exec(read('app/sw.js'))[1].split(/\s+/));
  for (const f of listed) assert.ok(existsSync(`${ROOT}app/${f}`), `${f} does not exist`);
  const seen = new Set(), walk = (f) => {
    if (seen.has(f)) return; seen.add(f);
    assert.ok(listed.has(f), `${f} is missing from app/sw.js`);
    if (f.includes('vendor/')) return;
    for (const [, dep] of read(`app/${f}`).matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)) walk(new URL(dep, `http://x/${f}`).pathname.slice(1));
  };
  walk('js/app.js');
  for (const f of readdirSync(`${ROOT}app/fonts`).filter((n) => n.endsWith('.woff2'))) assert.ok(listed.has(`fonts/${f}`), f);
});
