// POST /api/pricing-request — the Organizations page's pricing form (owner,
// 2026-11-30). Mails the three answers to orgs@ through Resend (the same
// account as lib/alerts.js), with Reply-To set to the visitor, so answering
// the request is one reply. Without RESEND_API_KEY it answers 503 and the
// form shows the address to write to instead.
//
// Not an open relay: the recipient is fixed, the visitor's text is limited to
// a known list of types, a number and one address, and the limit is tight.
const express = require('express');
const { rateLimit } = require('../lib/rateLimiter');
const { logMetric } = require('../lib/metricsSink');

const router = express.Router();
const LIMITS = { perMinute: 3, perDay: 10 };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Keep in step with ORG_TYPES in src/components/OrganizationsPage.js.
const TYPES = new Set(['Credit union or bank', 'Library', 'College or university', 'Hospital or health center', 'Health plan or insurer', 'Government agency', 'Community organization', 'Employer', 'Union', 'Consortium or network', 'Other']);

function clean(body = {}) {
  const email = String(body.email || '').trim().slice(0, 254);
  const types = (Array.isArray(body.types) ? body.types : []).filter(t => TYPES.has(t));
  const n = Math.floor(Number(body.count));
  const count = n >= 1 && n <= 1000000 ? n : null;
  return { email, types: [...new Set(types)], count };
}

router.post('/pricing-request', rateLimit(LIMITS, 'pricing-request:'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { email, types, count } = clean(req.body);
  if (!EMAIL_RE.test(email) || /[\r\n]/.test(email)) return res.status(400).json({ error: 'email' });
  if (!count) return res.status(400).json({ error: 'count' });
  const key = process.env.RESEND_API_KEY;
  if (!key) return res.status(503).json({ error: 'not_configured' });
  const text = [
    'A pricing request from the Organizations page.',
    '',
    `Professional email: ${email}`,
    `Organization type: ${types.join(', ') || 'not given'}`,
    `Number of organizations or branches: ${count || 'not given'}`,
    '',
    'Reply to this email to answer them. Make a code with:',
    '  node scripts/pricing-code.js "Organization name" [audience]',
  ].join('\n');
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.ALERT_EMAIL_FROM || 'DeftBrain Alerts <alerts@deftbrain.com>',
        to: [process.env.PRICING_REQUEST_TO || 'orgs@deftbrain.com'],
        reply_to: email,
        subject: `Pilot pricing request: ${email.split('@')[1]}`,
        text,
      }),
    });
    if (!r.ok) {
      console.error(`[pricing-request] Resend rejected: HTTP ${r.status} ${(await r.text().catch(() => '')).slice(0, 200)}`);
      return res.status(502).json({ error: 'send_failed' });
    }
  } catch (e) {
    console.error('[pricing-request] send failed:', e.message);
    return res.status(502).json({ error: 'send_failed' });
  }
  logMetric('pricing_request', { domain: email.split('@')[1].slice(0, 120), types: types.length });
  return res.json({ ok: true });
});

module.exports = router;
module.exports._clean = clean;
