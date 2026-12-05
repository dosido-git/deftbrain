import React, { useEffect, useMemo, useRef, useState } from 'react';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTheme } from '../hooks/useTheme';
import { useDocumentHead } from '../hooks/useDocumentHead';
import { useNoindex } from '../hooks/useNoindex';
import { resolvePartner } from '../hooks/usePartner';
import { applyOwn, readSampleEdits, writeSampleEdits, markAdmin } from '../hooks/usePartnerContent';
import { PartnerBar, PartnerFooter, shakeOff } from './PartnerPage';
import { PilotItem, ITEM_IDS, ITEM_TITLES } from './PartnerExamples';
import { QrCode } from './PartnerCenter';
import PartnerEdit from './PartnerEdit';
import { kitTexts, cardEmbed } from './partnerKitTexts';
import { CopyBtn } from './ActionButtons';
import { termsText } from './PartnerMetrics';
import CENTER from '../data/partnerCenter.json';
import EDITABLE from '../data/partnerEditable.json';
import NotFound from './NotFound';
import './OrganizationsPage.css';
import './PartnerPage.css';
import './PartnerCenter.css';

// /for/<partner>/admin — the organization administrator's home (owner,
// 2026-11-30): one page for each thing DeftBrain does for the organization,
// each with an Edit button. Every page starts from DeftBrain's default and the
// admin can change it; changes to the public page go live at once.
// Sign-in (backend/routes/partner-admin.js): on a device that holds a passkey,
// one button and the device's screen lock. Otherwise an emailed code, then a
// passkey or a code from an authenticator app; afterwards the Admin home offers
// to save a passkey on this device. The same SignIn runs on /partners/sign-in
// with no partner, where the passkey or the email says which organization. A sample partner opens without signing
// in, and its edits stay in this browser tab.
const CONTACT = 'orgs@DeftBrain.com';
const GROUPS = [
  ['What we create', ['partner-page', 'website-cards', 'metrics']],
  ['What we add', ['help-line', 'bandwidth']],
  ['What we prepare for you to send', ['emails', 'social', 'scripts', 'reminder', 'newsletter', 'timeline']],
  ['What we send you', ['handouts', 'large-print', 'posters', 'cards']],
  ['What we schedule', ['walkthrough']],
];
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body) });
const ERRORS = {
  wrong: 'That code didn’t match.', expired: 'That code has expired. Start again.', locked: 'Too many tries. Start again for a new code.',
  passkey: 'That passkey didn’t work. Try again.', no_passkey: 'This account uses an authenticator app.', origin: 'Sign in at deftbrain.com.',
  unknown_passkey: 'That saved sign-in isn’t for an admin account any more. Sign in with your email instead.',
  not_configured: `Sign-in isn’t open yet. Email ${CONTACT}.`, send_failed: 'The email didn’t send. Try again in a moment.', email: 'Enter your work email address.',
};

// Can this browser use passkeys? (Every current browser can; very old ones can't.)
const hasPasskeys = () => typeof window !== 'undefined' && Boolean(window.PublicKeyCredential);
const passkeyError = e => (e && e.name === 'NotAllowedError' ? 'The passkey prompt closed before it finished. Try again.' : ERRORS.passkey);
// This browser has used or saved a passkey on this device (not a phone or key),
// so the Admin home needn't offer to save one.
const HERE = 'db_admin_passkey_here';
const markHere = response => { if (response && response.authenticatorAttachment === 'platform') try { localStorage.setItem(HERE, '1'); } catch (_) { /* private mode */ } };
const savedHere = () => { try { return localStorage.getItem(HERE) === '1'; } catch (_) { return false; } };
// Where a signed-in admin lands; a consortium admin's session also covers its members' pages.
export const adminPath = id => `/for/${id}/admin`;
const covers = (signedInId, pageId) => signedInId === pageId || String(pageId).startsWith(`${signedInId}/`);

// The authenticator app's QR code and key, for setting it up.
function AppEnroll({ enroll }) {
  return (
    <div className="org-quote-wide pa-enroll">
      <p>Add DeftBrain to an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password or similar). Scan this code, or type the key.</p>
      <QrCode value={enroll.uri} label="QR code to add DeftBrain to your authenticator app" download={false} />
      <p className="pa-key">Key: <code>{enroll.secret.replace(/(.{4})/g, '$1 ').trim()}</code></p>
    </div>
  );
}

export function SignIn({ partner, onIn }) {
  const [step, setStep] = useState(() => (hasPasskeys() ? 'start' : 'email')); // start | email | code | choose | second
  const [pid, setPid] = useState(partner ? partner.id : null); // the organization, once known
  const [choices, setChoices] = useState([]);
  const [use, setUse] = useState('passkey'); // second step: passkey | app
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [ticket, setTicket] = useState(null);
  const [methods, setMethods] = useState(null);
  const [enroll, setEnroll] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, [step, use]);

  const isNew = methods && !methods.passkey && !methods.app;
  // Which second steps this account may use here: the ones it has, or, the first time, either.
  const canPasskey = hasPasskeys() && methods && (methods.passkey || isNew);
  const canApp = methods && (methods.app || isNew);
  const restart = err => { setError(ERRORS[err] || ERRORS.wrong); if (err === 'expired' || err === 'locked') { setStep('email'); setCode(''); setPid(partner ? partner.id : null); } };

  const passkey = async () => {
    const r = await post('/api/partner-admin/passkey/start', { ticket });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return restart(d.error);
    let response;
    try { response = d.mode === 'signin' ? await startAuthentication({ optionsJSON: d.options }) : await startRegistration({ optionsJSON: d.options }); } catch (e) { return setError(passkeyError(e)); }
    const f = await post('/api/partner-admin/passkey/finish', { ticket, response });
    const fd = await f.json().catch(() => ({}));
    if (f.ok) { markHere(response); onIn(fd.partner); return 'in'; }
    return restart(fd.error);
  };
  // One button: the browser offers the passkeys it holds for this site.
  const quick = async () => {
    const r = await post('/api/partner-admin/quick/start', {});
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setError(ERRORS[d.error] || ERRORS.passkey);
    let response;
    try { response = await startAuthentication({ optionsJSON: d.options }); } catch (e) {
      return setError(e && e.name === 'NotAllowedError' ? 'No saved sign-in came up. The first time on a device, use your email.' : ERRORS.passkey);
    }
    const f = await post('/api/partner-admin/quick/finish', { response });
    const fd = await f.json().catch(() => ({}));
    if (f.ok) { markHere(response); onIn(fd.partner); return 'in'; }
    return setError(ERRORS[fd.error] || ERRORS.passkey);
  };

  // Return submits a code as soon as it has 6 digits; pasted codes like "123 456" keep all six.
  const onEnter = e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (code.length === 6) run(e); else setError('Enter all 6 digits.'); } };
  const run = async e => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (step === 'start') {
        if (await quick() === 'in') return;
      } else if (step === 'email') {
        // Read the field itself: Safari and Firefox can fill it in without a
        // change event, which left the state empty and the button disabled.
        const typed = (ref.current?.value || email).trim();
        setEmail(typed);
        if (!typed) { setError(ERRORS.email); setBusy(false); return; }
        const r = await post('/api/partner-admin/start', { partner: pid, email: typed });
        if (r.ok) { setStep('code'); setCode(''); } else setError(ERRORS[(await r.json().catch(() => ({}))).error] || ERRORS.send_failed);
      } else if (step === 'code' || step === 'choose') {
        const r = await post('/api/partner-admin/code', { partner: pid, email, code });
        const d = await r.json().catch(() => ({}));
        if (r.ok && d.choose) { setChoices(d.choose); setPid(d.choose[0].id); setStep('choose'); } else if (r.ok) {
          setPid(d.partner);
          const m = d.methods || { passkey: false, app: !d.enroll };
          setTicket(d.ticket); setEnroll(d.enroll); setMethods(m); setCode('');
          setUse(hasPasskeys() && (m.passkey || (!m.passkey && !m.app)) ? 'passkey' : 'app');
          setStep('second');
        } else restart(d.error);
      } else if (use === 'passkey') {
        if (await passkey() === 'in') return;
      } else {
        const r = await post('/api/partner-admin/app', { ticket, code });
        const d = await r.json().catch(() => ({}));
        if (r.ok) { onIn(d.partner); return; }
        restart(d.error);
      }
    } catch (_) { setError('Something went wrong. Try again in a moment.'); }
    setBusy(false);
  };
  // Back goes to the email step (the later steps all start over from there).
  const back = () => { setStep('email'); setCode(''); setTicket(null); setEnroll(null); setMethods(null); setError(''); setPid(partner ? partner.id : null); };
  const resend = async () => {
    if (busy) return;
    setBusy(true); setError(''); setCode('');
    try {
      const r = await post('/api/partner-admin/start', { partner: partner ? partner.id : null, email });
      setError(r.ok ? `We sent a new code to ${email}.` : ERRORS[(await r.json().catch(() => ({}))).error] || ERRORS.send_failed);
    } catch (_) { setError('Something went wrong. Try again in a moment.'); }
    setBusy(false);
    ref.current?.focus({ preventScroll: true });
  };
  const second = step === 'second';
  const label = busy ? 'Checking…' : step === 'start' ? 'Sign in' : step === 'email' ? 'Email me a code' : step === 'code' || step === 'choose' ? 'Next'
    : use === 'passkey' ? (isNew ? 'Set up a passkey' : 'Sign in with your passkey') : 'Sign in';

  return (
    <form className="org-quote org-pricing-gate pa-signin" onSubmit={run}>
      {step === 'start' && (
        <p ref={ref} tabIndex={-1} className="org-quote-wide pa-passkey">Press Sign in. Your device asks for its screen lock — your fingerprint, face, PIN or password — and you’re in.</p>
      )}
      {step === 'choose' && (
        <fieldset className="org-quote-wide pa-choose">
          <legend>Which organization?</legend>
          {choices.map((org, i) => (
            <label key={org.id}><input ref={i === 0 ? ref : undefined} type="radio" name="pa-org" value={org.id} checked={pid === org.id} onChange={() => setPid(org.id)} /> {org.name}</label>
          ))}
        </fieldset>
      )}
      {step === 'email' && (
        <label className="org-quote-wide">Your work email
          <input ref={ref} type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} />
        </label>
      )}
      {step === 'code' && (
        <label className="org-quote-wide">The 6-digit code we emailed to {email}
          <input ref={ref} className="pa-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} onKeyDown={onEnter} />
        </label>
      )}
      {second && use === 'passkey' && (
        <p ref={ref} tabIndex={-1} className="org-quote-wide pa-passkey">
          {isNew
            ? 'Last step: save your sign-in to this device. Next time you just press Sign in and use your fingerprint, face, PIN or password. Nothing to type or remember.'
            : 'Your device will ask for its screen lock — your fingerprint, face, PIN or password. If your passkey is on your phone, choose the option to use a phone and scan the code it shows.'}
        </p>
      )}
      {second && use === 'app' && isNew && enroll && <AppEnroll enroll={enroll} />}
      {second && use === 'app' && (
        <label className="org-quote-wide">The 6-digit code from your authenticator app
          <input ref={ref} className="pa-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} onKeyDown={onEnter} />
        </label>
      )}
      {second && methods && !canPasskey && !canApp && (
        <p className="org-quote-wide">This account signs in with a passkey, and this browser can’t use one. Try an up-to-date browser, or email {CONTACT}.</p>
      )}
      <div className="org-quote-wide org-quote-send">
        <button type="submit" className="org-btn org-btn-primary" disabled={busy || (step === 'start' || step === 'choose' ? false : step === 'email' ? false : (step === 'code' || use === 'app') ? code.length !== 6 : !canPasskey)}>
          {label}
        </button>
        {step !== 'email' && step !== 'start' && <button type="button" className="org-btn org-btn-outline" onClick={back} disabled={busy}>Back</button>}
        {step === 'code' && <button type="button" className="org-pricing-signout" onClick={resend} disabled={busy}>Send a new code</button>}
        <span role="status">{error}</span>
      </div>
      {step === 'start' && <p className="org-quote-wide"><button type="button" className="org-pricing-signout" onClick={() => { setStep('email'); setError(''); }}>First time on this device? Sign in with your email</button></p>}
      {second && use === 'passkey' && canApp && <p className="org-quote-wide"><button type="button" className="org-pricing-signout" onClick={() => { setUse('app'); setError(''); }}>{isNew ? 'My device can’t do this' : 'Use your authenticator app instead'}</button></p>}
      {second && use === 'app' && canPasskey && <p className="org-quote-wide"><button type="button" className="org-pricing-signout" onClick={() => { setUse('passkey'); setCode(''); setError(''); }}>{isNew ? 'Set up a passkey instead' : 'Use your passkey instead'}</button></p>}
      {(step === 'email' || step === 'start') && <p className="org-quote-wide org-price-small">Only addresses we’ve added {partner ? `for ${partner.name} ` : ''}can sign in. Need access, or lost your phone? Email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>}
    </form>
  );
}

// On the Admin home: how this admin signs in, and adding a second way in, so a
// lost phone or computer doesn't lock them out.
function SignInMethods({ methods, onChange }) {
  const [enroll, setEnroll] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [here, setHere] = useState(savedHere);
  const codeRef = useRef(null);
  useEffect(() => { if (enroll) setTimeout(() => codeRef.current?.focus(), 120); }, [enroll]);
  if (!methods) return null;
  const call = async (url, body) => { const r = await post(url, body); return { ok: r.ok, d: await r.json().catch(() => ({})) }; };
  const addPasskey = async () => {
    setBusy(true); setNote('');
    try {
      const s = await call('/api/partner-admin/backup/passkey/start', {});
      if (!s.ok) { setNote(s.d.error === 'signed_out' ? 'You’ve been signed out. Sign in again.' : 'That didn’t work. Try again.'); return; }
      let response;
      try { response = await startRegistration({ optionsJSON: s.d.options }); } catch (e) {
        if (e && e.name === 'InvalidStateError') { try { localStorage.setItem(HERE, '1'); } catch (_) { /* private mode */ } setHere(true); setNote('This device already has your sign-in saved.'); return; }
        setNote(passkeyError(e)); return;
      }
      const f = await call('/api/partner-admin/backup/passkey/finish', { response });
      setNote(f.ok ? 'Saved. Next time on this device, just press Sign in.' : 'That passkey didn’t work. Try again.');
      if (f.ok) { markHere(response); setHere(savedHere()); onChange(); }
    } catch (_) { setNote('Something went wrong. Try again in a moment.'); } finally { setBusy(false); }
  };
  const startApp = async () => {
    setBusy(true); setNote('');
    const s = await call('/api/partner-admin/backup/app/start', {}).catch(() => ({ ok: false, d: {} }));
    setBusy(false);
    if (s.ok) setEnroll(s.d.enroll); else setNote('That didn’t work. Try again.');
  };
  const confirmApp = async e => {
    e.preventDefault();
    if (code.length !== 6) { setNote('Enter all 6 digits.'); return; }
    setBusy(true); setNote('');
    const f = await call('/api/partner-admin/backup/app/finish', { code }).catch(() => ({ ok: false, d: {} }));
    setBusy(false);
    if (f.ok) { setEnroll(null); setCode(''); setNote('Authenticator app added.'); onChange(); } else setNote(f.d.error === 'wrong' ? ERRORS.wrong : 'That didn’t work. Try again.');
  };
  const have = [methods.passkeys ? `${methods.passkeys === 1 ? 'a passkey' : `${methods.passkeys} passkeys`}` : null, methods.app ? 'an authenticator app' : null].filter(Boolean).join(' and ');
  return (
    <section className="pa-group pa-methods" aria-labelledby="pa-methods">
      <h2 id="pa-methods">How you sign in</h2>
      {hasPasskeys() && !here && !enroll && (
        <p className="pa-edit-row">
          <button type="button" className="org-btn org-btn-primary" onClick={addPasskey} disabled={busy}>Save sign-in to this device</button>
          <span className="pa-edit-note">Next time here, just press Sign in and use your fingerprint, face, PIN or password.</span>
        </p>
      )}
      <p>You sign in with {have || 'an emailed code'}.{(methods.passkeys ? 0 : 1) + (methods.app ? 0 : 1) === 1 ? ' Adding a second way in means a lost phone or computer won’t lock you out.' : ''}</p>
      {enroll ? (
        <form className="org-quote pa-signin" onSubmit={confirmApp}>
          <AppEnroll enroll={enroll} />
          <label className="org-quote-wide">The 6-digit code the app shows now
            <input ref={codeRef} className="pa-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          </label>
          <div className="org-quote-wide org-quote-send">
            <button type="submit" className="org-btn org-btn-primary" disabled={busy}>Add the app</button>
            <button type="button" className="org-btn org-btn-outline" onClick={() => { setEnroll(null); setCode(''); }}>Cancel</button>
          </div>
        </form>
      ) : (
        <p className="pa-edit-row">
          {hasPasskeys() && here && <button type="button" className="org-btn org-btn-outline" onClick={addPasskey} disabled={busy}>Add a passkey on another device</button>}
          {!methods.app && <button type="button" className="org-pricing-signout" onClick={startApp} disabled={busy}>Add an authenticator app as a backup</button>}
        </p>
      )}
      <p role="status" className="pe-status">{note}</p>
    </section>
  );
}

// What the admin chose for items that are orders or settings, shown above the Edit button.
const ORDERS = ['bandwidth', 'handouts', 'large-print', 'posters', 'cards', 'walkthrough'];
function Chosen({ item, data }) {
  if (!ORDERS.includes(item)) return null;
  const fields = EDITABLE.items[item].fields.filter(f => data[f.key] !== undefined && data[f.key] !== '');
  if (!fields.length) return null;
  return (
    <dl className="pa-chosen">{fields.map(f => (
      <React.Fragment key={f.key}><dt>{f.label}</dt><dd>{Array.isArray(data[f.key]) ? data[f.key].join(', ') : String(data[f.key])}</dd></React.Fragment>
    ))}</dl>
  );
}

// The partner page: every field Edit can change, with what the page shows now (owner, 2026-12-05).
function PageNow({ data, byId }) {
  const show = (f, v) => {
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return <span className="pa-now-empty">Not set</span>;
    if (f.type === 'image') return <img src={v} alt="Your logo" width="56" height="56" className="pa-now-logo" />;
    if (f.type === 'color') return <span className="pa-now-color"><span style={{ background: v }} aria-hidden="true" /> {v}</span>;
    if (f.type === 'tools') return v.map(id => byId[id]?.title || id).join(', ');
    if (f.type === 'badges') return <span className="pa-now-badges">{v.map(b => <img key={b.src} src={b.src} alt={b.alt} height="36" />)}</span>;
    if (Array.isArray(v)) return v.map(l => <span key={l} className="pa-now-line">{l}</span>);
    return String(v);
  };
  return (
    <dl className="pa-chosen pa-now">{EDITABLE.items['partner-page'].fields.map(f => (
      <React.Fragment key={f.key}><dt>{f.label.replace(/ \(.*\)$/, '')}</dt><dd>{show(f, data[f.key])}</dd></React.Fragment>
    ))}</dl>
  );
}

// Items whose Edit sits at the right of what it edits, centred on it (owner, 2026-12-03).
const SIDE_EDIT = ['website-cards', 'help-line'];
// Items whose words a partner pastes into its own email or social tools: a Copy button under Edit
// replaces the plain-text block (owner, 2026-12-03). [label, key in the kit texts]
const COPY_TEXT = { emails: [['Copy email', 'longEmail'], ['Copy short version', 'shortEmail']], social: [['Copy post', 'social']], reminder: [['Copy reminder', 'reminder']], newsletter: [['Copy all months', 'blurbs']], timeline: [['Copy timeline', 'timeline']], scripts: [['Copy script', 'script']] };

export default function PartnerAdmin({ allTools = [] }) {
  const { partnerId: first, memberId, item } = useParams();
  const partnerId = memberId ? `${first}/${memberId}` : first;
  const base0 = resolvePartner(partnerId);
  const { isDark, toggleTheme } = useTheme();
  const byId = useMemo(() => Object.fromEntries(allTools.map(t => [t.id, t])), [allTools]);
  const sample = Boolean(base0?.sample);
  const [who, setWho] = useState(sample ? 'sample' : null); // null = checking, '' = signed out, email
  const [methods, setMethods] = useState(null);
  const [items, setItems] = useState(() => (sample ? { ...(base0.sampleContent || {}), ...readSampleEdits(partnerId) } : {}));
  // item → { version, by, at }: what an edit starts from. The example shows made-up staff edits (sampleEdits).
  const [versions, setVersions] = useState(() => (sample ? Object.fromEntries(Object.entries(base0.sampleEdits || {}).map(([id, [by, at]]) => [id, { version: 0, by, at: `${at}T12:00:00` }])) : {}));
  const [editing, setEditing] = useState(false);
  // Pilot and renewal dates (owner, 2026-12-03: on Admin, not the usage summary). The example's are
  // the fictional ones its sample summary uses; a real partner's come from partners.json.
  const [terms, setTerms] = useState(() => (base0 && !sample && base0.pilotStart ? { pilotStart: base0.pilotStart, pilotEnd: base0.pilotEnd, subscriptionStart: base0.subscriptionStart, renews: base0.renews } : null));
  useEffect(() => {
    if (!sample) return;
    fetch(`/api/partner-report/sample?partner=${encodeURIComponent(partnerId)}&format=json`).then(r => (r.ok ? r.json() : null)).then(d => d && setTerms(d.terms), () => {});
  }, [partnerId, sample]);
  const headRef = useRef(null);
  const navigate = useNavigate();

  useDocumentHead({ title: base0 ? `${base0.name} — ${item ? ITEM_TITLES[item] || 'Admin' : 'Admin'}` : 'Page not found', description: 'Administrator pages', canonicalPath: `/for/${partnerId}/admin${item ? `/${item}` : ''}` });
  useNoindex();
  useEffect(() => {
    document.body.classList.add('db-sand-page');
    return () => { document.body.classList.remove('db-sand-page'); };
  }, []);
  // Edit on the home page opens this form (?edit=1) and comes back there after (owner, 2026-12-04).
  const [params] = useSearchParams();
  const fromHome = item === 'partner-page' && params.get('edit') === '1';
  useEffect(() => { setEditing(false); }, [item]);
  useEffect(() => { if (fromHome && who && who !== 'sample') setEditing(true); }, [fromHome, who]);
  // The home page shows Edit only in a browser an admin signed in from.
  useEffect(() => { if (!sample && who !== null) markAdmin(partnerId, Boolean(who)); }, [who, partnerId, sample]);

  // Signed in? Then load everything the organization has saved.
  const load = async () => {
    const r = await fetch(`/api/partner-admin/content?partner=${encodeURIComponent(partnerId)}`, { credentials: 'same-origin' }).catch(() => null);
    if (!r || !r.ok) { setWho(''); return; }
    const d = await r.json();
    setItems(Object.fromEntries(Object.entries(d.items || {}).map(([k, v]) => [k, v.data])));
    setVersions(d.versions || {});
    const me = await fetch(`/api/partner-admin/me?partner=${encodeURIComponent(partnerId)}`, { credentials: 'same-origin' }).then(x => (x.ok ? x.json() : {}), () => ({}));
    setWho(me.email || 'signed in');
    setMethods(me.methods || null);
  };
  useEffect(() => { if (base0 && !sample) load(); }, [partnerId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!base0 || base0.retired || (item && !ITEM_IDS.includes(item))) return <NotFound />;
  // The home page's form opens only from the home page's Edit (owner, 2026-12-05); a typed address goes to the page.
  if (item === 'partner-page' && (!fromHome || sample)) return <Navigate to={`/for/${partnerId}`} replace />;
  const partner = applyOwn(base0, items);
  const base = `/for/${partnerId}/admin`;
  const pkg = CENTER.packages.find(p => p.title === base0.packageTitle) || CENTER.packages[0];
  const firstPhone = partner.contacts.find(c => c.phone);
  const k0 = kitTexts({ pkg: { ...pkg, title: partner.packageTitle, intro: partner.intro, tools: partner.tools }, name: partner.name, slug: partnerId, helpText: firstPhone?.label, phone: firstPhone?.phone, byId });
  const textOf = Object.fromEntries(['website-cards', 'emails', 'social', 'scripts', 'reminder', 'newsletter', 'timeline'].flatMap(i => EDITABLE.items[i].fields.map(f => [f.key, items[i]?.[f.key]])).filter(([, v]) => v));
  const k = { ...k0, ...textOf };
  const signedIn = Boolean(who);

  // What the form starts from: the saved edit, else what the page shows by default.
  const initialFor = id => {
    if (id === 'partner-page') return { toolsHeading: partner.toolsHeading || partner.packageTitle, logo: partner.logo, tagline: partner.tagline, website: partner.website, hours: (partner.hours || []).map(([a, b]) => (a ? `${a}: ${b}` : b)), closed: partner.closed, footerHeading: partner.footerHeading, footerLines: partner.footerLines, footerNote: partner.footerNote, badges: partner.badges, packageTitle: partner.packageTitle, intro: partner.intro, tools: partner.tools, advisor: partner.advisor, address: partner.address, serviceLabel: partner.serviceLine?.label, servicePhone: partner.serviceLine?.phone, accent: partner.accent, accent2: partner.accent2 };
    if (id === 'help-line') return { contacts: partner.contacts };
    return { ...Object.fromEntries((EDITABLE.items[id]?.fields || []).map(f => [f.key, k[f.key]])), ...(items[id] || {}) };
  };
  // Edit (shown on the example but switched off, owner 2026-12-03) and, for website cards, the copy buttons.
  const editRow = item && EDITABLE.items[item] && (
    <div className={`pa-edit-row${SIDE_EDIT.includes(item) ? ' pa-edit-side' : COPY_TEXT[item] ? ' pa-edit-side pa-edit-stack' : ''}`}>
      {sample
        ? <button type="button" className="org-btn org-btn-primary pa-edit-off" aria-disabled="true" title="Editing is off on the example" onClick={shakeOff}>Edit</button>
        : <button type="button" className="org-btn org-btn-primary" onClick={() => setEditing(true)}>Edit</button>}
      {(COPY_TEXT[item] || []).map(([label, key]) => <CopyBtn key={key} content={k[key]} label={label} exact />)}
      {item === 'website-cards' && <><CopyBtn content={cardEmbed(partner, k)} label="Copy embed code: standard" exact /><CopyBtn content={cardEmbed(partner, k, true)} label="Copy embed code: large" exact /></>}
      {(items[item] || EDITABLE.items[item].public) && <span className="pa-edit-note">{items[item] ? 'Your version' : ''}{items[item] && EDITABLE.items[item].public ? ' · ' : ''}{EDITABLE.items[item].public ? 'Changes show on your page at once' : ''}</span>}
      {versions[item] && versions[item].by && <span className="pa-edit-note">Last changed by {versions[item].by} on {new Date(versions[item].at).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}</span>}
    </div>
  );
  const focusHead = () => setTimeout(() => { headRef.current?.scrollIntoView({ block: 'start' }); headRef.current?.focus({ preventScroll: true }); }, 120);
  const after = next => { setItems(next); setEditing(false); focusHead(); };
  const startVer = versions[item] ? versions[item].version : 0;
  const saved = version => setVersions(v => ({ ...v, [item]: { version, by: who, at: new Date().toISOString() } }));
  // Someone else at the organization saved this item after this page loaded it.
  const conflict = d => `${d.by || 'Someone'} saved a change to this ${d.at ? `at ${new Date(d.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} ` : ''}while you were editing. Copy anything you want to keep, reload the page to see their version, then make your change again.`;
  const save = async data => {
    if (sample) { const next = { ...items, [item]: data }; writeSampleEdits(partnerId, next); after(next); return { ok: true }; }
    const r = await fetch(`/api/partner-admin/content/${item}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ partner: partnerId, data, base: startVer }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (r && r.ok) { saved(d.version); after({ ...items, [item]: d.data }); return { ok: true }; }
    if (r && r.status === 409) return { ok: false, message: conflict(d) };
    if (r && r.status === 401) { setWho(''); return { ok: false, message: 'You’ve been signed out. Sign in again; nothing was saved.' }; }
    return { ok: false, message: d.detail ? `Not saved: ${d.detail.replace(/^\w+: /, '')}.` : 'Not saved. Try again in a moment.' };
  };
  const reset = async () => {
    const next = { ...items }; delete next[item];
    if (sample) { writeSampleEdits(partnerId, next); after(next); return; }
    const r = await fetch(`/api/partner-admin/content/${item}?partner=${encodeURIComponent(partnerId)}&base=${startVer}`, { method: 'DELETE', credentials: 'same-origin' }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (r && r.ok) { saved(d.version); after(next); return { ok: true }; }
    return { ok: false, message: r && r.status === 409 ? conflict(d) : 'Not changed. Try again in a moment.' };
  };
  const signOut = async () => {
    await post('/api/partner-admin/signout', {}).catch(() => {});
    setItems({}); setWho('');
  };
  const editable = item && EDITABLE.items[item];

  return (
    <main className={`org-page partner-page${partner.accent ? ' has-accent' : ''}`} style={partner.accent ? { '--partner': partner.accent, '--partner2': partner.accent2 || partner.accent } : undefined}>
      <PartnerBar partner={partner} isDark={isDark} toggleTheme={toggleTheme}
        crumb={sample ? <p className="pa-crumb">{item ? <Link className="org-text-link" to={base}>← Admin</Link> : <Link className="org-text-link" to="/organizations#pilot">← Pilot</Link>}</p> : null}
        menuEnd={signedIn && !sample ? <>{who} <button type="button" className="org-pricing-signout" onClick={signOut}>Sign out</button></> : null} />
      <section className="org-shell partner-main px-main">
        {/* The example partner site that /organizations links to (owner, 2026-12-03). */}
        {/* The admin's email and Sign out sit at the right end of the menu on every signed-in page (owner, 2026-12-02). */}
        {item && signedIn && !sample && <p className="pa-crumb"><Link className="org-text-link" to={base}>← Admin</Link></p>}
        <h1 ref={headRef} tabIndex={-1}>{item && signedIn ? ITEM_TITLES[item] : `${partner.name} admin`}</h1>
        {who === null ? <p className="partner-intro" role="status">Checking…</p>
          : !signedIn ? <SignIn partner={partner} onIn={pid => { if (!pid || covers(pid, partnerId)) { load(); focusHead(); } else navigate(adminPath(pid)); }} />
            : item ? (
              <>
                {editing
                  ? <PartnerEdit key={item} item={item} initial={initialFor(item)} allTools={allTools} onSave={async d => { const r = await save(d); if (r.ok && fromHome) navigate(`/for/${partnerId}`); return r; }} onReset={reset} onCancel={() => { if (fromHome) navigate(`/for/${partnerId}`); else { setEditing(false); focusHead(); } }} canReset={Boolean(items[item])} />
                  : (
                    <>
                      {editable && !SIDE_EDIT.includes(item) && editRow}
                      {items[item] && <Chosen item={item} data={items[item]} />}
                      {item === 'partner-page' && <PageNow data={initialFor(item)} byId={byId} />}
                      {/* Website cards: Edit and the copy buttons sit beside the standard card (owner, 2026-12-03). */}
                      <PilotItem id={item} partner={partner} pkg={{ ...pkg, title: partner.packageTitle, intro: partner.intro }} k={k} side={SIDE_EDIT.includes(item) ? editRow : null} />
                    </>
                  )}
              </>
            ) : (
              <>
                {terms && <p className="pm-terms">{termsText(terms)}</p>}
                <p className="partner-intro">Questions: <a className="org-text-link" href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
                {GROUPS.map(([title, ids]) => (
                  <section key={title} className="pa-group" aria-labelledby={`pa-${ids[0]}`}>
                    <h2 id={`pa-${ids[0]}`}>{title}</h2>
                    <ul className="pa-list">{ids.map(id => (
                      <li key={id}><Link to={id === 'partner-page' ? `/for/${partnerId}` : id === 'metrics' ? `/for/${partnerId}/metrics` : `${base}/${id}`}>{ITEM_TITLES[id]}{items[id] && <span className="pa-mine">Your version</span>}{versions[id] && versions[id].by && <span className="pa-mine">Changed by {versions[id].by.split(',')[0]} · {new Date(versions[id].at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>}</Link></li>
                    ))}</ul>
                  </section>
                ))}
                {!sample && <SignInMethods methods={methods} onChange={load} />}
              </>
            )}
      </section>
      <PartnerFooter partner={partner} />
    </main>
  );
}
