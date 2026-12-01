import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTheme } from '../hooks/useTheme';
import { useDocumentHead } from '../hooks/useDocumentHead';
import { useNoindex } from '../hooks/useNoindex';
import { resolvePartner } from '../hooks/usePartner';
import { PartnerBar, PartnerFooter } from './PartnerPage';
import { PilotItem, ITEM_IDS, ITEM_TITLES } from './PartnerExamples';
import { kitTexts } from './partnerKitTexts';
import CENTER from '../data/partnerCenter.json';
import NotFound from './NotFound';
import './OrganizationsPage.css';
import './PartnerPage.css';

// /for/<partner>/admin — the organization administrator's home (owner,
// 2026-11-30): one page for each thing DeftBrain does for the organization,
// grouped as on the Organizations page's pilot list. Signed in with the
// partner's report code (POST /api/partner-admin); a sample partner opens
// without one. The pages hold nothing secret (they are built from the public
// partner record); the usage numbers stay behind the code on the server.
const CONTACT = 'orgs@DeftBrain.com';
const GROUPS = [
  ['What we create', ['partner-page', 'website-cards', 'metrics']],
  ['What we add', ['help-line', 'bandwidth']],
  ['What we prepare for you to send', ['emails', 'social', 'scripts', 'reminder', 'newsletter', 'timeline']],
  ['What we send you', ['handouts', 'large-print', 'posters', 'cards']],
  ['What we schedule', ['walkthrough']],
];
export const adminKey = id => `deft:admin:${id}`;
export function adminCode(id) {
  try { return sessionStorage.getItem(adminKey(id)) || ''; } catch (_) { return ''; }
}

function SignIn({ partner, onIn }) {
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('idle'); // idle | checking | wrong | closed | failed
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  const submit = async e => {
    e.preventDefault();
    if (!code.trim() || status === 'checking') return;
    setStatus('checking');
    try {
      const res = await fetch('/api/partner-admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code.trim(), partner: partner.id }) });
      if (res.ok) { try { sessionStorage.setItem(adminKey(partner.id), code.trim()); } catch (_) { /* this tab only */ } onIn(); return; }
      setStatus(res.status === 401 ? 'wrong' : res.status === 503 ? 'closed' : 'failed');
    } catch (_) { setStatus('failed'); }
  };
  return (
    <form className="org-quote org-pricing-gate" onSubmit={submit}>
      <label className="org-quote-wide">Admin code
        <input ref={ref} type="password" value={code} autoComplete="current-password" onChange={e => { setCode(e.target.value); if (status !== 'checking') setStatus('idle'); }} />
      </label>
      <p className="org-quote-wide org-price-small">The code we sent with your agreement (the same one opens your usage report).</p>
      <div className="org-quote-wide org-quote-send">
        <button type="submit" className="org-btn org-btn-primary" disabled={status === 'checking' || !code.trim()}>{status === 'checking' ? 'Checking…' : 'Sign in'}</button>
        <span role="status">
          {status === 'wrong' && 'That code didn’t match.'}
          {status === 'closed' && <>Sign-in isn’t open yet. Email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</>}
          {status === 'failed' && 'Something went wrong. Try again in a moment.'}
        </span>
      </div>
    </form>
  );
}

export default function PartnerAdmin({ allTools = [] }) {
  const { partnerId: first, memberId, item } = useParams();
  const partnerId = memberId ? `${first}/${memberId}` : first;
  const partner = resolvePartner(partnerId);
  const { isDark, toggleTheme } = useTheme();
  const byId = useMemo(() => Object.fromEntries(allTools.map(t => [t.id, t])), [allTools]);
  const [signedIn, setSignedIn] = useState(() => Boolean(partner?.sample || adminCode(partnerId)));
  const headRef = useRef(null);

  useDocumentHead({ title: partner ? `${partner.name} — ${item ? ITEM_TITLES[item] || 'Admin' : 'Admin'}` : 'Page not found', description: 'Administrator pages', canonicalPath: `/for/${partnerId}/admin${item ? `/${item}` : ''}` });
  useNoindex();
  useEffect(() => {
    document.body.classList.add('db-sand-page');
    return () => { document.body.classList.remove('db-sand-page'); };
  }, []);

  if (!partner || partner.retired || (item && !ITEM_IDS.includes(item))) return <NotFound />;
  const base = `/for/${partnerId}/admin`;
  const pkg = CENTER.packages.find(p => p.title === partner.packageTitle) || CENTER.packages[0];
  const firstPhone = partner.contacts.find(c => c.phone);
  const k = kitTexts({ pkg, name: partner.name, slug: partnerId, helpText: firstPhone?.label, phone: firstPhone?.phone, byId, sample: partner.sample });
  const signOut = () => {
    try { sessionStorage.removeItem(adminKey(partnerId)); } catch (_) { /* nothing to clear */ }
    setSignedIn(false);
  };
  const onIn = () => { setSignedIn(true); setTimeout(() => headRef.current?.focus(), 120); };

  return (
    <main className={`org-page partner-page${partner.accent ? ' has-accent' : ''}`} style={partner.accent ? { '--partner': partner.accent, '--partner2': partner.accent2 || partner.accent } : undefined}>
      <PartnerBar partner={partner} isDark={isDark} toggleTheme={toggleTheme} />
      <section className="org-shell partner-main px-main">
        {partner.sample && <p className="partner-sample">Sample admin — the organization is fictional, so no code is needed.</p>}
        {item && signedIn && <p className="pa-crumb"><Link className="org-text-link" to={base}>← Admin</Link></p>}
        <h1 ref={headRef} tabIndex={-1}>{item && signedIn ? ITEM_TITLES[item] : `${partner.name} admin`}</h1>
        {!signedIn ? <SignIn partner={partner} onIn={onIn} />
          : item ? <PilotItem id={item} partner={partner} pkg={pkg} k={k} admin />
            : (
              <>
                <p className="partner-intro">Everything DeftBrain does for {partner.name}, one page each. Questions or changes: <a className="org-text-link" href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
                {GROUPS.map(([title, ids]) => (
                  <section key={title} className="pa-group" aria-labelledby={`pa-${ids[0]}`}>
                    <h2 id={`pa-${ids[0]}`}>{title}</h2>
                    <ul className="pa-list">{ids.map(id => <li key={id}><Link to={`${base}/${id}`}>{ITEM_TITLES[id]}</Link></li>)}</ul>
                  </section>
                ))}
                {!partner.sample && <p><button type="button" className="org-pricing-signout" onClick={signOut}>Sign out</button></p>}
              </>
            )}
      </section>
      <PartnerFooter partner={partner} />
    </main>
  );
}
