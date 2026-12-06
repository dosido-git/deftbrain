import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTheme } from '../hooks/useTheme';
import { useDocumentHead } from '../hooks/useDocumentHead';
import { useNoindex } from '../hooks/useNoindex';
import { resolvePartner } from '../hooks/usePartner';
import { PartnerBar, PartnerFooter } from './PartnerPage';
import NotFound from './NotFound';
import './OrganizationsPage.css';
import './PartnerPage.css';

// /for/<partner>/metrics — the organization's usage report inside its own page
// (owner, 2026-11-30): its band, menu and footer, like every page made for it.
// A sample partner's report comes from GET /api/partner-report/sample (fictional
// numbers); a real one only to a signed-in admin (report codes retired 2026-12-05).
// Numbers are already rounded and small groups hidden by backend/lib/partnerReport.js.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (ym, short) => { const [y, m] = ym.split('-'); const n = MONTHS[Number(m) - 1] || ym; return `${short ? n.slice(0, 3) : n} ${y}`; };
const dayName = d => { const [y, m, dd] = d.split('-').map(Number); return `${MONTHS[m - 1].slice(0, 3)} ${dd}, ${y}`; };
const num = v => (v === null || v === undefined ? 'fewer than 20' : Number(v).toLocaleString('en-US'));
const OTHER = 'Other DeftBrain experiences';
const ALL = 'All experiences in the package';

// Pilot / Subscription for a month, or '' outside both (same rule as the printable report).
function phaseOf(ym, t) {
  if (!t) return '';
  if (t.subscriptionStart && `${ym}-01` >= t.subscriptionStart) return 'Subscription';
  if (t.pilotStart && `${ym}-31` >= t.pilotStart && (!t.pilotEnd || `${ym}-01` <= t.pilotEnd)) return 'Pilot';
  return '';
}

function MonthChart({ rows }) {
  const W = 820; const H = 280; const L = 48; const B = 36; const T = 38;
  const max = Math.max(20, ...rows.flatMap(x => [x.visits || 0, x.started || 0]));
  const step = 10 ** Math.floor(Math.log10(max));
  const top = Math.ceil(max / step) * step;
  const y = v => T + (H - T - B) * (1 - v / top);
  const slot = (W - L) / rows.length; const bw = Math.min(34, slot / 3);
  const bar = (v, x, cls) => (v === null
    ? <text x={x + bw / 2} y={y(0) - 6} textAnchor="middle" className="pm-small">&lt;20</text>
    : <g><rect x={x} y={y(v)} width={bw} height={y(0) - y(v)} rx="3" className={cls} /><text x={x + bw / 2} y={y(v) - 5} textAnchor="middle" className="pm-small">{v.toLocaleString('en-US')}</text></g>);
  const label = rows.map(x => `${x.label}${x.phase ? ` (${x.phase.toLowerCase()})` : ''}: ${num(x.visits)} visits, ${num(x.started)} tool uses`).join('; ');
  return (
    <>
      <svg className="pm-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Visits and tool uses by month. ${label}`}>
        {rows.map((x, i) => {
          if (!x.phase || (i > 0 && rows[i - 1].phase === x.phase)) return null;
          let j = i; while (j + 1 < rows.length && rows[j + 1].phase === x.phase) j += 1;
          const x0 = L + slot * i;
          return (
            <g key={x.label}>
              {x.phase === 'Pilot'
                ? <rect x={x0} y={T - 22} width={slot * (j - i + 1)} height={H - B - T + 22} className="pm-pilot" />
                : i > 0 && <line x1={x0} x2={x0} y1={T - 22} y2={H - B} className="pm-divide" />}
              <text x={x0 + 8} y={T - 6} className="pm-phase">{x.phase}</text>
            </g>
          );
        })}
        {[0, 0.5, 1].map(f => { const v = Math.round(top * f); return <g key={f}><line x1={L} x2={W} y1={y(v)} y2={y(v)} className="pm-grid" /><text x={L - 8} y={y(v) + 4} textAnchor="end">{v.toLocaleString('en-US')}</text></g>; })}
        {rows.map((x, i) => {
          const cx = L + slot * i + slot / 2;
          return <g key={x.label}>{bar(x.visits, cx - bw - 2, 'pm-bar-visits')}{bar(x.started, cx + 2, 'pm-bar-uses')}<text x={cx} y={H - 12} textAnchor="middle">{x.label}</text></g>;
        })}
      </svg>
      <p className="pm-legend"><span className="pm-key pm-bar-visits" />Visits <span className="pm-key pm-bar-uses" />Tool uses</p>
    </>
  );
}

function Table({ head, rows, cols }) {
  return (
    <div className="org-table-wrap">
      <table className="org-pricing-table pm-table">
        <thead><tr><th scope="col">{head}</th>{cols.map(([, h]) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(x => (
          <tr key={x.label}><th scope="row">{x.name || x.label}</th>{cols.map(([k, h]) => <td key={h} className={x[k] === null ? 'pm-hid' : undefined}>{num(x[k])}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}

// The report as plain text for an email the admin sends from their own mail app
// (owner, 2026-12-05). shortcut: mailto bodies over ~2,000 characters get cut by
// some mail apps, so lists are capped; send the printed PDF if they need it all.
export function reportEmail(r, { name, period, titleOf }) {
  const n = v => num(v);
  const line = (label, v) => `- ${label}: ${n(v)}`;
  const tools = r.sensitive ? [] : r.byExperience.filter(x => x.label !== OTHER && x.label !== ALL && x.started)
    .sort((a, b) => b.started - a.started).slice(0, 10);
  const parts = [
    `Usage Summary for ${name}'s DeftBrain page, ${period}.`,
    `Visits: ${n(r.totals.visits)}\nTool uses: ${n(r.totals.started)}${tools[0] ? `\nMost used tool: ${titleOf(tools[0].label)}` : ''}`,
    tools.length && `Tools used:\n${tools.map(x => line(titleOf(x.label), x.started)).join('\n')}`,
    !r.sensitive && r.byTopic.length && `What people came for:\n${r.byTopic.slice(0, 8).map(x => line(x.label, x.started)).join('\n')}`,
    r.sensitive && 'This package includes support and wellbeing tools, so it is reported as a whole.',
    'Totals only: groups under 20 are shown as "fewer than 20", and nobody\'s typing is ever shown.',
    '— Generated by DeftBrain · deftbrain.com',
  ].filter(Boolean);
  return `mailto:?subject=${encodeURIComponent(`${name} — DeftBrain Usage Summary, ${period}`)}&body=${encodeURIComponent(parts.join('\n\n'))}`;
}

// "Pilot … · Subscription from … · Renews … (N days from today)" for the Admin home.
export function termsText(t, today = new Date().toISOString().slice(0, 10)) {
  if (!t) return '';
  const daysLeft = t.renews ? Math.round((Date.parse(t.renews) - Date.parse(today)) / 86400000) : 0;
  return [t.pilotStart && `Pilot ${dayName(t.pilotStart)}${t.pilotEnd ? ` to ${dayName(t.pilotEnd)}` : ''}`,
    t.subscriptionStart && `Subscription from ${dayName(t.subscriptionStart)}`,
    t.renews && `Renews ${dayName(t.renews)}${daysLeft > 0 ? ` (${daysLeft} days from today)` : ''}`].filter(Boolean).join(' · ');
}

export function PartnerReportView({ r, titleOf }) {
  const T = r.totals;
  const t = r.terms;
  const months = r.byMonth.map(m => ({ ...m, phase: phaseOf(m.label, t), label: monthName(m.label, true) }));
  const tools = [...r.byExperience]
    .sort((a, b) => (a.label === OTHER) - (b.label === OTHER) || (b.started || 0) - (a.started || 0))
    .map(x => ({ ...x, name: x.label === OTHER ? 'Other DeftBrain tools' : x.label === ALL ? 'All tools in the package' : titleOf(x.label) }));
  const top = r.sensitive ? null : tools.find(x => x.label !== OTHER && x.started);
  // The pilot and renewal dates live on the Admin home (termsText), not here (owner, 2026-12-03).
  return (
    <>
      <div className="pm-tiles">
        <div><b>{num(T.visits)}</b><span>Visits</span></div>
        <div><b>{num(T.started)}</b><span>Tool uses</span></div>
        {top && <div><b className="pm-tile-name">{top.name}</b><span>Most used tool</span></div>}
      </div>

      {/* Two columns wherever the page is wide enough (owner, 2026-12-03). */}
      <div className="pm-cols">
        <section>
          <h2>By month</h2>
          <MonthChart rows={months} />
          <Table head="Month" rows={months.map(m => ({ ...m, name: m.phase ? `${m.label} (${m.phase.toLowerCase()})` : m.label }))} cols={[['visits', 'Visits'], ['started', 'Tool uses']]} />
        </section>
        <section>
          <h2>Tools used</h2>
          <Table head="Tool" rows={tools} cols={[['started', 'Uses']]} />
          {r.sensitive && <p className="partner-intro">This package includes support and wellbeing tools, so it is reported as a whole: no counts per tool and no categories.</p>}
        </section>
        {r.byMember && <section><h2>By member</h2><Table head="Member" rows={r.byMember} cols={[['visits', 'Visits'], ['started', 'Tool uses']]} /></section>}
        <section>
          <h2>What people came for</h2>
          {r.sensitive ? <p className="partner-intro">Not shown for this package (reported as a whole).</p>
            : r.byTopic.length ? <Table head="Category" rows={r.byTopic.map(x => ({ ...x, name: x.trend ? `${x.label} (${x.trend})` : x.label }))} cols={[['started', 'Tool uses']]} />
              : <p className="partner-intro">No tools used in this period.</p>}
        </section>
        <section>
          <h2>Where visits came from</h2>
          {r.byLink.length ? <Table head="Link" rows={r.byLink} cols={[['visits', 'Visits']]} /> : <p className="partner-intro">No visits in this period.</p>}
        </section>
        <section>
          <h2>Busiest days</h2>
          <Table head="Day (UTC)" rows={r.byWeekday} cols={[['visits', 'Visits']]} />
        </section>
      </div>
    </>
  );
}

export default function PartnerMetrics({ allTools = [] }) {
  const { partnerId: first, memberId } = useParams();
  const partnerId = memberId ? `${first}/${memberId}` : first;
  const partner = resolvePartner(partnerId);
  const { isDark, toggleTheme } = useTheme();
  const byId = useMemo(() => Object.fromEntries(allTools.map(x => [x.id, x.title])), [allTools]);
  const [sample, setSample] = useState(null);
  const [failed, setFailed] = useState(false);
  const [mine, setMine] = useState(null);
  const [month, setMonth] = useState(() => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1)).toISOString().slice(0, 7));
  // Signed in to Admin (session cookie): the report opens here. 'out' = not signed in.
  const [access, setAccess] = useState(partner && !partner.sample ? 'checking' : null);
  const code = access === 'in' || access === 'checking';
  const given = mine;

  useDocumentHead({ title: partner ? `${partner.name} — Usage Summary` : 'Page not found', description: 'Usage Summary', canonicalPath: `/for/${partnerId}/metrics` });
  useNoindex();
  useEffect(() => {
    document.body.classList.add('db-sand-page');
    return () => { document.body.classList.remove('db-sand-page'); };
  }, []);
  useEffect(() => {
    if (!partner?.sample || given) return;
    fetch(`/api/partner-report/sample?partner=${encodeURIComponent(partnerId)}&format=json`)
      .then(res => (res.ok ? res.json() : Promise.reject()))
      .then(setSample, () => setFailed(true));
  }, [partnerId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!code) return;
    setMine(null);
    fetch('/api/partner-report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ partner: partnerId, month }) })
      .then(res => (res.status === 401 ? (setAccess('out'), null) : res.ok ? res.json() : Promise.reject()))
      .then(d => { if (d) { setAccess('in'); setMine({ report: d.report, funderHtml: d.funderHtml }); } }, () => setFailed(true));
  }, [code, month]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!partner || partner.retired) return <NotFound />;
  const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1 - i, 1)).toISOString().slice(0, 7));
  const report = given ? given.report : sample;
  const period = report && (report.fromDay ? `${report.fromDay} to ${report.toDay}` : report.from === report.to ? monthName(report.from) : report.from.slice(0, 4) === report.to.slice(0, 4) ? `${monthName(report.from).split(' ')[0]}–${monthName(report.to)}` : `${monthName(report.from)} to ${monthName(report.to)}`);
  const funder = () => {
    if (!given) return window.open(`/api/partner-report/sample?partner=${encodeURIComponent(partnerId)}&view=funder`, '_blank', 'noopener');
    const url = URL.createObjectURL(new Blob([given.funderHtml], { type: 'text/html' }));
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return undefined;
  };

  return (
    <main className={`org-page partner-page${partner.accent ? ' has-accent' : ''}`} style={partner.accent ? { '--partner': partner.accent, '--partner2': partner.accent2 || partner.accent } : undefined}>
      <PartnerBar partner={partner} isDark={isDark} toggleTheme={toggleTheme} />
      <section className="org-shell partner-main pm-main">
        <h1>Usage Summary</h1>
        {report && <p className="partner-intro">{period} visits to your DeftBrain page, and the tools used.</p>}
        {report && (
          <p className="pm-actions">
            <button type="button" className="org-btn org-btn-primary" onClick={() => window.print()}>Print</button>
            <a className="org-btn org-btn-outline" href={reportEmail(report, { name: partner.name, period, titleOf: id => byId[id] || id })}>Email</a>
            {(given ? given.funderHtml : true) && <button type="button" className="org-btn org-btn-outline" onClick={funder}>One-page summary for funders ↗</button>}
            {code && <label className="pm-month">Month <select value={month} onChange={e => setMonth(e.target.value)}>{months.map(m => <option key={m} value={m}>{monthName(m)}</option>)}</select></label>}
          </p>
        )}
        {report ? <PartnerReportView r={report} titleOf={id => byId[id] || id} />
          : partner.sample ? <p className="partner-intro" role="status">{failed ? 'The report didn’t load. Try again in a moment.' : 'Loading the report…'}</p>
            : code ? <p className="partner-intro" role="status">{failed ? 'The report didn’t load. Try again in a moment.' : 'Loading the report…'}</p>
              : <p className="partner-intro">Sign in to <Link className="org-text-link" to={`/for/${partnerId}/admin`}>Admin</Link> to see your report.</p>}
      </section>
      <PartnerFooter partner={partner} />
    </main>
  );
}
