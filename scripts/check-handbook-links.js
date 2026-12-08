#!/usr/bin/env node
// Weekly check of every link in the renter handbook directory.
//   node scripts/check-handbook-links.js
// DEAD     the page is gone (404/410): needs a replacement
// MOVED    it now lands on a different address: the old page may be gone
// BLOCKED  the site refused or timed out: open it in a browser before judging
// shortcut: a 200 page whose content changed passes; fine until one slips through.
const { execFile } = require('child_process');
const { linkParts } = require('../src/utils/inlineLinks');
const guide = require('../guides/home/tenant-rights-handbooks-by-state.js');

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const norm = u => decodeURIComponent(u).toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/:443(?=\/)/, '').replace(/[?#].*$/, '').replace(/\/$/, '');
const fetchUrl = url => new Promise(done => execFile('curl',
  ['--http1.1', '-sL', '-m', '45', '--retry', '2', '-o', '/dev/null', '-w', '%{http_code} %{url_effective}', '-A', UA, url],
  (_, out) => { const [code, ...rest] = String(out || '000').trim().split(' '); done({ code, final: rest.join(' ') || url }); }));

function verdict(url, { code, final }) {
  if (code === '404' || code === '410') return 'DEAD';
  if (code !== '200') return 'BLOCKED';
  return norm(url) === norm(final) ? 'ok' : 'MOVED';
}

(async () => {
  const links = [
    ...guide.answerTable.rows.map(r => [r[0], linkParts(r[1]).find(p => p.href).href]),
    ...guide.sources.map(s => [`Source: ${s.label}`, s.url]),
  ];
  const problems = [];
  // One at a time: some of these sites time out when hit in parallel.
  for (const [name, url] of links) {
    const r = await fetchUrl(url);
    const v = verdict(url, r);
    if (v !== 'ok') problems.push(`${v} ${r.code} | ${name} | ${url}${v === 'MOVED' ? ` -> ${r.final}` : ''}`);
  }
  console.log(`${links.length} links checked, ${problems.length} to look at`);
  problems.forEach(p => console.log(p));
  if (problems.some(p => p.startsWith('DEAD'))) process.exitCode = 1;
})();

module.exports = { verdict };
