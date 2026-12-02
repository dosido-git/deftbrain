/* global BigInt, globalThis */
// Organization admin sign-in (owner, 2026-11-30): an emailed 6-digit code, then
// a passkey (WebAuthn, since 2026-12-01) or a code from an authenticator app
// (TOTP, RFC 6238). Since 2026-12-02 a device that already holds a passkey
// signs in with the passkey alone (quickStart/quickFinish): the browser offers
// the saved passkey, and the passkey says which admin and organization it is. The first sign-in sets up one of the two; the other can be
// added as a backup only while signed in, so an emailed code alone never adds a
// way in to an account that already has one. No passwords. Admins are added by
// the owner (scripts/partner-admins.js).
//
// Stored: admin email, the TOTP secret (AES-256-GCM, key derived from
// PRICING_CODE_SECRET), passkey public keys, and SHA-256 hashes of every code,
// ticket and session token, never the tokens themselves.
const crypto = require('crypto');
// Node 18 has no global WebCrypto, which @simplewebauthn/server needs.
if (!globalThis.crypto) globalThis.crypto = crypto.webcrypto;
const W = require('@simplewebauthn/server');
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
// A lost phone or key: the owner clears the app and passkeys, and the next
// sign-in sets one up again.
async function resetAppCode(partnerId, email) {
  await q('UPDATE partner_admins SET totp_secret = NULL, totp_confirmed = FALSE WHERE partner_id = $1 AND email = $2', [partnerId, normEmail(email)]);
  await q('DELETE FROM admin_passkeys WHERE admin_id IN (SELECT id FROM partner_admins WHERE partner_id = $1 AND email = $2)', [partnerId, normEmail(email)]);
  await q('DELETE FROM admin_sessions WHERE admin_id IN (SELECT id FROM partner_admins WHERE partner_id = $1 AND email = $2)', [partnerId, normEmail(email)]);
}
const PASSKEYS = '(SELECT count(*) FROM admin_passkeys p WHERE p.admin_id = a.id)::int AS passkeys';
async function methodsOf(adminId) {
  const r = await q(`SELECT totp_confirmed, ${PASSKEYS} FROM partner_admins a WHERE id = $1`, [adminId]);
  return { app: Boolean(r.rows[0] && r.rows[0].totp_confirmed), passkeys: r.rows[0] ? r.rows[0].passkeys : 0 };
}
async function listAdmins(partnerId) {
  const r = partnerId
    ? await q(`SELECT partner_id, email, totp_confirmed, ${PASSKEYS}, last_login FROM partner_admins a WHERE partner_id = $1 ORDER BY email`, [partnerId])
    : await q(`SELECT partner_id, email, totp_confirmed, ${PASSKEYS}, last_login FROM partner_admins a ORDER BY partner_id, email`);
  return r.rows;
}

// Every organization this address is an admin of (the /partners/sign-in page,
// where nobody has said which organization).
async function adminsByEmail(email) {
  return (await q('SELECT * FROM partner_admins WHERE email = $1 ORDER BY partner_id', [normEmail(email)])).rows;
}

// ── Step 1: emailed code ────────────────────────────────────────────────────
// Returns the code to email, or null when there is no such admin (the caller
// answers the same either way, so nobody can test which emails are admins).
// With no partnerId, one code goes to every organization the address is an
// admin of; checkEmailCode then asks which one.
async function startSignIn(partnerId, email) {
  const admins = partnerId ? [await findAdmin(partnerId, email)].filter(Boolean) : await adminsByEmail(email);
  if (!admins.length) return null;
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  for (const admin of admins) {
    await q('DELETE FROM admin_codes WHERE admin_id = $1', [admin.id]);
    await q(`INSERT INTO admin_codes (admin_id, code_hash, expires_at) VALUES ($1, $2, now() + interval '${CODE_MIN} minutes')`, [admin.id, sha(`${admin.id}:${code}`)]);
  }
  return { code, admin: admins[0], partnerIds: admins.map(a => a.partner_id) };
}

// Checks the emailed code; on success a short ticket for the app step, plus,
// the first time, a new secret to add to the authenticator app.
async function checkEmailCode(partnerId, email, code) {
  if (!partnerId) {
    // No organization named: one admin goes straight on; several get a choice,
    // shown only once the code is right, and the code stays usable for it.
    const admins = await adminsByEmail(email);
    if (admins.length === 1) return checkEmailCode(admins[0].partner_id, email, code);
    if (!admins.length) return { error: 'wrong' };
    const first = admins[0];
    const r = await q('SELECT * FROM admin_codes WHERE admin_id = $1 AND expires_at > now()', [first.id]);
    const row = r.rows[0];
    if (!row) return { error: 'expired' };
    if (row.attempts >= MAX_ATTEMPTS) return { error: 'locked' };
    const given = sha(`${first.id}:${String(code || '').replace(/\s/g, '')}`);
    if (!crypto.timingSafeEqual(Buffer.from(given), Buffer.from(row.code_hash))) {
      await q('UPDATE admin_codes SET attempts = attempts + 1 WHERE admin_id = ANY($1)', [admins.map(a => a.id)]);
      return { error: 'wrong' };
    }
    return { choose: admins.map(a => a.partner_id) };
  }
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
  // Used: gone for every organization it was sent for.
  await q('DELETE FROM admin_codes WHERE admin_id IN (SELECT id FROM partner_admins WHERE email = $1)', [admin.email]);
  const t = token();
  const m = await methodsOf(admin.id);
  // Only an account with neither method may set one up here (see the top).
  let pending = null;
  if (!m.app && !m.passkeys) pending = base32(crypto.randomBytes(20));
  await q(`INSERT INTO admin_tickets (token_hash, admin_id, pending_secret, expires_at) VALUES ($1, $2, $3, now() + interval '${TICKET_MIN} minutes')`, [sha(t), admin.id, pending ? seal(pending) : null]);
  const label = encodeURIComponent(`${ISSUER}:${admin.email}`);
  return {
    ticket: t,
    partner: admin.partner_id,
    methods: { passkey: m.passkeys > 0, app: m.app },
    enroll: pending ? { secret: pending, uri: `otpauth://totp/${label}?secret=${pending}&issuer=${ISSUER}&algorithm=SHA1&digits=6&period=30` } : null,
  };
}

// ── Step 2: authenticator app ───────────────────────────────────────────────
async function ticketRow(ticket) {
  const r = await q('SELECT t.*, a.partner_id, a.email, a.totp_secret FROM admin_tickets t JOIN partner_admins a ON a.id = t.admin_id WHERE t.token_hash = $1 AND t.expires_at > now()', [sha(ticket)]);
  return r.rows[0] || null;
}
async function openSession(row) {
  await q('DELETE FROM admin_tickets WHERE token_hash = $1', [row.token_hash]);
  await q('UPDATE partner_admins SET last_login = now() WHERE id = $1', [row.admin_id]);
  const session = token();
  await q('INSERT INTO admin_sessions (token_hash, admin_id, partner_id) VALUES ($1, $2, $3)', [sha(session), row.admin_id, row.partner_id]);
  return { session, partnerId: row.partner_id, email: row.email };
}
async function checkAppCode(ticket, code) {
  const row = await ticketRow(ticket);
  if (!row) return { error: 'expired' };
  if (row.attempts >= MAX_ATTEMPTS) return { error: 'locked' };
  const secret = row.pending_secret ? open(row.pending_secret) : row.totp_secret ? open(row.totp_secret) : null;
  if (!secret || !totpOk(secret, code)) {
    await q('UPDATE admin_tickets SET attempts = attempts + 1 WHERE token_hash = $1', [row.token_hash]);
    return { error: 'wrong' };
  }
  if (row.pending_secret) await q('UPDATE partner_admins SET totp_secret = $1, totp_confirmed = TRUE WHERE id = $2', [row.pending_secret, row.admin_id]);
  return openSession(row);
}

// ── Step 2: passkey ─────────────────────────────────────────────────────────
// rp = { rpID, origin }, from the route (the site's own origin only).
const passkeysOf = async adminId => (await q('SELECT * FROM admin_passkeys WHERE admin_id = $1', [adminId])).rows;
const asDescriptor = p => ({ id: p.cred_id, transports: p.transports ? p.transports.split(',') : undefined });
// The organization is in the name, so someone who is an admin at two can tell
// their saved passkeys apart when the browser offers them.
function registrationOptions(adminId, email, existing, rp, partnerId) {
  const name = partnerId ? `${email} (${partnerId})` : email;
  return W.generateRegistrationOptions({
    rpName: ISSUER, rpID: rp.rpID, userName: name, userDisplayName: name,
    userID: new TextEncoder().encode(`admin-${adminId}`),
    attestationType: 'none',
    excludeCredentials: existing.map(asDescriptor),
    authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
  });
}
// Verifies a new passkey and stores it; false when it doesn't check out.
async function storePasskey(adminId, challenge, response, rp) {
  const v = await W.verifyRegistrationResponse({ response, expectedChallenge: challenge, expectedOrigin: rp.origin, expectedRPID: rp.rpID, requireUserVerification: false }).catch(() => null);
  if (!v || !v.verified) return false;
  const cred = v.registrationInfo.credential;
  await q('INSERT INTO admin_passkeys (admin_id, cred_id, public_key, counter, transports, last_used) VALUES ($1, $2, $3, $4, $5, now())',
    [adminId, cred.id, Buffer.from(cred.publicKey).toString('base64url'), cred.counter || 0, (cred.transports || []).join(',') || null]);
  return true;
}

// Sign-in: a passkey prompt for an account that has one; set one up for an
// account with no method yet; none for an app-only account.
async function passkeyStart(ticket, rp) {
  const row = await ticketRow(ticket);
  if (!row) return { error: 'expired' };
  if (row.attempts >= MAX_ATTEMPTS) return { error: 'locked' };
  const keys = await passkeysOf(row.admin_id);
  const m = await methodsOf(row.admin_id);
  let mode; let options;
  if (keys.length) { mode = 'signin'; options = await W.generateAuthenticationOptions({ rpID: rp.rpID, allowCredentials: keys.map(asDescriptor), userVerification: 'preferred' }); }
  else if (!m.app) { mode = 'setup'; options = await registrationOptions(row.admin_id, row.email, [], rp, row.partner_id); }
  else return { error: 'no_passkey' };
  await q('UPDATE admin_tickets SET challenge = $1 WHERE token_hash = $2', [options.challenge, row.token_hash]);
  return { mode, options };
}
async function passkeyFinish(ticket, response, rp) {
  const row = await ticketRow(ticket);
  if (!row || !row.challenge) return { error: 'expired' };
  if (row.attempts >= MAX_ATTEMPTS) return { error: 'locked' };
  await q('UPDATE admin_tickets SET challenge = NULL WHERE token_hash = $1', [row.token_hash]); // one use per prompt
  const keys = await passkeysOf(row.admin_id);
  let ok = false;
  if (keys.length) {
    const key = keys.find(k => k.cred_id === (response && response.id));
    const v = key && await W.verifyAuthenticationResponse({
      response, expectedChallenge: row.challenge, expectedOrigin: rp.origin, expectedRPID: rp.rpID, requireUserVerification: false,
      credential: { id: key.cred_id, publicKey: new Uint8Array(Buffer.from(key.public_key, 'base64url')), counter: Number(key.counter), transports: asDescriptor(key).transports },
    }).catch(() => null);
    ok = Boolean(v && v.verified);
    if (ok) await q('UPDATE admin_passkeys SET counter = $1, last_used = now() WHERE id = $2', [v.authenticationInfo.newCounter, key.id]);
  } else if (!(await methodsOf(row.admin_id)).app) {
    ok = await storePasskey(row.admin_id, row.challenge, response, rp);
  }
  if (!ok) {
    await q('UPDATE admin_tickets SET attempts = attempts + 1 WHERE token_hash = $1', [row.token_hash]);
    return { error: 'passkey' };
  }
  return openSession(row);
}

// ── Passkey alone, on a device that has one ─────────────────────────────────
// No email and no organization: the browser offers whichever passkeys it holds
// for this site, and the one chosen names its admin. A challenge works once.
async function quickStart(rp) {
  const options = await W.generateAuthenticationOptions({ rpID: rp.rpID, userVerification: 'preferred' });
  await q('DELETE FROM admin_challenges WHERE expires_at < now()');
  await q(`INSERT INTO admin_challenges (challenge, expires_at) VALUES ($1, now() + interval '${TICKET_MIN} minutes')`, [options.challenge]);
  return { options };
}
async function quickFinish(response, rp) {
  const key = response && typeof response.id === 'string'
    ? (await q('SELECT p.*, a.partner_id, a.email FROM admin_passkeys p JOIN partner_admins a ON a.id = p.admin_id WHERE p.cred_id = $1', [response.id])).rows[0]
    : null;
  if (!key) return { error: 'unknown_passkey' };
  const used = async c => (await q('DELETE FROM admin_challenges WHERE challenge = $1 AND expires_at > now()', [c])).rowCount === 1;
  const v = await W.verifyAuthenticationResponse({
    response, expectedChallenge: used, expectedOrigin: rp.origin, expectedRPID: rp.rpID, requireUserVerification: false,
    credential: { id: key.cred_id, publicKey: new Uint8Array(Buffer.from(key.public_key, 'base64url')), counter: Number(key.counter), transports: asDescriptor(key).transports },
  }).catch(() => null);
  if (!v || !v.verified) return { error: 'passkey' };
  await q('UPDATE admin_passkeys SET counter = $1, last_used = now() WHERE id = $2', [v.authenticationInfo.newCounter, key.id]);
  return openSession({ token_hash: null, admin_id: key.admin_id, partner_id: key.partner_id, email: key.email });
}

// ── Adding a backup while signed in ─────────────────────────────────────────
async function addPasskeyStart(req, rp) {
  const s = await liveSession(req);
  if (!s) return null;
  const options = await registrationOptions(s.admin_id, s.email, await passkeysOf(s.admin_id), rp, s.partner_id);
  await q('UPDATE admin_sessions SET challenge = $1 WHERE token_hash = $2', [options.challenge, s.token_hash]);
  return { options };
}
async function addPasskeyFinish(req, response, rp) {
  const s = await liveSession(req);
  if (!s) return null;
  if (!s.challenge) return { error: 'expired' };
  await q('UPDATE admin_sessions SET challenge = NULL WHERE token_hash = $1', [s.token_hash]);
  return (await storePasskey(s.admin_id, s.challenge, response, rp)) ? { ok: true } : { error: 'passkey' };
}
async function addAppStart(req) {
  const s = await liveSession(req);
  if (!s) return null;
  if ((await methodsOf(s.admin_id)).app) return { error: 'already' };
  const secret = base32(crypto.randomBytes(20));
  await q('UPDATE admin_sessions SET pending_secret = $1 WHERE token_hash = $2', [seal(secret), s.token_hash]);
  const label = encodeURIComponent(`${ISSUER}:${s.email}`);
  return { enroll: { secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=${ISSUER}&algorithm=SHA1&digits=6&period=30` } };
}
async function addAppFinish(req, code) {
  const s = await liveSession(req);
  if (!s) return null;
  if (!s.pending_secret) return { error: 'expired' };
  if (!totpOk(open(s.pending_secret), code)) return { error: 'wrong' };
  await q('UPDATE partner_admins SET totp_secret = $1, totp_confirmed = TRUE WHERE id = $2', [s.pending_secret, s.admin_id]);
  await q('UPDATE admin_sessions SET pending_secret = NULL WHERE token_hash = $1', [s.token_hash]);
  return { ok: true };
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
async function liveSession(req) {
  const t = cookieOf(req);
  if (!t) return null;
  const r = await q(`UPDATE admin_sessions s SET last_seen = now() FROM partner_admins a
    WHERE s.token_hash = $1 AND a.id = s.admin_id AND s.last_seen > now() - interval '${IDLE_MIN} minutes' AND s.created_at > now() - interval '${MAX_HOURS} hours'
    RETURNING s.token_hash, s.admin_id, s.partner_id, s.challenge, s.pending_secret, a.email`, [sha(t)]);
  return r.rows[0] || null;
}
async function sessionOf(req) {
  const s = await liveSession(req);
  return s ? { partnerId: s.partner_id, email: s.email } : null;
}
// What the signed-in admin can sign in with, for the Admin page.
async function methodsOfSession(req) {
  const s = await liveSession(req);
  return s ? methodsOf(s.admin_id) : null;
}
async function endSession(req) {
  const t = cookieOf(req);
  if (t) await q('DELETE FROM admin_sessions WHERE token_hash = $1', [sha(t)]);
}
// May this session act for the page's partner? A consortium admin covers its members.
const covers = (s, partnerId) => Boolean(s) && (s.partnerId === partnerId || String(partnerId).startsWith(`${s.partnerId}/`));

module.exports = {
  addAdmin, removeAdmin, resetAppCode, listAdmins, startSignIn, checkEmailCode, checkAppCode,
  passkeyStart, passkeyFinish, quickStart, quickFinish, addPasskeyStart, addPasskeyFinish, addAppStart, addAppFinish, methodsOfSession,
  sessionOf, endSession, setCookie, covers, normEmail, EMAIL_RE, MAX_HOURS,
  _totpAt: totpAt, _totpOk: totpOk, _base32: base32,
};
