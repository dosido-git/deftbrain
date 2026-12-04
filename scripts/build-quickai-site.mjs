// quickai-tools.com experiment (owner, 2026-12-04): the all-tools page served
// on its own domain from Netlify, every link going to deftbrain.com.
// Reads public/all-tools.html (built by scripts/build-all-tools.mjs; fonts and
// logo are already inlined, no scripts) and writes sites/quickai-tools/index.html.
// Run after rebuilding all-tools.html, then redeploy the folder to Netlify.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC = path.join(ROOT, 'public/all-tools.html');
const OUT_DIR = path.join(ROOT, 'sites/quickai-tools');
const SITE = 'https://deftbrain.com';
const TAG = 'utm_source=quickai-tools'; // shows as this source in DeftBrain's metrics

let html = fs.readFileSync(SRC, 'utf8');
// Every root-relative link and asset goes to DeftBrain; tool and category pages carry the tag.
html = html.replace(/(href|src)="\/([^"]*)"/g, (m, attr, p) => {
  const isPage = attr === 'href' && !/\.(pdf|ico|png|css)(\?|$)/.test(p);
  const url = `${SITE}/${p}`;
  return `${attr}="${isPage ? `${url}${p.includes('?') ? '&' : '?'}${TAG}` : url}"`;
});
// A download attribute is ignored across sites; the PDF just opens.
html = html.replace(/ download="[^"]*"/g, '');
// Its own canonical and indexable (DeftBrain's copy is noindex, so no duplicate).
html = html.replace(/<meta name="robots"[^>]*>/, '');
html = html.replace(/<link rel="canonical" href="[^"]*">/, '<link rel="canonical" href="https://quickai-tools.com/">');

assert.ok(!/(href|src)="\/[^/]/.test(html), 'a relative link was left behind');
assert.ok(html.includes('https://quickai-tools.com/') && !html.includes('noindex'), 'canonical/robots not rewritten');
assert.ok((html.match(/utm_source=quickai-tools/g) || []).length > 100, 'tool links not tagged');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, 'index.html'), html);
console.log(`quickai-tools: wrote sites/quickai-tools/index.html (${Math.round(html.length / 1024)} KB)`);
