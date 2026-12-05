// Organization admin: sign-in and editing (owner, 2026-11-30). See
// backend/lib/partnerAdmin.js (sign-in: emailed code, then a passkey or an
// authenticator app) and backend/lib/partnerContent.js (what can be edited and the checks).
//
//   POST   /api/partner-admin/start        { partner?, email }  → emails a code
//   POST   /api/partner-admin/code         { partner?, email, code } → { ticket, partner, methods, enroll? }
//                                           or, with no partner and several, { choose: [{ id, name }] }
//   POST   /api/partner-admin/quick/start | finish { response } → passkey alone → session cookie
//   POST   /api/partner-admin/app          { ticket, code } → session cookie
//   POST   /api/partner-admin/passkey/start  { ticket } → { mode: signin|setup, options }
//   POST   /api/partner-admin/passkey/finish { ticket, response } → session cookie
//   POST   /api/partner-admin/backup/passkey/start | finish { response }  (signed in)
//   POST   /api/partner-admin/backup/app/start | finish { code }          (signed in)
//   GET    /api/partner-admin/me?partner=  → { email, methods } or 401
//   POST   /api/partner-admin/signout
//   GET    /api/partner-admin/content?partner=        → every saved item + latest versions (signed in)
//   PUT    /api/partner-admin/content/:item { partner, data, base? } → saves, live at once
//   DELETE /api/partner-admin/content/:item?partner=&base=  → back to DeftBrain's default
//          base = the version the editor started from; a newer one → 409 { by, at }
//   GET    /api/partner-content?partner=   → public items only (no sign-in)
//   GET    /api/partner-logo?partner=&v=   → the organization's uploaded logo
const crypto = require('crypto');
const express = require('express');
const { rateLimit } = require('../lib/rateLimiter');
const { logMetric } = require('../lib/metricsSink');
const { resolvePartner } = require('../lib/partners');
const A = require('../lib/partnerAdmin');
const C = require('../lib/partnerContent');
const { q } = require('../lib/db');

const router = express.Router();
const START_LIMITS = { perMinute: 3, perDay: 20 };
const STEP_LIMITS = { perMinute: 10, perDay: 100 };
const EDIT_LIMITS = { perMinute: 30, perDay: 500 };
const OWNER = () => process.env.PARTNER_EDITS_TO || 'orgs@deftbrain.com';

const partnerOf = v => { const p = resolvePartner(String(v || '')); return p && !p.retired && !p.sample ? p : null; };
function fail(res, err, where) {
  if (err && (err.code === 'NO_DB' || err.code === 'NO_SECRET')) return res.status(503).json({ error: 'not_configured' });
  console.error(`[partner-admin] ${where}:`, err && err.message);
  return res.status(500).json({ error: 'failed' });
}
function mail(to, subject, text, replyTo) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return Promise.resolve(false);
  return fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.ALERT_EMAIL_FROM || 'DeftBrain <alerts@deftbrain.com>', to: [to], subject, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
  }).then(r => r.ok, () => false);
}

// No partner: the /partners/sign-in page, where the address says which organization.
const nameOf = id => (resolvePartner(id) || {}).name || id;
router.post('/partner-admin/start', rateLimit(START_LIMITS, 'padmin-start:'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const named = req.body && req.body.partner;
  const partner = named ? partnerOf(named) : null;
  const email = A.normEmail(req.body && req.body.email);
  if ((named && !partner) || !A.EMAIL_RE.test(email)) return res.status(400).json({ error: 'email' });
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: 'not_configured' });
  try {
    const got = await A.startSignIn(partner ? partner.id : null, email);
    if (got) {
      const ids = partner ? [partner.id] : got.partnerIds;
      const whose = ids.length === 1 ? `${nameOf(ids[0])}'s` : 'your';
      const sent = await mail(email, `Your DeftBrain sign-in code: ${got.code}`,
        `Your code to sign in to ${whose} DeftBrain admin is:\n\n    ${got.code}\n\nIt works for 10 minutes. If you didn't ask for it, you can ignore this email.\n\nDeftBrain · deftbrain.com`);
      if (!sent) return res.status(502).json({ error: 'send_failed' });
    }
    logMetric('partner_admin_start', { known: Boolean(got) });
    // The same answer whether or not the address is an admin.
    return res.json({ ok: true });
  } catch (err) { return fail(res, err, 'start'); }
});

router.post('/partner-admin/code', rateLimit(STEP_LIMITS, 'padmin-code:'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const named = req.body && req.body.partner;
  const partner = named ? partnerOf(named) : null;
  if (named && !partner) return res.status(400).json({ error: 'partner' });
  try {
    const r = await A.checkEmailCode(partner ? partner.id : null, req.body.email, req.body.code);
    if (r.error) return res.status(401).json({ error: r.error });
    if (r.choose) return res.json({ choose: r.choose.map(id => ({ id, name: nameOf(id) })) });
    return res.json(r);
  } catch (err) { return fail(res, err, 'code'); }
});

router.post('/partner-admin/app', rateLimit(STEP_LIMITS, 'padmin-app:'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const r = await A.checkAppCode(String((req.body && req.body.ticket) || ''), req.body && req.body.code);
    if (r.error) return res.status(401).json({ error: r.error });
    return signedIn(res, r);
  } catch (err) { return fail(res, err, 'app'); }
});

// Passkeys work only on the site's own address; rpID covers www and the apex.
const ORIGINS = new Set((process.env.ADMIN_ORIGINS || 'https://deftbrain.com,https://www.deftbrain.com').split(',').map(s => s.trim()));
if (process.env.NODE_ENV !== 'production') ORIGINS.add('http://localhost:3000');
function rpOf(req) {
  const origin = req.headers.origin;
  if (!ORIGINS.has(origin)) return null;
  return { origin, rpID: new URL(origin).hostname.replace(/^www\./, '') };
}
const signedIn = (res, r) => {
  A.setCookie(res, r.session, A.MAX_HOURS * 3600);
  logMetric('partner_admin_signin', { partner: r.partnerId });
  return res.json({ ok: true, email: r.email, partner: r.partnerId });
};

router.post('/partner-admin/passkey/start', rateLimit(STEP_LIMITS, 'padmin-pk:'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const rp = rpOf(req);
  if (!rp) return res.status(400).json({ error: 'origin' });
  try {
    const r = await A.passkeyStart(String((req.body && req.body.ticket) || ''), rp);
    return r.error ? res.status(401).json(r) : res.json(r);
  } catch (err) { return fail(res, err, 'passkey/start'); }
});
router.post('/partner-admin/passkey/finish', rateLimit(STEP_LIMITS, 'padmin-pk:'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const rp = rpOf(req);
  if (!rp) return res.status(400).json({ error: 'origin' });
  try {
    const r = await A.passkeyFinish(String((req.body && req.body.ticket) || ''), req.body && req.body.response, rp);
    return r.error ? res.status(401).json(r) : signedIn(res, r);
  } catch (err) { return fail(res, err, 'passkey/finish'); }
});

// Passkey alone: no email, no organization named.
router.post('/partner-admin/quick/:step', rateLimit(STEP_LIMITS, 'padmin-quick:'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const rp = rpOf(req);
  if (!rp) return res.status(400).json({ error: 'origin' });
  try {
    if (req.params.step === 'start') return res.json(await A.quickStart(rp));
    if (req.params.step !== 'finish') return res.status(404).json({ error: 'not_found' });
    const r = await A.quickFinish(req.body && req.body.response, rp);
    return r.error ? res.status(401).json(r) : signedIn(res, r);
  } catch (err) { return fail(res, err, 'quick'); }
});

// A second way in, added while signed in (a passkey, or the app as a backup).
const BACKUP = {
  'passkey/start': (req, rp) => A.addPasskeyStart(req, rp),
  'passkey/finish': (req, rp) => A.addPasskeyFinish(req, req.body && req.body.response, rp),
  'app/start': req => A.addAppStart(req),
  'app/finish': req => A.addAppFinish(req, req.body && req.body.code),
};
router.post('/partner-admin/backup/:kind/:step', rateLimit(STEP_LIMITS, 'padmin-bk:'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const fn = BACKUP[`${req.params.kind}/${req.params.step}`];
  if (!fn) return res.status(404).json({ error: 'not_found' });
  const rp = rpOf(req);
  if (req.params.kind === 'passkey' && !rp) return res.status(400).json({ error: 'origin' });
  try {
    const r = await fn(req, rp);
    if (!r) return res.status(401).json({ error: 'signed_out' });
    return r.error ? res.status(400).json(r) : res.json(r);
  } catch (err) { return fail(res, err, 'backup'); }
});

router.get('/partner-admin/me', rateLimit(EDIT_LIMITS, 'padmin-me:'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const s = await A.sessionOf(req);
    if (!A.covers(s, String(req.query.partner || ''))) return res.status(401).json({ error: 'signed_out' });
    return res.json({ email: s.email, methods: await A.methodsOfSession(req) });
  } catch (err) { return fail(res, err, 'me'); }
});

router.post('/partner-admin/signout', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { await A.endSession(req); } catch (_) { /* gone already */ }
  A.setCookie(res, '', 0);
  return res.json({ ok: true });
});

router.get('/partner-admin/content', rateLimit(EDIT_LIMITS, 'padmin-read:'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const partner = partnerOf(req.query.partner);
  try {
    const s = await A.sessionOf(req);
    if (!partner || !A.covers(s, partner.id)) return res.status(401).json({ error: 'signed_out' });
    return res.json({ items: await C.readAll(partner.id), versions: await C.latestAll(partner.id) });
  } catch (err) { return fail(res, err, 'read'); }
});

// Domains a public link may use: partners.json `domains` and every admin's email domain.
async function allowedHosts(partner) {
  const ids = [partner.id, partner.parentId].filter(Boolean);
  const r = await q('SELECT DISTINCT split_part(email, \'@\', 2) AS d FROM partner_admins WHERE partner_id = ANY($1)', [ids]);
  return [...(partner.domains || []), ...r.rows.map(x => x.d)].map(d => String(d).toLowerCase().replace(/^www\./, ''));
}

async function change(req, res, data) {
  const partner = partnerOf((req.body && req.body.partner) || req.query.partner);
  const item = req.params.item;
  if (!C.EDITABLE[item]) return res.status(404).json({ error: 'item' });
  const s = await A.sessionOf(req);
  if (!partner || !A.covers(s, partner.id)) return res.status(401).json({ error: 'signed_out' });
  // Someone else saved since this editor opened the item: say who, save nothing.
  const base = (req.body && req.body.base) ?? req.query.base;
  if (base !== undefined) {
    const latest = await C.latest(partner.id, item);
    if (latest && latest.version > Number(base)) return res.status(409).json({ error: 'conflict', by: latest.updated_by, at: latest.updated_at });
  }
  let clean = null;
  if (data !== null) {
    const r = C.clean(item, data, { allowedHosts: await allowedHosts(partner) });
    if (r.error) return res.status(400).json({ error: 'invalid', detail: r.error });
    clean = r.data;
  }
  const version = await C.save(partner.id, item, clean, s.email);
  logMetric('partner_admin_edit', { partner: partner.id, item, reset: data === null });
  // The owner hears about every change (owner, 2026-11-30: live at once, you're told).
  mail(OWNER(), `${partner.name} changed "${item}"${data === null ? ' (back to default)' : ''}`,
    `${s.email} ${data === null ? 'reset' : 'saved'} "${item}" for ${partner.name} (${partner.id}), version ${version}.\n\n${clean ? JSON.stringify(clean, null, 2).slice(0, 6000) : 'Back to DeftBrain\'s default.'}\n\nUndo: POST /api/metrics/partner-content/restore { partner, item, version } with an earlier version.`,
    s.email).catch(() => {});
  return res.json({ ok: true, version, data: clean });
}
router.put('/partner-admin/content/:item', rateLimit(EDIT_LIMITS, 'padmin-edit:'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { return await change(req, res, (req.body && req.body.data) || {}); } catch (err) { return fail(res, err, 'save'); }
});
router.delete('/partner-admin/content/:item', rateLimit(EDIT_LIMITS, 'padmin-edit:'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { return await change(req, res, null); } catch (err) { return fail(res, err, 'reset'); }
});

// Public: what the organization changed on its public pages. A minute's cache
// so an edit shows quickly; no database means DeftBrain's defaults (empty).
router.get('/partner-content', rateLimit({ perMinute: 120, perDay: 5000 }, 'pcontent:'), async (req, res) => {
  const partner = partnerOf(req.query.partner);
  if (!partner) return res.set('Cache-Control', 'public, max-age=300').json({ items: {} });
  try {
    const items = await C.readAll(partner.id, { publicOnly: true });
    // An uploaded logo goes out as its own address (cached, and usable in embed code), not inline.
    const page = items['partner-page'];
    if (page && page.logo) items['partner-page'] = { ...items['partner-page'], logo: logoUrl(partner.id, page.logo) };
    if (page && page.badges) items['partner-page'] = { ...items['partner-page'], badges: page.badges.map((b, i) => (/^data:/.test(b.src) ? { ...b, src: logoUrl(partner.id, b.src, i) } : b)) };
    return res.set('Cache-Control', 'public, max-age=60').json({ items });
  } catch (err) {
    if (err && err.code === 'NO_DB') return res.set('Cache-Control', 'public, max-age=60').json({ items: {} });
    return fail(res, err, 'public');
  }
});

// Public: an organization's uploaded logo. The address carries a hash of the
// picture, so a new upload is a new address and this one can be cached a day.
const logoUrl = (id, dataUri, badge) => `/api/partner-logo?partner=${encodeURIComponent(id)}${badge === undefined ? '' : `&badge=${badge}`}&v=${crypto.createHash('sha1').update(dataUri).digest('hex').slice(0, 10)}`;
router.get('/partner-logo', rateLimit({ perMinute: 120, perDay: 5000 }, 'plogo:'), async (req, res) => {
  const partner = partnerOf(req.query.partner);
  if (!partner) return res.status(404).end();
  try {
    const page = (await C.readAll(partner.id, { publicOnly: true }))['partner-page'];
    // ?badge=N: the Nth footer badge; otherwise the logo.
    const src = page && (req.query.badge !== undefined ? ((page.badges || [])[Number(req.query.badge)] || {}).src : page.logo);
    const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(src || '');
    if (!m) return res.status(404).end();
    return res.set({ 'Content-Type': m[1], 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' }).send(Buffer.from(m[2], 'base64'));
  } catch (err) { return res.status(err && err.code === 'NO_DB' ? 404 : 500).end(); }
});

module.exports = router;
