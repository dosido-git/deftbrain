import React, { useEffect, useMemo, useRef, useState } from 'react';
import EDITABLE from '../data/partnerEditable.json';

// The edit form for one Admin page (owner, 2026-11-30). Fields come from
// src/data/partnerEditable.json, the same list the server checks against, and
// start from what the page shows now: the organization's saved edit, or
// DeftBrain's default. Saving and "back to default" are the caller's (onSave,
// onReset), so a sample partner can keep its edits in the browser.
// [section, fields] runs in the JSON's order; fields without a section form one unnamed run.
const sections = fields => fields.reduce((out, f) => {
  const s = f.section || '';
  if (out.length && out[out.length - 1][0] === s) out[out.length - 1][1].push(f); else out.push([s, [f]]);
  return out;
}, []);
const blankContact = { label: '', phone: '', url: '', urlText: '', hours: '' };

function ContactsField({ value, onChange, max }) {
  const rows = value.length ? value : [blankContact];
  const set = (i, k, v) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="pe-contacts">
      {rows.map((c, i) => (
        <fieldset key={i} className="pe-contact">
          <legend>Contact {i + 1}</legend>
          <label>What to say<input type="text" value={c.label || ''} maxLength={120} onChange={e => set(i, 'label', e.target.value)} /></label>
          <label>Phone<input type="tel" value={c.phone || ''} maxLength={30} onChange={e => set(i, 'phone', e.target.value)} /></label>
          <label>Link (https://, your site or DeftBrain)<input type="url" value={c.url || ''} maxLength={300} onChange={e => set(i, 'url', e.target.value)} /></label>
          <label>Link text<input type="text" value={c.urlText || ''} maxLength={40} onChange={e => set(i, 'urlText', e.target.value)} /></label>
          <label>Hours<input type="text" value={c.hours || ''} maxLength={40} onChange={e => set(i, 'hours', e.target.value)} /></label>
          {rows.length > 1 && <button type="button" className="org-pricing-signout" onClick={() => onChange(rows.filter((_, j) => j !== i))}>Remove this contact</button>}
        </fieldset>
      ))}
      {rows.length < max && <button type="button" className="org-btn org-btn-outline" onClick={() => onChange([...rows, blankContact])}>Add a contact</button>}
    </div>
  );
}

function ToolsField({ value, onChange, max, allTools }) {
  const chosen = new Set(value);
  const sorted = useMemo(() => [...allTools].sort((a, b) => a.title.localeCompare(b.title)), [allTools]);
  return (
    <div className="pe-tools">
      <p className="pe-hint">{chosen.size} of {max} chosen</p>
      <ul>{sorted.map(t => (
        <li key={t.id}><label>
          <input type="checkbox" checked={chosen.has(t.id)} disabled={!chosen.has(t.id) && chosen.size >= max}
            onChange={e => onChange(e.target.checked ? [...value, t.id] : value.filter(id => id !== t.id))} />
          <span>{t.title}<span className="pe-tool-note">{t.tagline}</span></span>
          <a className="org-text-link pe-tool-view" href={`/${t.id}`} target="_blank" rel="noopener noreferrer">View ↗<span className="sr-only"> {t.title} (opens in a new tab)</span></a>
        </label></li>
      ))}</ul>
    </div>
  );
}

// Any picture, any shape (owner, 2026-12-05): drawn onto a canvas in the browser,
// its longest side cut to `side` pixels and the file squeezed under `max` bytes,
// so the server only ever gets a PNG or WebP it checks again.
async function fitPicture(file, side, max) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    const w0 = img.naturalWidth || side; const h0 = img.naturalHeight || side; // an SVG without a size
    let scale = Math.min(1, side / Math.max(w0, h0));
    for (let i = 0; i < 8; i++, scale *= 0.8) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w0 * scale)); c.height = Math.max(1, Math.round(h0 * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      for (const [type, q] of [['image/webp', 0.9], ['image/png'], ['image/webp', 0.75]]) {
        const d = c.toDataURL(type, q);
        if (/^data:image\/(png|webp);/.test(d) && d.length * 0.75 <= max) return d;
      }
    }
    return null;
  } catch (_) { return null; } finally { URL.revokeObjectURL(url); }
}

// A picture upload. `fallback` is the logo DeftBrain set up, shown again at once after Revert.
function ImageField({ id, value, max, side = 800, onChange, onError, fallback, noReset = false }) {
  const [busy, setBusy] = useState(false);
  const pick = async e => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type)) { onError('Please choose a picture file.'); return; }
    setBusy(true);
    const d = await fitPicture(file, side, max);
    setBusy(false);
    if (d) onChange(d); else onError('That picture couldn’t be read. Try a PNG, JPEG, WebP or SVG file.');
  };
  const shown = value || fallback;
  return (
    <span className="pe-image">
      {shown && <img src={shown} alt="Chosen now" height="72" />}
      <input id={id} type="file" accept="image/*" onChange={pick} disabled={busy} />
      {busy && <span role="status">Resizing…</span>}
      {!noReset && /^data:/.test(value || '') && <button type="button" className="org-pricing-signout" onClick={() => onChange('')}>Revert</button>}
    </span>
  );
}

// The color picker and its hex code, kept in step (owner, 2026-12-05: typing the code avoids mismatches).
function ColorField({ id, value, onChange }) {
  const [hex, setHex] = useState(value || '');
  useEffect(() => { setHex(value || ''); }, [value]);
  const type = v => { const x = v.trim(); setHex(x); const full = /^#?[0-9a-f]{6}$/i.test(x) ? `#${x.replace('#', '')}`.toLowerCase() : null; if (full) onChange(full); };
  return (
    <span className="pe-color">
      <input id={id} type="color" value={value || '#18324a'} onChange={e => onChange(e.target.value)} aria-label="Pick a color" />
      <input type="text" className="pe-hex" value={hex} placeholder="#18324a" maxLength={7} spellCheck={false} aria-label="Hex code, like #1d4e89" onChange={e => type(e.target.value)} />
      {!value && <span className="pe-hint">DeftBrain default</span>}
    </span>
  );
}

// Footer badges: a picture, a few words describing it (read aloud), and an optional link.
function BadgesField({ value, onChange, max, each, side, onError }) {
  const set = (i, k, v) => onChange(value.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="pe-contacts">
      {value.map((b, i) => (
        <fieldset key={i} className="pe-contact">
          <legend>Badge {i + 1}</legend>
          <ImageField id={`pe-badge-${i}`} value={b.src} max={each} side={side} onChange={v => set(i, 'src', v)} onError={onError} noReset />
          <label>What it shows (read aloud to screen-reader users)<input type="text" value={b.alt || ''} maxLength={80} onChange={e => set(i, 'alt', e.target.value)} /></label>
          <label>Link (optional, https://)<input type="url" value={b.url || ''} maxLength={300} onChange={e => set(i, 'url', e.target.value)} /></label>
          <button type="button" className="org-pricing-signout" onClick={() => onChange(value.filter((_, j) => j !== i))}>Remove this badge</button>
        </fieldset>
      ))}
      {value.length < max && <button type="button" className="org-btn org-btn-outline" onClick={() => onChange([...value, { src: '', alt: '', url: '' }])}>Add a badge</button>}
    </div>
  );
}

export default function PartnerEdit({ item, initial, defaults = {}, allTools = [], onSave, onReset, onCancel, canReset }) {
  const spec = EDITABLE.items[item];
  const [form, setForm] = useState(() => {
    const f = {};
    for (const x of spec.fields) {
      const v = initial[x.key];
      f[x.key] = x.type === 'lines' || x.type === 'cidrs' ? (Array.isArray(v) ? v.join('\n') : v || '')
        : x.type === 'contacts' || x.type === 'tools' || x.type === 'badges' ? (Array.isArray(v) ? v : [])
          : v ?? '';
    }
    return f;
  });
  const [status, setStatus] = useState({ state: 'idle' });
  const statusRef = useRef(null);
  const formRef = useRef(null);
  // Opening the form puts the window and focus on its first field.
  useEffect(() => { const t = setTimeout(() => { const el = formRef.current?.querySelector('input, textarea'); el?.scrollIntoView({ block: 'center' }); el?.focus({ preventScroll: true }); }, 120); return () => clearTimeout(t); }, []);
  const set = (k, v) => { setForm(f => ({ ...f, [k]: v })); if (status.state !== 'saving') setStatus({ state: 'idle' }); };

  const submit = async e => {
    e.preventDefault();
    setStatus({ state: 'saving' });
    const data = { ...form };
    if (data.contacts) data.contacts = data.contacts.filter(c => c.label || c.phone || c.url);
    if (data.badges) data.badges = data.badges.filter(b => b.src);
    const r = await onSave(data);
    setStatus(r.ok ? { state: 'idle' } : { state: 'error', message: r.message });
    if (!r.ok) setTimeout(() => statusRef.current?.focus(), 50);
  };

  const resetIt = async () => {
    const r = await onReset();
    if (r && !r.ok) { setStatus({ state: 'error', message: r.message }); setTimeout(() => statusRef.current?.focus(), 50); }
  };

  return (
    <form ref={formRef} className="pe-form" onSubmit={submit}>
      {/* Fields come in the order they appear on the page, grouped by part of the page (owner, 2026-12-05). */}
      {sections(spec.fields).map(([section, fields]) => {
        const body = fields.map(f => {
        const id = `pe-${item}-${f.key}`;
        if (f.type === 'contacts') return <div key={f.key} className="pe-field"><span className="pe-label">{f.label}</span><ContactsField value={form[f.key]} max={f.max} onChange={v => set(f.key, v)} /></div>;
        if (f.type === 'image') return <div key={f.key} className="pe-field"><label className="pe-label" htmlFor={id}>{f.label}</label><ImageField id={id} value={form[f.key]} max={f.max} side={f.side} fallback={defaults[f.key]} onChange={v => set(f.key, v)} onError={m => setStatus({ state: 'error', message: m })} /></div>;
        if (f.type === 'badges') return <div key={f.key} className="pe-field"><span className="pe-label">{f.label}</span><BadgesField value={form[f.key]} max={f.max} each={f.each} side={f.side} onChange={v => set(f.key, v)} onError={m => setStatus({ state: 'error', message: m })} /></div>;
        if (f.type === 'tools') return <div key={f.key} className="pe-field"><span className="pe-label">{f.label}</span><ToolsField value={form[f.key]} max={f.max} allTools={allTools} onChange={v => set(f.key, v)} /></div>;
        return (
          <div key={f.key} className="pe-field">
            <label className="pe-label" htmlFor={id}>{f.label}</label>
            {f.type === 'textarea' || f.type === 'lines' || f.type === 'cidrs'
              ? <textarea id={id} value={form[f.key]} maxLength={f.type === 'textarea' ? f.max : undefined} rows={f.type === 'textarea' ? Math.min(16, Math.max(3, String(form[f.key]).split('\n').length + 1)) : 4} onChange={e => set(f.key, e.target.value)} />
              : f.type === 'color'
                ? <ColorField id={id} value={form[f.key]} onChange={v => set(f.key, v)} />
                : <input id={id} type={f.type === 'number' ? 'number' : f.type === 'phone' ? 'tel' : f.type === 'link' ? 'url' : 'text'} min={f.type === 'number' ? 0 : undefined} max={f.type === 'number' ? f.max : undefined} maxLength={f.type === 'text' ? f.max : undefined} value={form[f.key]} onChange={e => set(f.key, e.target.value)} />}
          </div>
        );
        });
        return section ? <fieldset key={section} className="pe-section"><legend>{section}</legend>{body}</fieldset> : <React.Fragment key="all">{body}</React.Fragment>;
      })}
      <div className="pe-actions">
        <button type="submit" className="org-btn org-btn-primary" disabled={status.state === 'saving'}>{status.state === 'saving' ? 'Saving…' : 'Save'}</button>
        <button type="button" className="org-btn org-btn-outline" onClick={onCancel}>Cancel</button>
        {canReset && <button type="button" className="org-pricing-signout" onClick={resetIt}>Go back to DeftBrain’s default</button>}
      </div>
      <p ref={statusRef} tabIndex={-1} className="pe-status" role="status">{status.state === 'error' && status.message}</p>
    </form>
  );
}
