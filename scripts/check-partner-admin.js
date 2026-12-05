#!/usr/bin/env node
// Self-check for organization admin sign-in and editing (owner, 2026-11-30):
// runs the real SQL on an in-process Postgres (PGlite), no network, no cost.
//   node scripts/check-partner-admin.js
const assert = require('assert');
process.env.PRICING_CODE_SECRET = process.env.PRICING_CODE_SECRET || 'test-secret';

(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { setDb } = require('../backend/lib/db');
  setDb(new PGlite());
  const A = require('../backend/lib/partnerAdmin');
  const C = require('../backend/lib/partnerContent');

  // TOTP matches RFC 6238's SHA-1 test vector (secret "12345678901234567890").
  const rfc = A._base32(Buffer.from('12345678901234567890'));
  assert.strictEqual(A._totpAt(rfc, Math.floor(59 / 30)), '287082');
  assert.ok(A._totpOk(rfc, '287082', 59000));
  assert.ok(!A._totpOk(rfc, '287083', 59000));

  // Not an admin: no code, and the caller answers the same.
  assert.strictEqual(await A.startSignIn('acme', 'nobody@acme.org'), null);

  await A.addAdmin('acme', 'Ann@Acme.org');
  const s1 = await A.startSignIn('acme', 'ann@acme.org');
  assert.ok(/^\d{6}$/.test(s1.code));
  assert.deepStrictEqual(await A.checkEmailCode('acme', 'ann@acme.org', '000000' === s1.code ? '111111' : '000000'), { error: 'wrong' });
  const t1 = await A.checkEmailCode('acme', 'ann@acme.org', s1.code);
  assert.ok(t1.ticket && t1.enroll && t1.enroll.uri.startsWith('otpauth://totp/'));
  // A used code can't be used again.
  assert.deepStrictEqual(await A.checkEmailCode('acme', 'ann@acme.org', s1.code), { error: 'expired' });
  assert.deepStrictEqual(await A.checkAppCode(t1.ticket, '000000' === A._totpAt(t1.enroll.secret, Math.floor(Date.now() / 30000)) ? '111111' : '000000'), { error: 'wrong' });
  const done = await A.checkAppCode(t1.ticket, A._totpAt(t1.enroll.secret, Math.floor(Date.now() / 30000)));
  assert.ok(done.session && done.partnerId === 'acme');

  // The cookie finds the session; a consortium admin covers its members only.
  const req = { headers: { cookie: `x=1; db_admin=${done.session}` } };
  const sess = await A.sessionOf(req);
  assert.deepStrictEqual(sess, { partnerId: 'acme', email: 'ann@acme.org' });
  assert.ok(A.covers(sess, 'acme') && A.covers(sess, 'acme/branch') && !A.covers(sess, 'acmex'));
  assert.strictEqual(await A.sessionOf({ headers: { cookie: 'db_admin=nope' } }), null);

  // Second sign-in: the app is set up, so no new secret.
  const s2 = await A.startSignIn('acme', 'ann@acme.org');
  const t2 = await A.checkEmailCode('acme', 'ann@acme.org', s2.code);
  assert.strictEqual(t2.enroll, null);

  // Five wrong codes lock the code.
  const s3 = await A.startSignIn('acme', 'ann@acme.org');
  const wrong = s3.code === '999999' ? '888888' : '999999';
  for (let i = 0; i < 5; i++) await A.checkEmailCode('acme', 'ann@acme.org', wrong);
  assert.deepStrictEqual(await A.checkEmailCode('acme', 'ann@acme.org', s3.code), { error: 'locked' });

  await A.endSession(req);
  assert.strictEqual(await A.sessionOf(req), null);

  // Checks on what an admin saves.
  const ok = C.clean('help-line', { contacts: [{ label: 'Call us', phone: '1-800-555-0100' }, { label: 'Book', url: 'https://www.acme.org/book', urlText: 'Book a time' }] }, { allowedHosts: ['acme.org'] });
  assert.strictEqual(ok.data.contacts.length, 2);
  assert.ok(C.clean('help-line', { contacts: [{ label: 'x', url: 'https://evil.example/' }] }, { allowedHosts: ['acme.org'] }).error);
  assert.ok(!C.clean('help-line', { contacts: [{ label: 'x', url: 'https://deftbrain.com/BillRescue' }] }, { allowedHosts: ['acme.org'] }).error);
  assert.ok(C.clean('help-line', { contacts: [{ label: 'x', url: ['javascript', 'alert(1)'].join(':') }] }, { allowedHosts: ['acme.org'] }).error);
  assert.ok(C.clean('partner-page', { accent: 'red' }).error);
  // Logo uploads: real PNG kept, a mislabelled or SVG one refused, the default path skipped; website on own domain only.
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64');
  assert.ok(C.clean('partner-page', { logo: `data:image/png;base64,${png}` }).data.logo);
  assert.ok(C.clean('partner-page', { logo: `data:image/jpeg;base64,${png}` }).error);
  assert.ok(C.clean('partner-page', { logo: 'data:image/svg+xml;base64,PHN2Zz4=' }).error);
  assert.ok(C.clean('partner-page', { logo: `data:image/png;base64,${Buffer.alloc(300001, 0x89).toString('base64')}` }).error);
  assert.strictEqual(C.clean('partner-page', { logo: '/partners/acme.svg' }).data.logo, undefined);
  assert.ok(!C.clean('partner-page', { website: 'https://www.acme.org' }, { allowedHosts: ['acme.org'] }).error);
  assert.ok(C.clean('partner-page', { website: 'https://evil.example' }, { allowedHosts: ['acme.org'] }).error);
  assert.deepStrictEqual(C.clean('partner-page', { hours: 'Lobby: Mon–Fri 9–5\n\nSat 9–noon' }).data.hours, ['Lobby: Mon–Fri 9–5', 'Sat 9–noon']);
  // Footer badges: upload or own file, a description each, https links only.
  assert.ok(C.clean('partner-page', { badges: [{ src: `data:image/png;base64,${png}`, alt: 'Federally insured', url: 'https://www.ncua.gov' }, { src: '/partners/acme.svg', alt: 'Funder' }] }).data.badges.length === 2);
  assert.ok(C.clean('partner-page', { badges: [{ src: `data:image/png;base64,${png}` }] }).error);
  assert.ok(C.clean('partner-page', { badges: [{ src: 'https://evil.example/x.png', alt: 'x' }] }).error);
  assert.ok(C.clean('partner-page', { badges: [{ src: '/partners/acme.svg', alt: 'x', url: ['javascript', 'alert(1)'].join(':') }] }).error);
  assert.strictEqual(C.applyOwnPage({ name: 'x' }, { tagline: 't' }).tagline, 't');
  assert.ok(C.clean('partner-page', { tools: ['NotATool'] }).error);
  assert.ok(C.clean('bandwidth', { ipRanges: '203.0.113.0/24\n10.0.0.999' }).error);
  assert.deepStrictEqual(C.clean('bandwidth', { ipRanges: '203.0.113.0/24, 2001:db8::/32' }).data.ipRanges, ['203.0.113.0/24', '2001:db8::/32']);
  assert.strictEqual(C.clean('partner-page', { packageTitle: 'A\nB' }).data.packageTitle, 'A B');
  assert.ok(C.clean('handouts', { quantity: 99999 }).error);

  // Saved, read back, reset, and an earlier version restored.
  await C.save('acme', 'help-line', ok.data, 'ann@acme.org');
  await C.save('acme', 'emails', { shortEmail: 'Hi' }, 'ann@acme.org');
  assert.deepStrictEqual(Object.keys(await C.readAll('acme', { publicOnly: true })), ['help-line']);
  assert.strictEqual(Object.keys(await C.readAll('acme')).length, 2);
  await C.save('acme', 'help-line', null, 'ann@acme.org');
  assert.deepStrictEqual(await C.readAll('acme', { publicOnly: true }), {});
  const v = await C.restore('acme', 'help-line', 1, 'owner');
  assert.strictEqual(v, 3);
  assert.strictEqual((await C.readAll('acme', { publicOnly: true }))['help-line'].contacts[0].label, 'Call us');

  // ── Passkeys, with a software authenticator (ES256, "none" attestation) ──
  const rp = { rpID: 'deftbrain.com', origin: 'https://deftbrain.com' };
  const signIn = async (partner, email) => {
    const c = (await A.startSignIn(partner, email)).code;
    return A.checkEmailCode(partner, email, c);
  };
  // Bob is new: neither method yet, so he may set up either one.
  await A.addAdmin('acme', 'bob@acme.org');
  const b1 = await signIn('acme', 'bob@acme.org');
  assert.deepStrictEqual(b1.methods, { passkey: false, app: false });
  assert.ok(b1.enroll);
  const setup = await A.passkeyStart(b1.ticket, rp);
  assert.strictEqual(setup.mode, 'setup');
  const dev = authenticator();
  // A passkey made for another site is refused.
  assert.deepStrictEqual(await A.passkeyFinish(b1.ticket, dev.register(setup.options, { ...rp, origin: 'https://evil.example' }), rp), { error: 'passkey' });
  const setup2 = await A.passkeyStart(b1.ticket, rp);
  const bIn = await A.passkeyFinish(b1.ticket, dev.register(setup2.options, rp), rp);
  assert.ok(bIn.session && bIn.email === 'bob@acme.org');
  // Next time: a passkey prompt, and no way to add an app with the emailed code alone.
  const b2 = await signIn('acme', 'bob@acme.org');
  assert.deepStrictEqual(b2.methods, { passkey: true, app: false });
  assert.strictEqual(b2.enroll, null);
  assert.deepStrictEqual(await A.checkAppCode(b2.ticket, '123456'), { error: 'wrong' });
  const ask = await A.passkeyStart(b2.ticket, rp);
  assert.strictEqual(ask.mode, 'signin');
  // Replaying the earlier prompt's answer fails; the right answer signs in.
  const stale = dev.sign(setup2.options.challenge, rp);
  assert.deepStrictEqual(await A.passkeyFinish(b2.ticket, stale, rp), { error: 'passkey' });
  const ask2 = await A.passkeyStart(b2.ticket, rp);
  const b2In = await A.passkeyFinish(b2.ticket, dev.sign(ask2.options.challenge, rp), rp);
  assert.ok(b2In.session);
  // Signed in, Bob adds the app as a backup.
  const bReq = { headers: { cookie: `db_admin=${b2In.session}` } };
  const app = await A.addAppStart(bReq);
  assert.deepStrictEqual(await A.addAppFinish(bReq, '000000' === A._totpAt(app.enroll.secret, Math.floor(Date.now() / 30000)) ? '111111' : '000000'), { error: 'wrong' });
  assert.deepStrictEqual(await A.addAppFinish(bReq, A._totpAt(app.enroll.secret, Math.floor(Date.now() / 30000))), { ok: true });
  assert.deepStrictEqual(await A.methodsOfSession(bReq), { app: true, passkeys: 1 });
  assert.deepStrictEqual(await A.addAppStart(bReq), { error: 'already' });
  // Ann has only the app: no passkey prompt at sign-in, but she can add one while signed in.
  const a1 = await signIn('acme', 'ann@acme.org');
  assert.deepStrictEqual(await A.passkeyStart(a1.ticket, rp), { error: 'no_passkey' });
  const aIn = await A.checkAppCode(a1.ticket, A._totpAt(t1.enroll.secret, Math.floor(Date.now() / 30000)));
  const aReq = { headers: { cookie: `db_admin=${aIn.session}` } };
  const addOpts = await A.addPasskeyStart(aReq, rp);
  assert.deepStrictEqual(await A.addPasskeyFinish(aReq, authenticator().register(addOpts.options, rp), rp), { ok: true });
  assert.deepStrictEqual(await A.addPasskeyFinish(aReq, {}, rp), { error: 'expired' });
  // Passkey alone (no email): the passkey names Bob and his organization, and
  // a challenge answers once.
  const q1 = await A.quickStart(rp);
  const qIn = await A.quickFinish(dev.sign(q1.options.challenge, rp), rp);
  assert.ok(qIn.session && qIn.partnerId === 'acme' && qIn.email === 'bob@acme.org');
  assert.deepStrictEqual(await A.quickFinish(dev.sign(q1.options.challenge, rp), rp), { error: 'passkey' });
  assert.deepStrictEqual(await A.quickFinish(authenticator().sign((await A.quickStart(rp)).options.challenge, rp), rp), { error: 'unknown_passkey' });
  assert.deepStrictEqual(await A.quickFinish(dev.sign((await A.quickStart(rp)).options.challenge, { ...rp, origin: 'https://evil.example' }), rp), { error: 'passkey' });

  // No organization named: one admin goes straight on; two get a choice
  // after the right code, and the same code then signs in to the one chosen.
  await A.addAdmin('beta', 'cat@acme.org');
  const c1 = await A.startSignIn(null, 'cat@acme.org');
  const cOne = await A.checkEmailCode(null, 'cat@acme.org', c1.code);
  assert.ok(cOne.ticket && cOne.partner === 'beta');
  await A.addAdmin('acme', 'cat@acme.org');
  assert.strictEqual(await A.startSignIn(null, 'nobody@acme.org'), null);
  const c2 = await A.startSignIn(null, 'cat@acme.org');
  assert.deepStrictEqual(c2.partnerIds, ['acme', 'beta']);
  assert.deepStrictEqual(await A.checkEmailCode(null, 'cat@acme.org', c2.code === '000000' ? '111111' : '000000'), { error: 'wrong' });
  assert.deepStrictEqual(await A.checkEmailCode(null, 'cat@acme.org', c2.code), { choose: ['acme', 'beta'] });
  const cPick = await A.checkEmailCode('beta', 'cat@acme.org', c2.code);
  assert.ok(cPick.ticket && cPick.partner === 'beta');
  assert.deepStrictEqual(await A.checkEmailCode('acme', 'cat@acme.org', c2.code), { error: 'expired' });

  // Versions an editor starts from, resets included.
  assert.strictEqual((await C.latest('acme', 'help-line')).version, 3);
  assert.strictEqual((await C.latestAll('acme'))['help-line'].version, 3);
  assert.strictEqual(await C.latest('acme', 'cards'), null);

  // The owner's reset clears both.
  await A.resetAppCode('acme', 'bob@acme.org');
  assert.deepStrictEqual((await signIn('acme', 'bob@acme.org')).methods, { passkey: false, app: false });
  assert.strictEqual((await A.listAdmins('acme')).find(x => x.email === 'ann@acme.org').passkeys, 1);

  console.log('partner admin: ok');
})().catch(err => { console.error(err); process.exit(1); });

// A minimal software passkey: enough of WebAuthn to register and sign.
function authenticator() {
  const crypto = require('crypto');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const id = crypto.randomBytes(16);
  let count = 0;
  const b64 = b => Buffer.from(b).toString('base64url');
  // Just the CBOR the authenticator writes: small maps, ints, text and bytes.
  const head = (major, n) => (n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]));
  const cbor = v => {
    if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
    if (typeof v === 'string') return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]);
    if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
    const entries = v instanceof Map ? [...v] : Object.entries(v);
    return Buffer.concat([head(5, entries.length), ...entries.flatMap(([k, x]) => [cbor(k), cbor(x)])]);
  };
  const authData = (rpID, flags, extra = Buffer.alloc(0)) => {
    const c = Buffer.alloc(4); c.writeUInt32BE(++count);
    return Buffer.concat([crypto.createHash('sha256').update(rpID).digest(), Buffer.from([flags]), c, extra]);
  };
  const client = (type, challenge, origin) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  return {
    register(options, rp) {
      const cose = cbor(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]));
      const len = Buffer.from([0, id.length]);
      const ad = authData(rp.rpID, 0x45, Buffer.concat([Buffer.alloc(16), len, id, cose])); // user present + verified + credential data
      const attestationObject = cbor({ fmt: 'none', attStmt: {}, authData: ad });
      return { id: b64(id), rawId: b64(id), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64(client('webauthn.create', options.challenge, rp.origin)), attestationObject: b64(attestationObject), transports: ['internal'] } };
    },
    sign(challenge, rp) {
      const ad = authData(rp.rpID, 0x05);
      const cd = client('webauthn.get', challenge, rp.origin);
      const signature = crypto.sign('sha256', Buffer.concat([ad, crypto.createHash('sha256').update(cd).digest()]), privateKey);
      return { id: b64(id), rawId: b64(id), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64(cd), authenticatorData: b64(ad), signature: b64(signature) } };
    },
  };
}
