#!/usr/bin/env node
// A new partner organization in one step (owner, 2026-11-30): its page at
// deftbrain.com/for/<id>, its Admin sign-in, and its first admins.
//
//   node scripts/new-partner.js --name "Springfield Public Library" --package everyday-paperwork \
//     --admin jane@springfieldlibrary.org [--admin sam@springfieldlibrary.org] \
//     [--id springfield-library] [--website https://springfieldlibrary.org] \
//     [--phone "217-555-0100"] [--help "Questions? Ask a librarian."] [--hours "Mon–Sat 9–6"] \
//     [--accent "#0f5c63"] [--accent2 "#f2b84b"] [--initials SPL] [--logo ~/Downloads/logo.png] [--consortium] [--dry-run]
//
// What it does:
//   1. Adds the organization to src/data/partners.json, starting from the
//      package's title, introduction and tools (the organization can change
//      every one of them in its Admin), and runs the partner checks.
//   2. Commits that one file and pushes (the usual pre-push checks run).
//   3. Waits for the live page to appear, then adds each --admin through the
//      owner API (METRICS_KEY, from the environment or backend/.env).
//   4. Prints the links and the note to send the admins.
// --dry-run prints the record and changes nothing. Consortium members: run
// scripts/partner-members.js after this, then add their admins with
// scripts/partner-admins.js (id <consortium>/<member>).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'src', 'data', 'partners.json');
const SITE = process.env.SITE || 'https://deftbrain.com';
const PACKAGES = require('../src/data/partnerCenter.json').packages;

// ── Arguments ───────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const opt = {}; const admins = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (!a.startsWith('--')) continue;
  const k = a.slice(2);
  if (k === 'dry-run' || k === 'consortium') { opt[k] = true; continue; }
  const v = args[i + 1]; i++;
  if (k === 'admin') admins.push(String(v || '').trim().toLowerCase()); else opt[k] = String(v || '').trim();
}
const usage = msg => {
  if (msg) console.error(`✗ ${msg}`);
  console.error('Usage: node scripts/new-partner.js --name "Organization" --package <id> --admin <email> [--id <slug>] [--website https://…] [--phone …] [--help "…"] [--hours "…"] [--accent #rrggbb] [--accent2 #rrggbb] [--initials XY] [--consortium] [--dry-run]');
  console.error(`Packages: ${PACKAGES.map(p => p.id).join(', ')}`);
  process.exit(1);
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
if (!opt.name) usage('--name is required');
const pkg = PACKAGES.find(p => p.id === opt.package);
if (!pkg) usage(`--package must be one of the packages`);
if (!admins.length) usage('at least one --admin email is required');
const badEmail = admins.find(e => !EMAIL_RE.test(e));
if (badEmail) usage(`not an email address: ${badEmail}`);

const slugOf = s => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
const id = opt.id || slugOf(opt.name);
if (!/^[a-z0-9-]+$/.test(id)) usage(`--id must be lowercase letters, digits and hyphens: ${id}`);
const partners = JSON.parse(fs.readFileSync(FILE, 'utf8'));
if (partners[id]) usage(`"${id}" already exists in partners.json; pick another --id`);
for (const k of ['accent', 'accent2']) if (opt[k] && !/^#[0-9a-f]{6}$/i.test(opt[k])) usage(`--${k} must be like #0f5c63`);
// --logo: a square PNG, JPEG, WebP or SVG, copied to public/partners/<id>.<ext>.
let logo = null;
if (opt.logo) {
  const src = opt.logo.replace(/^~(?=\/)/, require('os').homedir());
  const ext = path.extname(src).toLowerCase().replace('.jpeg', '.jpg');
  if (!['.png', '.jpg', '.webp', '.svg'].includes(ext)) usage('--logo must be a .png, .jpg, .webp or .svg file');
  if (!fs.existsSync(src)) usage(`--logo file not found: ${src}`);
  if (fs.statSync(src).size > 300 * 1024) usage('--logo must be under 300 KB');
  logo = { src, dest: path.join(ROOT, 'public', 'partners', `${id}${ext}`), url: `/partners/${id}${ext}` };
}
let website = null;
if (opt.website) {
  try { website = new URL(/^https?:\/\//.test(opt.website) ? opt.website : `https://${opt.website}`); } catch (_) { usage(`--website is not a web address: ${opt.website}`); }
}

// ── The record ──────────────────────────────────────────────────────────────
const initials = opt.initials || opt.name.split(/\s+/).filter(w => /^[A-Za-z0-9]/.test(w) && !/^(of|the|and|for|&)$/i.test(w)).map(w => w[0].toUpperCase()).join('').slice(0, 3);
// Links on the public page may go to these domains (and DeftBrain): the website and each admin's email domain.
const domains = [...new Set([website && website.hostname.replace(/^www\./, ''), ...admins.map(e => e.split('@')[1])].filter(Boolean))];
const contact = { label: opt.help || `Questions? Call ${opt.name}.` };
if (opt.phone) contact.phone = opt.phone;
else if (website) { contact.url = website.origin; contact.urlText = website.hostname.replace(/^www\./, ''); }
if (opt.hours) contact.hours = opt.hours;
const record = {
  name: opt.name,
  initials,
  ...(logo ? { logo: logo.url } : {}),
  ...(opt.accent ? { accent: opt.accent.toLowerCase() } : {}),
  ...(opt.accent2 ? { accent2: opt.accent2.toLowerCase() } : {}),
  packageTitle: pkg.title,
  intro: pkg.intro,
  tools: [...pkg.tools],
  contacts: contact.phone || contact.url ? [contact] : [],
  domains,
  ...(opt.phone ? { serviceLine: { label: 'Call us', phone: opt.phone } } : {}),
  suggestions: false,
  newsletter: false,
  ...(opt.consortium ? { edition: opt.name, members: {} } : {}),
};
console.log(`\nNew partner "${id}":\n${JSON.stringify(record, null, 2)}\nAdmins: ${admins.join(', ')}\n`);
if (opt['dry-run']) { console.log('Dry run: nothing changed.'); process.exit(0); }

// ── 1. partners.json, checked ───────────────────────────────────────────────
const before = fs.readFileSync(FILE, 'utf8');
const next = JSON.stringify({ ...partners, [id]: record }, null, 2) + (before.endsWith('\n') ? '\n' : '');
fs.writeFileSync(FILE, next);
if (logo) fs.copyFileSync(logo.src, logo.dest);
try {
  execFileSync('node', [path.join(__dirname, 'check-partners.js')], { stdio: 'inherit' });
} catch (_) {
  fs.writeFileSync(FILE, before);
  if (logo) fs.rmSync(logo.dest, { force: true });
  console.error('✗ The partner checks failed; partners.json is back as it was.');
  process.exit(1);
}

// ── 2. Commit that one file and push ───────────────────────────────────────
const git = (...a) => execFileSync('git', a, { cwd: ROOT, stdio: 'inherit' });
try {
  const files = ['src/data/partners.json', ...(logo ? [path.relative(ROOT, logo.dest)] : [])];
  git('add', ...files);
  git('commit', '-q', '-m', `New partner: ${opt.name} (${id})`, '--', ...files);
  console.log('Pushing (the pre-push checks take a few minutes)…');
  git('push', '-q');
} catch (_) {
  console.error('✗ Commit or push failed. The record is in partners.json; push it yourself, then add the admins with scripts/partner-admins.js.');
  process.exit(1);
}

// ── 3. Wait for the page, then add the admins ───────────────────────────────
let key = process.env.METRICS_KEY;
if (!key) {
  try { key = (/^METRICS_KEY=(.*)$/m.exec(fs.readFileSync(path.join(ROOT, 'backend', '.env'), 'utf8')) || [])[1]; } catch (_) { /* none */ }
}
key = key && key.trim().replace(/^["']|["']$/g, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const page = `${SITE}/for/${id}`;
  process.stdout.write(`Waiting for ${page} to go live`);
  let live = false;
  for (let i = 0; i < 40 && !live; i++) {
    const r = await fetch(page, { redirect: 'manual' }).catch(() => null);
    live = Boolean(r && r.status === 200);
    if (!live) { process.stdout.write('.'); await sleep(30000); }
  }
  console.log(live ? ' live.' : ' still not live after 20 minutes.');
  if (!live || !key) {
    console.error(`✗ Add the admins when the page is live:\n${admins.map(e => `  node scripts/partner-admins.js add ${id} ${e}`).join('\n')}`);
    process.exit(1);
  }
  for (const email of admins) {
    const r = await fetch(`${SITE}/api/metrics/partner-admins`, {
      method: 'POST', headers: { 'x-metrics-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add', partner: id, email }),
    }).catch(() => null);
    console.log(r && r.ok ? `✓ Admin added: ${email}` : `✗ Not added: ${email} (HTTP ${r ? r.status : 'no answer'}); retry with scripts/partner-admins.js add ${id} ${email}`);
  }

  // ── 4. What to send ───────────────────────────────────────────────────────
  console.log(`
Done.
  Page:  ${page}
  Admin: ${page}/admin

Note for the admins:
---
Your organization's DeftBrain page is ready: ${page}

To change it, and to see your materials and Usage Summary, sign in at ${page}/admin with this email address. We'll email you a 6-digit code. The first time, you'll also set up a passkey (your device's fingerprint, face, PIN or password) or, if you prefer, an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password or similar). After that, each sign-in asks for the emailed code and then your passkey or app code. Once signed in, you can add the other one as a backup.

Everything starts from DeftBrain's version, and you can change any of it. Changes to your public page show at once.

Questions: orgs@DeftBrain.com
---`);
})();
