/* global BigInt */
// Organization admin sign-in (owner, 2026-11-30): an emailed 6-digit code, then
// a code from an authenticator app (TOTP, RFC 6238), set up on first sign-in.
// No passwords. Admins are added by the owner (scripts/partner-admins.js).
//
// Stored: admin email, the TOTP secret (AES-256-GCM, key derived from
// PRICING_CODE_SECRET), and SHA-256 hashes of every code, ticket and session
// token, never the tokens themselves.
const crypto = require('crypto');
const { q } = require('./db');

const CODE_MIN = 10;          // emailed code lifetime
const TICKET_MIN = 10;        // between the emailed code and the app code
const MAX_ATTEMPTS = 5;       // per code or ticket
const IDLE_MIN = 60;          // session ends after an hour without use
const MAX_HOURS = 12;         // and after 12 hours in any case
const COOKIE = 'db_admin';
const ISSUER = 'DeftBrain';

const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const token = () => crypto.randomBytes(32).toString('base64url');
const normEmail = e => String(e || '').trim().toLowerCase().slice(0, 254);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// ── TOTP ────────────────────────────────────────────────────────────────────
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(buf) {
  let bits = 0; let value = 0; let out = '';
  for (const b of buf) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function unbase32(s) {
  let bits = 0; let value = 0; const out = [];
  for (const ch of String(s).replace(/=+$/, '').toUpperCase()) {
    const i = B32.indexOf(ch); if (i < 0) continue;
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function totpAt(secret, counter) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', unbase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
// One step either side covers a phone clock that is up to 30 seconds off.
function totpOk(secret, code, now = Date.now()) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return false;
  const t = Math.floor(now / 30000);
  return [t - 1, t, t + 1].some(n => crypto.timingSafeEqual(Buffer.from(totpAt(secret, n)), Buffer.from(c)));
}

// ── Secret encryption ───────────────────────────────────────────────────────
function key() {
  const s = process.env.PRICING_CODE_SECRET;
  if (!s) { const e = new Error('no secret'); e.code = 'NO_SECRET'; throw e; }
  return crypto.hkdfSync('sha256', s, 'deftbrain', 'partner-admin-totp', 32);
}
function seal(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(key()), iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), body].map(b => b.toString('base64url')).join('.');
}
function open(sealed) {
  const [iv, tag, body] = String(sealed).split('.').map(p => Buffer.from(p, 'base64url'));
  const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(key()), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString('utf8');
}

// ── Admins ──────────────────────────────────────────────────────────────────
// An admin of a consortium can also sign in to each member's admin.
async function findAdmin(partnerId, email) {
  const parent = String(partnerId).split('/')[0];
  const r = await q('SELECT * FROM partner_admins WHERE email = $1 AND (partner_id = $2 OR partner_id = $3) ORDER BY partner_id = $2 DESC LIMIT 1', [normEmail(email), partnerId, parent]);
  return r.rows[0] || null;
}
async function addAdmin(partnerId, email) {
  const e = normEmail(email);
  if (!EMAIL_RE.test(e)) throw new Error('bad email');
  await q('INSERT INTO partner_admins (partner_id, email) VALUES ($1, $2) ON CONFLICT (partner_id, email) DO NOTHING', [partnerId, e]);
}
async function removeAdmin(partnerId, email) {
  await q('DELETE FROM partner_admins WHERE partner_id = $1 AND email = $2', [partnerId, normEmail(email)]);
}
// A lost phone: the owner clears the app, and the next sign-in sets it up again.
async function resetAppCode(partnerId, email) {
  await q('UPDATE partner_admins SET totp_secret = NULL, totp_confirmed = FALSE WHERE partner_id = $1 AND email = $2', [partnerId, normEmail(email)]);
  await q('DELETE FROM admin_sessions WHERE admin_id IN (SELECT id FROM partner_admins WHERE partner_id = $1 AND email = $2)', [partnerId, normEmail(email)]);
}
async function listAdmins(partnerId) {
  const r = partnerId
    ? await q('SELECT partner_id, email, totp_confirmed, last_login FROM partner_admins WHERE partner_id = $1 ORDER BY email', [partnerId])
    : await q('SELECT partner_id, email, totp_confirmed, last_login FROM partner_admins ORDER BY partner_id, email');
  return r.rows;
}

// ── Step 1: emailed code ────────────────────────────────────────────────────
// Returns the code to email, or null when there is no such admin (the caller
// answers the same either way, so nobody can test which emails are admins).
async function startSignIn(partnerId, email) {
  const admin = await findAdmin(partnerId, email);
  if (!admin) return null;
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  await q('DELETE FROM admin_codes WHERE admin_id = $1', [admin.id]);
  await q(`INSERT INTO admin_codes (admin_id, code_hash, expires_at) VALUES ($1, $2, now() + interval '${CODE_MIN} minutes')`, [admin.id, sha(`${admin.id}:${code}`)]);
  return { code, admin };
}

// Checks the emailed code; on success a short ticket for the app step, plus,
// the first time, a new secret to add to the authenticator app.
async function checkEmailCode(partnerId, email, code) {
  const admin = await findAdmin(partnerId, email);
  if (!admin) return { error: 'wrong' };
  const r = await q('SELECT * FROM admin_codes WHERE admin_id = $1 AND expires_at > now()', [admin.id]);
  const row = r.rows[0];
  if (!row) return { error: 'expired' };
  if (row.attempts >= MAX_ATTEMPTS) return { error: 'locked' };
  const given = sha(`${admin.id}:${String(code || '').replace(/\s/g, '')}`);
  if (!crypto.timingSafeEqual(Buffer.from(given), Buffer.from(row.code_hash))) {
    await q('UPDATE admin_codes SET attempts = attempts + 1 WHERE id = $1', [row.id]);
    return { error: 'wrong' };
  }
  await q('DELETE FROM admin_codes WHERE admin_id = $1', [admin.id]);
  const t = token();
  let pending = null;
  if (!admin.totp_confirmed) pending = base32(crypto.randomBytes(20));
  await q(`INSERT INTO admin_tickets (token_hash, admin_id, pending_secret, expires_at) VALUES ($1, $2, $3, now() + interval '${TICKET_MIN} minutes')`, [sha(t), admin.id, pending ? seal(pending) : null]);
  const label = encodeURIComponent(`${ISSUER}:${admin.email}`);
  return {
    ticket: t,
    enroll: pending ? { secret: pending, uri: `otpauth://totp/${label}?secret=${pending}&issuer=${ISSUER}&algorithm=SHA1&digits=6&period=30` } : null,
  };
}

// ── Step 2: authenticator app ───────────────────────────────────────────────
async function checkAppCode(ticket, code) {
  const r = await q('SELECT t.*, a.partner_id, a.email, a.totp_secret FROM admin_tickets t JOIN partner_admins a ON a.id = t.admin_id WHERE t.token_hash = $1 AND t.expires_at > now()', [sha(ticket)]);
  const row = r.rows[0];
  if (!row) return { error: 'expired' };
  if (row.attempts >= MAX_ATTEMPTS) return { error: 'locked' };
  const secret = row.pending_secret ? open(row.pending_secret) : row.totp_secret ? open(row.totp_secret) : null;
  if (!secret || !totpOk(secret, code)) {
    await q('UPDATE admin_tickets SET attempts = attempts + 1 WHERE token_hash = $1', [row.token_hash]);
    return { error: 'wrong' };
  }
  if (row.pending_secret) await q('UPDATE partner_admins SET totp_secret = $1, totp_confirmed = TRUE WHERE id = $2', [row.pending_secret, row.admin_id]);
  await q('DELETE FROM admin_tickets WHERE token_hash = $1', [row.token_hash]);
  await q('UPDATE partner_admins SET last_login = now() WHERE id = $1', [row.admin_id]);
  const session = token();
  await q('INSERT INTO admin_sessions (token_hash, admin_id, partner_id) VALUES ($1, $2, $3)', [sha(session), row.admin_id, row.partner_id]);
  return { session, partnerId: row.partner_id, email: row.email };
}

// ── Sessions ────────────────────────────────────────────────────────────────
const cookieOf = req => {
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(req.headers.cookie || '');
  return m ? m[1] : null;
};
function setCookie(res, value, maxAgeSec) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.append('Set-Cookie', `${COOKIE}=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${secure}`);
}
// The signed-in admin, or null. Touches last_seen, so the idle limit restarts.
async function sessionOf(req) {
  const t = cookieOf(req);
  if (!t) return null;
  const r = await q(`UPDATE admin_sessions s SET last_seen = now() FROM partner_admins a
    WHERE s.token_hash = $1 AND a.id = s.admin_id AND s.last_seen > now() - interval '${IDLE_MIN} minutes' AND s.created_at > now() - interval '${MAX_HOURS} hours'
    RETURNING s.partner_id, a.email`, [sha(t)]);
  return r.rows[0] ? { partnerId: r.rows[0].partner_id, email: r.rows[0].email } : null;
}
async function endSession(req) {
  const t = cookieOf(req);
  if (t) await q('DELETE FROM admin_sessions WHERE token_hash = $1', [sha(t)]);
}
// May this session act for the page's partner? A consortium admin covers its members.
const covers = (s, partnerId) => Boolean(s) && (s.partnerId === partnerId || String(partnerId).startsWith(`${s.partnerId}/`));

module.exports = {
  addAdmin, removeAdmin, resetAppCode, listAdmins, startSignIn, checkEmailCode, checkAppCode,
  sessionOf, endSession, setCookie, covers, normEmail, EMAIL_RE, MAX_HOURS,
  _totpAt: totpAt, _totpOk: totpOk, _base32: base32,
};
