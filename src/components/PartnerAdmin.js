import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTheme } from '../hooks/useTheme';
import { useDocumentHead } from '../hooks/useDocumentHead';
import { useNoindex } from '../hooks/useNoindex';
import { resolvePartner } from '../hooks/usePartner';
import { applyOwn, readSampleEdits, writeSampleEdits } from '../hooks/usePartnerContent';
import { PartnerBar, PartnerFooter } from './PartnerPage';
import { PilotItem, ITEM_IDS, ITEM_TITLES } from './PartnerExamples';
import { QrCode } from './PartnerCenter';
import PartnerEdit from './PartnerEdit';
import { kitTexts } from './partnerKitTexts';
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
// Sign-in: an emailed code, then a code from an authenticator app
// (backend/routes/partner-admin.js). A sample partner opens without signing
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
  not_configured: `Sign-in isn’t open yet. Email ${CONTACT}.`, send_failed: 'The email didn’t send. Try again in a moment.', email: 'Enter your work email address.',
};

function SignIn({ partner, onIn }) {
  const [step, setStep] = useState('email'); // email | code | app
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [ticket, setTicket] = useState(null);
  const [enroll, setEnroll] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, [step]);

  // Return submits a code as soon as it has 6 digits; pasted codes like "123 456" keep all six.
  const onEnter = e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (code.length === 6) run(e); else setError('Enter all 6 digits.'); } };
  const run = async e => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (step === 'email') {
        const r = await post('/api/partner-admin/start', { partner: partner.id, email });
        if (r.ok) { setStep('code'); setCode(''); } else setError(ERRORS[(await r.json().catch(() => ({}))).error] || ERRORS.send_failed);
      } else if (step === 'code') {
        const r = await post('/api/partner-admin/code', { partner: partner.id, email, code });
        const d = await r.json().catch(() => ({}));
        if (r.ok) { setTicket(d.ticket); setEnroll(d.enroll); setStep('app'); setCode(''); } else { setError(ERRORS[d.error] || ERRORS.wrong); if (d.error === 'expired' || d.error === 'locked') setStep('email'); }
      } else {
        const r = await post('/api/partner-admin/app', { ticket, code });
        const d = await r.json().catch(() => ({}));
        if (r.ok) { onIn(d.email); return; }
        setError(ERRORS[d.error] || ERRORS.wrong); if (d.error === 'expired' || d.error === 'locked') setStep('email');
      }
    } catch (_) { setError('Something went wrong. Try again in a moment.'); }
    setBusy(false);
  };
  // Back goes to the email step (the code and app steps both start over from there).
  const back = () => { setStep('email'); setCode(''); setTicket(null); setEnroll(null); setError(''); };
  const resend = async () => {
    if (busy) return;
    setBusy(true); setError(''); setCode('');
    try {
      const r = await post('/api/partner-admin/start', { partner: partner.id, email });
      setError(r.ok ? `We sent a new code to ${email}.` : ERRORS[(await r.json().catch(() => ({}))).error] || ERRORS.send_failed);
    } catch (_) { setError('Something went wrong. Try again in a moment.'); }
    setBusy(false);
    ref.current?.focus({ preventScroll: true });
  };

  return (
    <form className="org-quote org-pricing-gate pa-signin" onSubmit={run}>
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
      {step === 'app' && enroll && (
        <div className="org-quote-wide pa-enroll">
          <p>First time here: add DeftBrain to an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password or similar). Scan this code, or type the key.</p>
          <QrCode value={enroll.uri} label="QR code to add DeftBrain to your authenticator app" download={false} />
          <p className="pa-key">Key: <code>{enroll.secret.replace(/(.{4})/g, '$1 ').trim()}</code></p>
        </div>
      )}
      {step === 'app' && (
        <label className="org-quote-wide">The 6-digit code from your authenticator app
          <input ref={ref} className="pa-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} onKeyDown={onEnter} />
        </label>
      )}
      <div className="org-quote-wide org-quote-send">
        <button type="submit" className="org-btn org-btn-primary" disabled={busy || (step === 'email' ? !email.trim() : code.length !== 6)}>
          {busy ? 'Checking…' : step === 'email' ? 'Email me a code' : step === 'code' ? 'Next' : 'Sign in'}
        </button>
        {step !== 'email' && <button type="button" className="org-btn org-btn-outline" onClick={back} disabled={busy}>Back</button>}
        {step === 'code' && <button type="button" className="org-pricing-signout" onClick={resend} disabled={busy}>Send a new code</button>}
        <span role="status">{error}</span>
      </div>
      {step === 'email' && <p className="org-quote-wide org-price-small">Only addresses we’ve added for {partner.name} can sign in. Need access, or lost your phone? Email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>}
    </form>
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

export default function PartnerAdmin({ allTools = [] }) {
  const { partnerId: first, memberId, item } = useParams();
  const partnerId = memberId ? `${first}/${memberId}` : first;
  const base0 = resolvePartner(partnerId);
  const { isDark, toggleTheme } = useTheme();
  const byId = useMemo(() => Object.fromEntries(allTools.map(t => [t.id, t])), [allTools]);
  const sample = Boolean(base0?.sample);
  const [who, setWho] = useState(sample ? 'sample' : null); // null = checking, '' = signed out, email
  const [items, setItems] = useState(() => (sample ? readSampleEdits(partnerId) : {}));
  const [editing, setEditing] = useState(false);
  const headRef = useRef(null);

  useDocumentHead({ title: base0 ? `${base0.name} — ${item ? ITEM_TITLES[item] || 'Admin' : 'Admin'}` : 'Page not found', description: 'Administrator pages', canonicalPath: `/for/${partnerId}/admin${item ? `/${item}` : ''}` });
  useNoindex();
  useEffect(() => {
    document.body.classList.add('db-sand-page');
    return () => { document.body.classList.remove('db-sand-page'); };
  }, []);
  useEffect(() => { setEditing(false); }, [item]);

  // Signed in? Then load everything the organization has saved.
  const load = async () => {
    const r = await fetch(`/api/partner-admin/content?partner=${encodeURIComponent(partnerId)}`, { credentials: 'same-origin' }).catch(() => null);
    if (!r || !r.ok) { setWho(''); return; }
    const d = await r.json();
    setItems(Object.fromEntries(Object.entries(d.items || {}).map(([k, v]) => [k, v.data])));
    const me = await fetch(`/api/partner-admin/me?partner=${encodeURIComponent(partnerId)}`, { credentials: 'same-origin' }).then(x => (x.ok ? x.json() : {}), () => ({}));
    setWho(me.email || 'signed in');
  };
  useEffect(() => { if (base0 && !sample) load(); }, [partnerId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!base0 || base0.retired || (item && !ITEM_IDS.includes(item))) return <NotFound />;
  const partner = applyOwn(base0, items);
  const base = `/for/${partnerId}/admin`;
  const pkg = CENTER.packages.find(p => p.title === base0.packageTitle) || CENTER.packages[0];
  const firstPhone = partner.contacts.find(c => c.phone);
  const k0 = kitTexts({ pkg: { ...pkg, title: partner.packageTitle, intro: partner.intro, tools: partner.tools }, name: partner.name, slug: partnerId, helpText: firstPhone?.label, phone: firstPhone?.phone, byId, sample });
  const textOf = Object.fromEntries(['website-cards', 'emails', 'social', 'scripts', 'reminder', 'newsletter', 'timeline'].flatMap(i => EDITABLE.items[i].fields.map(f => [f.key, items[i]?.[f.key]])).filter(([, v]) => v));
  const k = { ...k0, ...textOf };
  const signedIn = Boolean(who);

  // What the form starts from: the saved edit, else what the page shows by default.
  const initialFor = id => {
    if (id === 'partner-page') return { packageTitle: partner.packageTitle, intro: partner.intro, tools: partner.tools, advisor: partner.advisor, address: partner.address, serviceLabel: partner.serviceLine?.label, servicePhone: partner.serviceLine?.phone, accent: partner.accent, accent2: partner.accent2 };
    if (id === 'help-line') return { contacts: partner.contacts };
    return { ...Object.fromEntries((EDITABLE.items[id]?.fields || []).map(f => [f.key, k[f.key]])), ...(items[id] || {}) };
  };
  const focusHead = () => setTimeout(() => { headRef.current?.scrollIntoView({ block: 'start' }); headRef.current?.focus({ preventScroll: true }); }, 120);
  const after = next => { setItems(next); setEditing(false); focusHead(); };
  const save = async data => {
    if (sample) { const next = { ...items, [item]: data }; writeSampleEdits(partnerId, next); after(next); return { ok: true }; }
    const r = await fetch(`/api/partner-admin/content/${item}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ partner: partnerId, data }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (r && r.ok) { after({ ...items, [item]: d.data }); return { ok: true }; }
    if (r && r.status === 401) { setWho(''); return { ok: false, message: 'You’ve been signed out. Sign in again; nothing was saved.' }; }
    return { ok: false, message: d.detail ? `Not saved: ${d.detail.replace(/^\w+: /, '')}.` : 'Not saved. Try again in a moment.' };
  };
  const reset = async () => {
    const next = { ...items }; delete next[item];
    if (sample) { writeSampleEdits(partnerId, next); after(next); return; }
    const r = await fetch(`/api/partner-admin/content/${item}?partner=${encodeURIComponent(partnerId)}`, { method: 'DELETE', credentials: 'same-origin' }).catch(() => null);
    if (r && r.ok) after(next);
  };
  const signOut = async () => {
    await post('/api/partner-admin/signout', {}).catch(() => {});
    setItems({}); setWho('');
  };
  const editable = item && EDITABLE.items[item];

  return (
    <main className={`org-page partner-page${partner.accent ? ' has-accent' : ''}`} style={partner.accent ? { '--partner': partner.accent, '--partner2': partner.accent2 || partner.accent } : undefined}>
      <PartnerBar partner={partner} isDark={isDark} toggleTheme={toggleTheme} />
      <section className="org-shell partner-main px-main">
        {sample && <p className="partner-sample">Sample admin — the organization is fictional, so there’s no sign-in, and your changes stay in this browser tab.</p>}
        {item && signedIn && <p className="pa-crumb"><Link className="org-text-link" to={base}>← Admin</Link></p>}
        <h1 ref={headRef} tabIndex={-1}>{item && signedIn ? ITEM_TITLES[item] : `${partner.name} admin`}</h1>
        {who === null ? <p className="partner-intro" role="status">Checking…</p>
          : !signedIn ? <SignIn partner={partner} onIn={() => { load(); focusHead(); }} />
            : item ? (
              <>
                {editing
                  ? <PartnerEdit key={item} item={item} initial={initialFor(item)} allTools={allTools} onSave={save} onReset={reset} onCancel={() => { setEditing(false); focusHead(); }} canReset={Boolean(items[item])} />
                  : (
                    <>
                      {editable && (
                        <p className="pa-edit-row">
                          <button type="button" className="org-btn org-btn-primary" onClick={() => setEditing(true)}>Edit</button>
                          <span className="pa-edit-note">{items[item] ? 'Your version' : 'DeftBrain’s default'}{EDITABLE.items[item].public ? ' · changes show on your page at once' : ''}</span>
                        </p>
                      )}
                      {items[item] && <Chosen item={item} data={items[item]} />}
                      <PilotItem id={item} partner={partner} pkg={{ ...pkg, title: partner.packageTitle, intro: partner.intro }} k={k} admin />
                    </>
                  )}
              </>
            ) : (
              <>
                <p className="partner-intro">Everything DeftBrain does for {partner.name}, one page each. Each starts from DeftBrain’s version; open one to change it. Questions: <a className="org-text-link" href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
                {GROUPS.map(([title, ids]) => (
                  <section key={title} className="pa-group" aria-labelledby={`pa-${ids[0]}`}>
                    <h2 id={`pa-${ids[0]}`}>{title}</h2>
                    <ul className="pa-list">{ids.map(id => (
                      <li key={id}><Link to={id === 'metrics' ? `/for/${partnerId}/metrics` : `${base}/${id}`}>{ITEM_TITLES[id]}{items[id] && <span className="pa-mine">Your version</span>}</Link></li>
                    ))}</ul>
                  </section>
                ))}
                {!sample && <p className="pa-who">Signed in as {who}. <button type="button" className="org-pricing-signout" onClick={signOut}>Sign out</button></p>}
              </>
            )}
      </section>
      <PartnerFooter partner={partner} />
    </main>
  );
}
