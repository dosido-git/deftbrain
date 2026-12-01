#!/usr/bin/env node
// Add, remove or list an organization's admins, or clear a lost authenticator
// app (owner, 2026-11-30). Calls the live site with METRICS_KEY (from the
// environment or backend/.env).
//
//   node scripts/partner-admins.js list   [partner]
//   node scripts/partner-admins.js add    <partner> <email>
//   node scripts/partner-admins.js remove <partner> <email>
//   node scripts/partner-admins.js reset  <partner> <email>   (lost phone or key: clears the app and passkeys; set up again at next sign-in)
//
// SITE=http://localhost:3001 to use the local backend instead.
const fs = require('fs');
const path = require('path');

const [, , action, partner, email] = process.argv;
let key = process.env.METRICS_KEY;
if (!key) {
  try { key = (/^METRICS_KEY=(.*)$/m.exec(fs.readFileSync(path.join(__dirname, '../backend/.env'), 'utf8')) || [])[1]; } catch (_) { /* none */ }
}
const site = process.env.SITE || 'https://deftbrain.com';
if (!key || !['list', 'add', 'remove', 'reset'].includes(action) || (action !== 'list' && (!partner || !email))) {
  console.error('Usage: node scripts/partner-admins.js list [partner] | add|remove|reset <partner> <email>   (needs METRICS_KEY)');
  process.exit(1);
}

(async () => {
  const headers = { 'x-metrics-key': key.trim().replace(/^["']|["']$/g, ''), 'Content-Type': 'application/json' };
  const res = action === 'list'
    ? await fetch(`${site}/api/metrics/partner-admins${partner ? `?partner=${encodeURIComponent(partner)}` : ''}`, { headers })
    : await fetch(`${site}/api/metrics/partner-admins`, { method: 'POST', headers, body: JSON.stringify({ action, partner, email }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) { console.error(`Failed: HTTP ${res.status} ${body.error || ''}`); process.exit(1); }
  for (const a of body.admins || []) console.log(`${a.partner_id}\t${a.email}\t${[a.passkeys ? `${a.passkeys} passkey${a.passkeys > 1 ? 's' : ''}` : '', a.totp_confirmed ? 'app' : ''].filter(Boolean).join(' + ') || 'not set up yet'}\t${a.last_login ? `last in ${String(a.last_login).slice(0, 10)}` : 'never signed in'}`);
  if (!(body.admins || []).length) console.log('No admins.');
})().catch(err => { console.error(err.message); process.exit(1); });
