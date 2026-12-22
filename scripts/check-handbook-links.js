#!/usr/bin/env node
// Weekly check of every link in the renter handbook, small claims and complaint office tables.
//   node scripts/check-handbook-links.js
// DEAD     the page is gone (404/410): needs a replacement
// MOVED    it now lands on a different address: the old page may be gone
// BLOCKED  the site refused or timed out: open it in a browser before judging
// shortcut: a 200 page whose content changed passes; fine until one slips through.
const { execFile } = require('child_process');
const { linkParts } = require('../src/utils/inlineLinks');
const guides = ['home/tenant-rights-handbooks-by-state', 'money/small-claims-court-limits-by-state', 'money/state-consumer-complaint-offices'].map(g => require(`../guides/${g}.js`));

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const norm = u => decodeURIComponent(u).toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/:443(?=\/)/, '').replace(/[?#].*$/, '').replace(/\/$/, '');
const fetchUrl = (url, ...limits) => new Promise(done => execFile('curl',
  ['--http1.1', '-sL', ...limits, '-o', '/dev/null', '-w', '%{http_code} %{url_effective}', '-A', UA, url],
  (_, out) => { const [code, ...rest] = String(out || '000').trim().split(' '); done({ code, final: rest.join(' ') || url }); }));

function verdict(url, { code, final }) {
  if (code === '404' || code === '410') return 'DEAD';
  if (code !== '200') return 'BLOCKED';
  return norm(url) === norm(final) ? 'ok' : 'MOVED';
}

(async () => {
  const links = guides.flatMap(guide => [
    ...guide.answerTable.rows.flatMap(r => r.flatMap(cell => linkParts(cell).filter(p => p.href).map(p => [r[0], p.href]))),
    ...guide.sources.map(s => [`Source: ${s.label}`, s.url]),
  ]);
  const problems = [];
  // A quick pass 16 at a time, then a patient retry for timeouts: some sites stall when hit in parallel.
  const results = [];
  for (let i = 0; i < links.length; i += 16) results.push(...await Promise.all(links.slice(i, i + 16).map(([, url]) => fetchUrl(url, '-m', '10'))));
  for (const [i, [name, url]] of links.entries()) {
    let r = results[i];
    if (r.code === '000') r = await fetchUrl(url, '-m', '30');
    const v = verdict(url, r);
    if (v !== 'ok') problems.push(`${v} ${r.code} | ${name} | ${url}${v === 'MOVED' ? ` -> ${r.final}` : ''}`);
  }
  console.log(`${links.length} links checked, ${problems.length} to look at`);
  problems.forEach(p => console.log(p));
  if (problems.some(p => p.startsWith('DEAD'))) process.exitCode = 1;
})();

module.exports = { verdict };
