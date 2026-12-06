import { useEffect, useState } from 'react';

// An organization's own edits to its public pages (owner, 2026-11-30), laid
// over its partners.json record. The server keeps them (GET /api/partner-content);
// a sample partner's edits stay in this browser tab, so prospects can try
// editing without signing in. The tools a visit opens read the same edits from
// sessionStorage (usePartner), so the help line under every result matches.
const OWN_KEY = 'db-partner-own';
const sampleKey = id => `db-sample-edits:${id}`;

export function applyOwn(partner, items = {}) {
  if (!partner) return partner;
  const page = items['partner-page'] || {};
  const help = items['help-line'] || {};
  const out = { ...partner };
  for (const k of ['toolsHeading', 'hoursHeading', 'packageTitle', 'intro', 'tools', 'advisor', 'address', 'accent', 'accent2', 'logo', 'tagline', 'website', 'closed', 'footerHeading', 'footerLines', 'footerNote', 'badges']) if (page[k] !== undefined) out[k] = page[k];
  // Hours are edited as lines ("Lobby: Mon–Fri 9–5"); the footer shows label and times.
  if (page.hours) out.hours = page.hours.map(l => { const i = l.indexOf(': '); return i > 0 ? [l.slice(0, i), l.slice(i + 2)] : ['', l]; });
  if (page.serviceLabel || page.servicePhone) out.serviceLine = { label: page.serviceLabel || partner.serviceLine?.label || 'Call us', phone: page.servicePhone || partner.serviceLine?.phone || '' };
  if (help.contacts) out.contacts = help.contacts;
  return out;
}

// A hint that an admin signed in from this browser, so the public page asks
// the server (never trusts the hint) before showing Edit.
const adminKey = id => `db-padmin:${id}`;
export function markAdmin(id, on) {
  try { if (on) localStorage.setItem(adminKey(id), '1'); else localStorage.removeItem(adminKey(id)); } catch (_) { /* private mode */ }
}
// Returns the signed-in admin's email ('' when not signed in), so it reads as a boolean too.
export function useIsAdmin(id) {
  const [ok, setOk] = useState('');
  useEffect(() => {
    let hint = false;
    // A consortium admin's sign-in covers its members' pages (<consortium>/<member>) too.
    try { hint = [id, String(id).split('/')[0]].some(k => localStorage.getItem(adminKey(k)) === '1'); } catch (_) { /* private mode */ }
    if (!id || !hint) return undefined;
    let live = true;
    fetch(`/api/partner-admin/me?partner=${encodeURIComponent(id)}`, { credentials: 'same-origin' })
      .then(r => (r.ok ? r.json().then(d => d.email || 'signed in') : (r.status === 401 && (markAdmin(id, false), markAdmin(String(id).split('/')[0], false)), '')))
      .then(who => { if (live) setOk(who); }, () => {});
    return () => { live = false; };
  }, [id]);
  return ok;
}

export function readSampleEdits(id) {
  try { return JSON.parse(sessionStorage.getItem(sampleKey(id)) || '{}'); } catch (_) { return {}; }
}
export function writeSampleEdits(id, items) {
  try { sessionStorage.setItem(sampleKey(id), JSON.stringify(items)); } catch (_) { /* private mode */ }
}

// The edits this visit's tools should use (set by the organization's page).
export function readOwn(id) {
  try { const x = JSON.parse(sessionStorage.getItem(OWN_KEY) || 'null'); return x && x.id === id ? x.items : {}; } catch (_) { return {}; }
}
function keepOwn(id, items) {
  try { sessionStorage.setItem(OWN_KEY, JSON.stringify({ id, items })); } catch (_) { /* private mode */ }
}

// The partner record with its public edits; `remember` also keeps them for the tools.
export function usePartnerContent(partner, { remember = false } = {}) {
  const id = partner?.id;
  const [items, setItems] = useState(() => (partner?.sample ? readSampleEdits(id) : readOwn(id)));
  useEffect(() => {
    if (!id) return undefined;
    if (partner.sample) {
      const own = readSampleEdits(id);
      setItems(own);
      if (remember) keepOwn(id, own);
      return undefined;
    }
    let live = true;
    fetch(`/api/partner-content?partner=${encodeURIComponent(id)}`)
      .then(r => (r.ok ? r.json() : { items: {} }))
      .then(d => { if (!live) return; setItems(d.items || {}); if (remember) keepOwn(id, d.items || {}); })
      .catch(() => {});
    return () => { live = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return applyOwn(partner, items);
}
