import React, { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { formatCurrency } from '../utils/formatLocale';

// Organization pricing behind an access code (owner, 2026-11-26), shown inside
// the Organizations page's Pricing section since 2026-11-30 (owner): the code
// box sits beside the intro and the prices open below it. The prices come from
// POST /api/pricing-access (backend/routes/pricing-access.js) and only for the
// right code, so they are never in this bundle. The code is kept for this tab
// only, so a refresh doesn't ask again.
const CONTACT = 'orgs@DeftBrain.com';
const CODE_KEY = 'deft:pricing-code';
// Signed out after 15 minutes without a click or key (owner, 2026-11-26), and
// the saved code is dropped too, so a shared screen doesn't stay open.
const SEEN_KEY = 'deft:pricing-seen';
const IDLE_MIN = 15;
const IDLE_MS = IDLE_MIN * 60 * 1000;

// Prices are set in US dollars whatever the visitor's locale.
const usd = n => formatCurrency(n, 'en-US', 'USD');

// Prices by audience (owner, 2026-11-26): each audience has a per-person rate
// for the first 100,000 people, a third of it after that, and a minimum. Rates
// come from the server with the rest of the prices (pricing model, "Market by
// audience"). A code can carry the organization's audience, which opens there.
function quoteFor(people, a, upTo) {
  const first = Math.min(people, upTo) * a.perPerson;
  const after = Math.max(0, people - upTo) * a.perPersonAfter;
  return Math.max(a.minimum, Math.round((first + after) / 10) * 10);
}
const compact = n => new Intl.NumberFormat('en-US', { notation: 'compact' }).format(n);
// What the quote works out to per person: the minimum and the lower rate past
// 100,000 make it differ from the listed rate. Under 10¢ keeps a decimal.
const perText = n => {
  if (n >= 1) return `$${n.toFixed(2)}`;
  const c = n * 100;
  return `${c < 10 ? Number(c.toFixed(1)) : Math.round(c)}¢`;
};
const rateText = n =>(n < 1 ? `${Math.round(n * 100)}¢` : `$${Number.isInteger(n) ? n : n.toFixed(2)}`);

// Old links (pricing emails, bookmarks) land on the Pricing section, which
// unlocks from the saved code if there is one.
export default function OrgPricingPage() {
  return <Navigate to="/organizations#pricing" replace />;
}

export function usePricingAccess() {
  const [code, setCode] = useState('');
  const [pricing, setPricing] = useState(null);
  const [status, setStatus] = useState('idle'); // idle | checking | wrong | closed | failed | signedout | timedout
  const resultRef = useRef(null);
  const codeRef = useRef(null);

  const unlock = async (value, quiet) => {
    if (!value.trim()) return;
    setStatus('checking');
    try {
      const res = await fetch('/api/pricing-access', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: value }),
      });
      if (res.ok) {
        setPricing(await res.json());
        setStatus('idle');
        try { sessionStorage.setItem(CODE_KEY, value); sessionStorage.setItem(SEEN_KEY, String(Date.now())); } catch (_) { /* this tab only; nothing else */ }
        if (!quiet) setTimeout(() => { resultRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); resultRef.current?.focus({ preventScroll: true }); }, 120);
        return;
      }
      try { sessionStorage.removeItem(CODE_KEY); } catch (_) { /* nothing to clear */ }
      setStatus(res.status === 401 ? 'wrong' : res.status === 503 ? 'closed' : 'failed');
    } catch (_) {
      setStatus('failed');
    }
  };

  const signOut = reason => {
    try { sessionStorage.removeItem(CODE_KEY); sessionStorage.removeItem(SEEN_KEY); } catch (_) { /* nothing to clear */ }
    setPricing(null);
    setCode('');
    setStatus(reason);
    setTimeout(() => codeRef.current?.focus(), 120);
  };

  useEffect(() => {
    let saved = '';
    let seen = 0;
    try { saved = sessionStorage.getItem(CODE_KEY) || ''; seen = Number(sessionStorage.getItem(SEEN_KEY)) || 0; } catch (_) { /* no saved code */ }
    if (!saved) return;
    if (Date.now() - seen < IDLE_MS) unlock(saved, true);
    else signOut('timedout');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // While pricing is open, any click or key counts as activity. A check every
  // 30s (and on returning to the tab) also catches a laptop that slept.
  useEffect(() => {
    if (!pricing) return undefined;
    const touch = () => { try { sessionStorage.setItem(SEEN_KEY, String(Date.now())); } catch (_) { /* best effort */ } };
    const check = () => {
      let seen = 0;
      try { seen = Number(sessionStorage.getItem(SEEN_KEY)) || 0; } catch (_) { /* treat as idle */ }
      if (Date.now() - seen >= IDLE_MS) signOut('timedout');
    };
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    window.addEventListener('pointerdown', touch);
    window.addEventListener('keydown', touch);
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(check, 30000);
    return () => {
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [pricing]); // eslint-disable-line react-hooks/exhaustive-deps

  return { code, setCode, pricing, status, setStatus, unlock, signOut, resultRef, codeRef };
}

// The small code box beside the Pricing intro; once open, who it's for and Sign out.
export function PricingGate({ access }) {
  const { code, setCode, pricing, status, setStatus, unlock, signOut, codeRef } = access;
  if (pricing) {
    return (
      <p className="org-code-entry org-code-open">
        {pricing.org && <span>Pricing for <b>{pricing.org}</b></span>}
        <button type="button" className="org-pricing-signout" onClick={() => signOut('signedout')}>Sign out</button>
      </p>
    );
  }
  return (
    <form className="org-code-entry" onSubmit={e => { e.preventDefault(); if (status !== 'checking') unlock(code); }}>
      <label>Access code<input ref={codeRef} type="text" value={code} onChange={e => { setCode(e.target.value); if (status !== 'checking') setStatus('idle'); }} autoComplete="off" spellCheck="false" /></label>
      <button type="submit" className="org-btn org-btn-primary" disabled={status === 'checking' || !code.trim()}>{status === 'checking' ? 'Checking…' : 'View pricing'}</button>
      <span className="org-code-status" role="status">
        {status === 'wrong' && 'That code didn’t match.'}
        {status === 'closed' && <>Pricing isn’t open yet. Email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</>}
        {status === 'failed' && 'Something went wrong. Try again in a moment.'}
        {status === 'signedout' && 'Signed out.'}
        {status === 'timedout' && `Signed out after ${IDLE_MIN} minutes without activity.`}
      </span>
    </form>
  );
}

// The prices, shown under the intro once a code is accepted.
export function PricingResult({ access }) {
  const { pricing, resultRef } = access;
  const [people, setPeople] = useState('');
  const [audienceKey, setAudienceKey] = useState('');
  if (!pricing) return null;
  const aud = pricing.audiences.find(a => a.key === (audienceKey || pricing.audience)) || pricing.audiences[0];
  const peopleN = Math.floor(Number(people));
  const quote = peopleN > 0 ? quoteFor(peopleN, aud, pricing.upTo) : undefined;
  return (
    <div ref={resultRef} tabIndex={-1} className="org-pricing-result">
      {pricing.audiences.length > 1 && (
      <div className="org-table-wrap">
        <table className="org-pricing-table">
          <thead><tr><th scope="col">Organization</th><th scope="col">Per person a year</th><th scope="col">Minimum a year</th></tr></thead>
          <tbody>{pricing.audiences.map(a => (
            <tr key={a.key} className={a.key === aud.key ? 'is-yours' : undefined}>
              <th scope="row">{a.label}</th><td>{rateText(a.perPerson)} per {a.unit}</td><td>{usd(a.minimum)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      )}
      <div className="org-quote org-pricing-calc">
        {pricing.audiences.length > 1 && (
          <label>Your organization
            <select value={aud.key} onChange={e => setAudienceKey(e.target.value)}>
              {pricing.audiences.map(a => <option key={a.key} value={a.key}>{a.label}</option>)}
            </select>
          </label>
        )}
        <div className="org-quote-wide org-pricing-size-pick" role="group" aria-labelledby="org-size-q">
          <span id="org-size-q" className="org-pricing-q">How many {aud.units}?</span>
          {aud.counts && <span className="org-pricing-hint">{aud.counts}</span>}
          <div className="org-pricing-sizes">
            {aud.sizes.map(n => (
              <button key={n} type="button" className="org-pricing-size" aria-pressed={peopleN === n} onClick={() => setPeople(String(n))}>{compact(n)}</button>
            ))}
          </div>
        </div>
        <p className="org-quote-wide org-pricing-hint">Minimum {usd(aud.minimum)} a year.</p>
        <p className="org-quote-wide org-pricing-yours" aria-live="polite">
          {quote === undefined ? 'Pick a size to see your price.'
            : <>Your price: <strong>{usd(quote)}</strong> a year, or <strong>{perText(quote / peopleN)}</strong> per {aud.unit}</>}
        </p>
      </div>
      <ul className="org-pricing-notes">{pricing.notes.map(n => <li key={n}>{n}</li>)}</ul>
      <p className="org-price-small">Prices in {pricing.currency}. Questions? <a className="org-text-link" href={`mailto:${CONTACT}`}>{CONTACT}</a></p>
    </div>
  );
}
