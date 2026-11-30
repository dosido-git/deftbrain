import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import SiteHeader from './SiteHeader';
import { useTheme } from '../hooks/useTheme';
import { useDocumentHead } from '../hooks/useDocumentHead';
import { useNoindex } from '../hooks/useNoindex';
import CENTER from '../data/partnerCenter.json';
import './OrganizationsPage.css';
import './ChooseTools.css';

// /partners/choose-tools — a prospect picks up to ten tools: start from a
// ready-made package, then add or remove any tool (owner, 2026-11-29). No
// backend: like the quote form, the choice becomes an email the visitor sends.
const MAX = 10;
const firstCategory = t => (Array.isArray(t.categories) && t.categories[0]) || t.category || 'Other';

export default function ChooseTools({ allTools = [] }) {
  const { isDark, toggleTheme } = useTheme();
  useDocumentHead({ title: 'Choose your tools', description: 'Pick a ready-made package or up to ten DeftBrain tools for your community.', canonicalPath: '/partners/choose-tools' });
  useNoindex();
  useEffect(() => {
    document.body.classList.add('db-sand-page');
    return () => { document.body.classList.remove('db-sand-page'); };
  }, []);

  const byId = useMemo(() => Object.fromEntries(allTools.map(t => [t.id, t])), [allTools]);
  const groups = useMemo(() => {
    const g = {};
    for (const t of allTools) if (t.id !== 'ToolFinder') (g[firstCategory(t)] = g[firstCategory(t)] || []).push(t);
    return Object.entries(g).sort((a, b) => a[0].localeCompare(b[0])).map(([cat, list]) => [cat, list.sort((a, b) => a.title.localeCompare(b.title))]);
  }, [allTools]);

  const [pkgId, setPkgId] = useState('');
  const [picked, setPicked] = useState([]);
  const [org, setOrg] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const choosePackage = id => {
    setPkgId(id);
    setPicked([...(CENTER.packages.find(p => p.id === id)?.tools || [])].filter(t => byId[t]).slice(0, MAX));
    setError('');
  };
  const toggle = id => {
    setError('');
    if (picked.includes(id)) setPicked(picked.filter(x => x !== id));
    else if (picked.length >= MAX) setError(`You can choose up to ${MAX}. Remove one to add another.`);
    else setPicked([...picked, id]);
  };

  const send = e => {
    e.preventDefault();
    if (!org.trim()) { setError('Enter your organization’s name.'); return; }
    if (!picked.length) { setError('Choose a package or at least one tool.'); return; }
    const pkg = CENTER.packages.find(p => p.id === pkgId);
    const body = [
      `Organization: ${org.trim()}`,
      `Started from: ${pkg ? pkg.title : 'my own picks'}`,
      '',
      `Tools (${picked.length}):`,
      ...picked.map(id => `- ${byId[id]?.title || id}`),
      ...(notes.trim() ? ['', `Notes: ${notes.trim()}`] : []),
    ].join('\n');
    window.location.href = `mailto:Org@deftbrain.com?subject=${encodeURIComponent(`Our tools: ${org.trim()}`)}&body=${encodeURIComponent(body)}`;
  };

  return (
    <main className="org-page">
      <SiteHeader isDark={isDark} onToggleTheme={toggleTheme} showCurrency={false} />
      <form className="org-shell ct-main" onSubmit={send} noValidate>
        <h1>Choose up to {MAX} tools for your community</h1>
        <p className="ct-lede">Start from a ready-made package, then add or remove any tool. Or skip the packages and pick your own. <Link className="org-text-link" to="/organizations#pilot">Back to the pilot →</Link></p>

        <fieldset className="ct-block">
          <legend>1. Start from a package (optional)</legend>
          <div className="ct-packages">{CENTER.packages.map(p => (
            <label key={p.id} className={`ct-pkg${pkgId === p.id ? ' is-on' : ''}`}>
              <input type="radio" name="ct-package" checked={pkgId === p.id} onChange={() => choosePackage(p.id)} />
              <span><b>{p.title}</b><small>{p.tools.map(id => byId[id]?.title).filter(Boolean).join(', ')}</small></span>
            </label>
          ))}</div>
        </fieldset>

        <fieldset className="ct-block">
          <legend>2. Add or remove tools <span className="ct-count" aria-live="polite">{picked.length} of {MAX} chosen</span></legend>
          <div className="ct-groups">{groups.map(([cat, list]) => (
            <div key={cat} className="ct-group">
              <h2>{cat}</h2>
              {list.map(t => (
                <label key={t.id} className="ct-tool">
                  <input type="checkbox" checked={picked.includes(t.id)} onChange={() => toggle(t.id)} />
                  <span><b>{t.title}</b> <small>{t.tagline}</small></span>
                </label>
              ))}
            </div>
          ))}</div>
        </fieldset>

        <fieldset className="ct-block ct-send">
          <legend>3. Send your choice</legend>
          <label>Organization<input type="text" value={org} onChange={e => { setOrg(e.target.value); setError(''); }} autoComplete="organization" placeholder="People's Credit Union" /></label>
          <label>Anything we should know (optional)<textarea rows="3" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Who you serve, and the questions they bring you most" /></label>
          {error && <p className="ct-error" role="alert">{error}</p>}
          <div className="ct-actions">
            <button type="submit" className="org-btn org-btn-primary">Email our choice →</button>
            <span>Opens your email app with your choice filled in. Nothing is sent until you press send.</span>
          </div>
        </fieldset>
      </form>
    </main>
  );
}
