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

  console.log('partner admin: ok');
})().catch(err => { console.error(err); process.exit(1); });
