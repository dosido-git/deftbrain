// Per-partner usage report (Partner Center promise: totals only, any group
// under 20 shown as "fewer than 20", never what anyone typed or saw).
//
// A partner session is one whose first page was /for/<partner>: analytics.js
// stamps that landing path on every event of the session, so a visitor who
// moves on to a tool is still counted for the partner. Nothing here reads
// typed text — the sink never holds it.
//
//   visits   = sessions that started on the partner page (new-session page_view)
//   active   = of those, sessions with at least one click or keypress (interact)
//   started  = guidance runs started (tool_run)
//   finished = guidance runs that finished (tool_complete)

const MIN_GROUP = 20;
// Shown counts are rounded to the nearest 5 (after small groups are hidden), so
// subtracting one report from another can't recover an exact hidden number.
const ROUND_TO = 5;
const roundShown = v => (v === null || v === undefined ? v : Math.round(v / ROUND_TO) * ROUND_TO);

// Tools in a sensitive package (Partner Center: "reported for the package as a
// whole, never per experience"). A partner offering any of them gets package
// totals only: no per-experience rows and no topics.
const fs = require('fs');
const path = require('path');

const SENSITIVE_TOOLS = new Set(require('../../src/data/partnerCenter.json').packages.filter(p => p.sensitive).flatMap(p => p.tools));

// The fixed windows a partner can open by itself: whole calendar months that
// have ended (owner 2026-11-29; quarters before). Windows that don't overlap
// can't be subtracted from each other, so never add a second window size.
// "2026-10" → { from: '2026-10', to: '2026-10' }, or null if not a finished month.
function monthRange(m, now = new Date()) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''))) return null;
  if (m >= now.toISOString().slice(0, 7)) return null; // not over yet
  return { from: m, to: m };
}
function lastMonth(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
}
const MEASURES = ['visits', 'active', 'started', 'finished'];

const monthOf = at => (typeof at === 'string' ? at.slice(0, 7) : ''); // UTC month
const toolOf = path => { const m = /^\/([A-Z][A-Za-z0-9]*)$/.exec(path || ''); return m ? m[1] : null; };

function measureOf(e) {
  if (e.event === 'page_view' && e.props && e.props.newSession) return 'visits';
  if (e.event === 'interact') return 'active';
  if (e.event === 'tool_run') return 'started';
  if (e.event === 'tool_complete' && !e.props?.crashed) return 'finished';
  return null;
}

function monthsBetween(from, to) {
  const out = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

// Hide every count from 1 to MIN_GROUP-1 in one column of a breakdown. If that
// hides exactly one cell while the column total is shown, the total minus the
// others would give it back, so the next-smallest visible non-zero cell is
// hidden too. Zero is shown: it describes no one.
function suppressColumn(values, totalShown) {
  const out = values.map(v => (v > 0 && v < MIN_GROUP ? null : v));
  const hidden = out.filter(v => v === null).length;
  if (hidden === 1 && totalShown) {
    let at = -1;
    out.forEach((v, i) => { if (v > 0 && (at < 0 || v < out[at])) at = i; });
    if (at >= 0) out[at] = null;
  }
  return out;
}

function suppressTable(rows, totals) {
  const shown = {};
  for (const k of MEASURES) {
    if (!(k in totals)) continue;
    const t = totals[k];
    shown[k] = t > 0 && t < MIN_GROUP ? null : t;
    const col = suppressColumn(rows.map(r => r[k] || 0), shown[k] !== null);
    rows.forEach((r, i) => { r[k] = col[i]; });
  }
  return { rows, totals: shown };
}

// The partner's agreement dates (partners.json, YYYY-MM-DD, all optional):
// pilotStart, pilotEnd, subscriptionStart, renews. The report is read against
// them: which months were the pilot, when the subscription began, when it renews.
const DAY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
function termsOf(p = {}) {
  const t = {};
  for (const k of ['pilotStart', 'pilotEnd', 'subscriptionStart', 'renews']) if (DAY_RE.test(String(p[k] || ''))) t[k] = p[k];
  return Object.keys(t).length ? t : null;
}

// Fictional dates for a sample report: a 90-day pilot over its first three
// months, then a yearly subscription from the fourth.
function sampleTerms(from) {
  const [y, m] = from.split('-').map(Number);
  const d = (yy, mm, dd) => new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10);
  return { pilotStart: d(y, m, 1), pilotEnd: d(y, m + 3, 0), subscriptionStart: d(y, m + 3, 1), renews: d(y + 1, m + 3, 0) };
}

function buildPartnerReport(events, partnerId, { partner = {}, from, to, fromDay, toDay, categoryOf = () => null } = {}) {
  const landing = `/for/${partnerId}`;
  // A consortium's report covers its own page and every member's (2026-11-27).
  const members = partner.members && typeof partner.members === 'object' ? partner.members : null;
  // The usage report's own page (/for/<id>/metrics) is staff reading numbers, not a visit.
  const isMine = l => typeof l === 'string' && !/\/metrics$/.test(l) && (l === landing || (members && l.startsWith(`${landing}/`)));
  const mine = events.filter(e => e && e.kind === 'event' && isMine(e.landing) && measureOf(e));
  const months = mine.map(e => monthOf(e.at)).filter(Boolean).sort();
  // A pilot's midpoint and final reports follow its own dates, not calendar
  // months: fromDay/toDay (YYYY-MM-DD, owner report only) narrow the window to
  // those days, and the months shown are the ones they touch.
  const start = (fromDay && fromDay.slice(0, 7)) || from || months[0] || new Date().toISOString().slice(0, 7);
  const end = (toDay && toDay.slice(0, 7)) || to || months[months.length - 1] || start;
  const inRange = e => {
    const m = monthOf(e.at); const d = typeof e.at === 'string' ? e.at.slice(0, 10) : '';
    return m >= start && m <= end && (!fromDay || d >= fromDay) && (!toDay || d <= toDay);
  };
  const rows = mine.filter(inRange);

  const totals = Object.fromEntries(MEASURES.map(k => [k, 0]));
  for (const e of rows) totals[measureOf(e)] += 1;

  const byMonth = monthsBetween(start, end).map(m => ({ label: m, visits: 0, active: 0, started: 0, finished: 0 }));
  const monthAt = Object.fromEntries(byMonth.map(r => [r.label, r]));
  for (const e of rows) { const r = monthAt[monthOf(e.at)]; if (r) r[measureOf(e)] += 1; }

  // Experiences: the package's own tools always listed (zeros included), every
  // other tool folded into one row so a rarely used one can't single anyone out.
  const pkg = Array.isArray(partner.tools) ? partner.tools : [];
  const byTool = Object.fromEntries(pkg.map(id => [id, { label: id, started: 0, finished: 0 }]));
  const other = { label: 'Other DeftBrain experiences', started: 0, finished: 0 };
  for (const e of rows) {
    const k = measureOf(e);
    if (k !== 'started' && k !== 'finished') continue;
    const id = toolOf(e.path);
    (id && byTool[id] ? byTool[id] : other)[k] += 1;
  }

  // Where visits came from: the launch kit's tracked links are ?ref=<partner>-<channel>.
  const channels = {};
  for (const e of rows) {
    if (measureOf(e) !== 'visits') continue;
    const ref = typeof e.ref === 'string' ? e.ref : '';
    // A consortium's members tag their links <consortium>/<member>-<channel>.
    const memberTag = members && Object.keys(members).map(mid => `${partnerId}/${mid}-`).find(tag => ref.startsWith(tag));
    const label = ref.startsWith(`${partnerId}-`) ? ref.slice(partnerId.length + 1)
      : memberTag ? ref.slice(memberTag.length)
        : ref ? 'other source' : 'no link (typed or bookmarked)';
    channels[label] = (channels[label] || 0) + 1;
  }
  const byLink = Object.entries(channels).sort((a, b) => b[1] - a[1]).map(([label, visits]) => ({ label, visits }));

  // What people came for (partner perk, 2026-11-27): guidance by topic, the
  // tool's first catalog category, so the partner sees themes, not tools.
  const topicsAt = {};
  for (const e of rows) {
    const k = measureOf(e);
    if (k !== 'started' && k !== 'finished') continue;
    const topic = categoryOf(toolOf(e.path)) || 'Other topics';
    topicsAt[topic] = topicsAt[topic] || { label: topic, started: 0, finished: 0 };
    topicsAt[topic][k] += 1;
  }
  const byTopic = Object.values(topicsAt).sort((a, b) => b.started - a.started || a.label.localeCompare(b.label));

  // Rising or falling: the last month of the period against the month before,
  // only where both months reach the small-group floor (else no trend shown).
  // A one-month report compares with the month before it, from the same events.
  const monthList = monthsBetween(start, end);
  const single = monthList.length === 1;
  if (monthList.length >= 1) {
    const lastM = monthList[monthList.length - 1];
    const prevM = single ? lastMonth(new Date(`${lastM}-15T00:00:00Z`)) : monthList[monthList.length - 2];
    const pool = single ? mine : rows;
    const startedIn = (topic, m) => pool.filter(e => measureOf(e) === 'started' && monthOf(e.at) === m && (categoryOf(toolOf(e.path)) || 'Other topics') === topic).length;
    for (const x of byTopic) {
      const a = startedIn(x.label, prevM); const b = startedIn(x.label, lastM);
      x.trend = a >= MIN_GROUP && b >= MIN_GROUP ? (b >= a * 1.2 ? 'rising' : b <= a * 0.8 ? 'falling' : 'steady') : null;
    }
  }

  // When people come: visits by weekday (UTC), Monday first.
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const byWeekday = DAYS.map(label => ({ label, visits: 0 }));
  for (const e of rows) {
    if (measureOf(e) !== 'visits' || typeof e.at !== 'string') continue;
    const d = new Date(e.at).getUTCDay();
    if (!Number.isNaN(d)) byWeekday[(d + 6) % 7].visits += 1;
  }

  // Consortium: one row per member (and one for the consortium's own page).
  let byMember = null;
  if (members) {
    const rowsAt = { '': { label: `${partner.name || partnerId} (main page)`, visits: 0, started: 0, finished: 0 } };
    for (const [mid, m] of Object.entries(members)) rowsAt[mid] = { label: m.name || mid, visits: 0, started: 0, finished: 0 };
    for (const e of rows) {
      const k = measureOf(e);
      if (k === 'active') continue;
      const mid = e.landing === landing ? '' : e.landing.slice(landing.length + 1);
      if (rowsAt[mid]) rowsAt[mid][k] += 1;
    }
    byMember = Object.values(rowsAt).sort((a, b) => b.visits - a.visits || a.label.localeCompare(b.label));
  }

  // Sensitive package: one row for the package, nothing per experience or topic.
  const sensitive = pkg.some(id => SENSITIVE_TOOLS.has(id));
  if (sensitive) {
    const all = { label: 'All experiences in the package', started: 0, finished: 0 };
    for (const id of pkg) { all.started += byTool[id].started; all.finished += byTool[id].finished; }
    for (const id of Object.keys(byTool)) delete byTool[id];
    byTool.all = all;
    byTopic.length = 0;
  }

  const t = suppressTable(byMonth, totals);
  const memberTable = byMember && suppressTable(byMember, { visits: totals.visits, started: totals.started, finished: totals.finished });
  const topics = suppressTable(byTopic, { started: totals.started, finished: totals.finished });
  const days = suppressTable(byWeekday, { visits: totals.visits });
  const tools = suppressTable([...Object.values(byTool), other], { started: totals.started, finished: totals.finished });
  const links = suppressTable(byLink, { visits: totals.visits });
  for (const table of [t.rows, memberTable ? memberTable.rows : [], topics.rows, days.rows, tools.rows, links.rows]) {
    for (const row of table) for (const k of MEASURES) if (k in row) row[k] = roundShown(row[k]);
  }
  for (const k of MEASURES) t.totals[k] = roundShown(t.totals[k]);
  return {
    sensitive,
    fromDay: fromDay || null,
    toDay: toDay || null,
    partner: partnerId,
    name: partner.name || partnerId,
    from: start,
    to: end,
    minGroup: MIN_GROUP,
    totals: t.totals,
    byMonth: t.rows,
    byExperience: tools.rows,
    byLink: links.rows,
    byTopic: topics.rows,
    byWeekday: days.rows,
    byMember: memberTable ? memberTable.rows : null,
    // The partner's own look for the report header and chart (members inherit
    // the consortium's through resolvePartner).
    // The partner's own look and contact lines, for the header and footer of the funders' page.
    brand: { logo: partner.logo || null, initials: partner.initials || null, accent: partner.accent || null, accent2: partner.accent2 || null, tagline: partner.tagline || null, address: Array.isArray(partner.address) ? partner.address : [], serviceLine: partner.serviceLine || null, website: partner.website || null },
    terms: termsOf(partner),
  };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (ym, short) => { const [y, m] = ym.split('-'); const n = MONTHS[Number(m) - 1] || ym; return `${short ? n.slice(0, 3) : n} ${y}`; };
const monthPeriod = (a, b) => (a === b ? monthName(a) : `${monthName(a)} to ${monthName(b)}`);
// A day-exact report (pilot midpoint/final) names its days instead of months.
const periodOf = r => (r.fromDay || r.toDay ? `${r.fromDay || r.from} to ${r.toDay || r.to}` : monthPeriod(r.from, r.to));
const esc = x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cell = v => (v === null ? '<td class="hid">fewer than 20</td>' : `<td>${Number(v).toLocaleString('en-US')}</td>`);

// A partner logo is a file under public/partners; it goes into the page as a
// data URI so the report keeps it when opened as a blob, printed or saved.
const PUBLIC_DIR = path.join(__dirname, '..', '..', 'public');
function logoDataUri(logo) {
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(String(logo || ''))) return logo; // an uploaded logo, checked when saved
  const m = /^\/partners\/[a-z0-9-]+\.(svg|png)$/.exec(String(logo || ''));
  if (!m) return null;
  try {
    const buf = fs.readFileSync(path.join(PUBLIC_DIR, m[0]));
    return `data:${m[1] === 'svg' ? 'image/svg+xml' : 'image/png'};base64,${buf.toString('base64')}`;
  } catch (_) { return null; }
}
const hexOr = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? v : d);
const num = v => (v === null ? 'fewer than 20' : Number(v).toLocaleString('en-US'));

const dayName = d => { const [y, m, dd] = d.split('-').map(Number); return `${MONTHS[m - 1].slice(0, 3)} ${dd}, ${y}`; };
// Pilot / Subscription for a month (by its first day), or '' outside both.
function phaseOf(ym, t) {
  if (!t) return '';
  const first = `${ym}-01`; const last = `${ym}-31`;
  if (t.subscriptionStart && first >= t.subscriptionStart) return 'Subscription';
  if (t.pilotStart && last >= t.pilotStart && (!t.pilotEnd || first <= t.pilotEnd)) return 'Pilot';
  return '';
}
function termsLine(t, asOf) {
  if (!t) return '';
  const parts = [];
  if (t.pilotStart) parts.push(`Pilot ${dayName(t.pilotStart)}${t.pilotEnd ? ` to ${dayName(t.pilotEnd)}` : ''}`);
  if (t.subscriptionStart) parts.push(`Subscription from ${dayName(t.subscriptionStart)}`);
  if (t.renews) {
    const days = Math.round((Date.parse(t.renews) - Date.parse(asOf)) / 86400000);
    parts.push(`Renews ${dayName(t.renews)}${days > 0 ? ` (${days} days after this report)` : ''}`);
  }
  return parts.join(' · ');
}

// Visits and tool uses by month as grouped bars. A hidden count (fewer than
// 20) draws no bar and says so; the table under it carries the same numbers.
function monthChartSVG(rows, accent) {
  const W = 820; const H = 280; const L = 48; const B = 36; const T = 38;
  const max = Math.max(20, ...rows.flatMap(x => [x.visits || 0, x.started || 0]));
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / step) * step;
  const y = v => T + (H - T - B) * (1 - v / top);
  const slot = (W - L) / rows.length; const bw = Math.min(34, slot / 3);
  const grid = [0, 0.5, 1].map(f => { const v = Math.round(top * f); return `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="#e7e1d7"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v.toLocaleString('en-US')}</text>`; }).join('');
  const bar = (v, x, fill) => (v === null
    ? `<text x="${x + bw / 2}" y="${y(0) - 6}" text-anchor="middle" class="small">&lt;20</text>`
    : `<rect x="${x}" y="${y(v)}" width="${bw}" height="${y(0) - y(v)}" rx="3" fill="${fill}"/><text x="${x + bw / 2}" y="${y(v) - 5}" text-anchor="middle" class="small">${v.toLocaleString('en-US')}</text>`);
  const bars = rows.map((x, i) => {
    const cx = L + slot * i + slot / 2;
    return bar(x.visits, cx - bw - 2, accent) + bar(x.started, cx + 2, `${accent}80`)
      + `<text x="${cx}" y="${H - 12}" text-anchor="middle">${esc(x.label)}</text>`;
  }).join('');
  // Pilot months sit on a light band; a dashed line marks where the subscription began.
  let phases = '';
  rows.forEach((x, i) => {
    if (!x.phase || (i > 0 && rows[i - 1].phase === x.phase)) return;
    let j = i; while (j + 1 < rows.length && rows[j + 1].phase === x.phase) j += 1;
    const x0 = L + slot * i; const x1 = L + slot * (j + 1);
    if (x.phase === 'Pilot') phases += `<rect x="${x0}" y="${T - 22}" width="${x1 - x0}" height="${H - B - T + 22}" fill="#f2eee7"/>`;
    else if (i > 0) phases += `<line x1="${x0}" x2="${x0}" y1="${T - 22}" y2="${H - B}" stroke="#5c5650" stroke-dasharray="4 4"/>`;
    phases += `<text x="${x0 + 8}" y="${T - 6}" class="phase">${x.phase}</text>`;
  });
  const label = rows.map(x => `${x.label}${x.phase ? ` (${x.phase.toLowerCase()})` : ''}: ${num(x.visits)} visits, ${num(x.started)} tool uses`).join('; ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Visits and tool uses by month. ${esc(label)}">${phases}${grid}${bars}</svg>
<p class="legend"><span style="background:${accent}"></span>Visits <span style="background:${accent}80"></span>Tool uses</p>`;
}

function renderPartnerReportHTML(r, { toolTitles = {} } = {}) {
  const table = (head, rows, keys, nameOf = x => x.label) => `<div class="scroll"><table><thead><tr><th>${head}</th>${keys.map(k => `<th>${k[1]}</th>`).join('')}</tr></thead><tbody>${
    rows.map(x => `<tr><td class="name">${esc(nameOf(x))}</td>${keys.map(k => cell(x[k[0]])).join('')}</tr>`).join('')}</tbody></table></div>`;
  const T = r.totals;
  const brand = r.brand || {};
  const accent = hexOr(brand.accent, '#18324a');
  const logo = logoDataUri(brand.logo);
  const mark = logo ? `<img class="logo" src="${logo}" alt="">`
    : `<span class="logo badge" style="background:${accent}" aria-hidden="true">${esc(brand.initials || r.name.slice(0, 2).toUpperCase())}</span>`;
  const tile = (label, v) => `<div class="tile"><b>${num(v)}</b><span>${label}</span></div>`;
  const months = r.byMonth.map(m => ({ ...m, label: monthName(m.label, true), phase: phaseOf(m.label, r.terms) }));
  const asOf = r.toDay || `${r.to}-${new Date(Date.UTC(+r.to.slice(0, 4), +r.to.slice(5, 7), 0)).getUTCDate()}`;
  // Most used tool: the package's tools only, never the "other" catch-all.
  const top = r.sensitive ? null : r.byExperience.filter(x => x.label !== 'Other DeftBrain experiences' && x.started).sort((a, b) => b.started - a.started)[0];
  // Most used first; the "other" row stays last.
  const tools = [...r.byExperience].sort((a, b) => (a.label === 'Other DeftBrain experiences') - (b.label === 'Other DeftBrain experiences') || (b.started || 0) - (a.started || 0)).map(x => ({ ...x, label: x.label === 'Other DeftBrain experiences' ? 'Other DeftBrain tools' : x.label === 'All experiences in the package' ? 'All tools in the package' : x.label }));
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>${esc(r.name)} Usage Summary, ${periodOf(r)}</title>
<style>
body{font-family:system-ui,sans-serif;color:#1f2937;max-width:860px;margin:0 auto;padding:28px 20px;background:#fff;line-height:1.5}
header{display:flex;align-items:center;gap:16px;border-bottom:4px solid ${accent};padding-bottom:14px;margin-bottom:18px}
.logo{width:56px;height:56px;border-radius:12px;flex:none}
.badge{display:flex;align-items:center;justify-content:center;color:#fff;font:700 20px system-ui,sans-serif}
h1{font-family:Georgia,serif;color:#18324a;font-size:28px;margin:0;line-height:1.2}
header p{margin:2px 0 0;color:#5c5650;font-size:14px}
h2{font-family:Georgia,serif;color:#18324a;font-size:20px;margin:30px 0 10px}
.sub{color:#5c5650;margin:0 0 20px}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.tile{border:1px solid #ded7cc;border-top:3px solid ${accent};border-radius:10px;padding:12px}
.tile b{display:block;font-size:24px;color:#18324a}.tile span{font-size:13px;color:#5c5650}
.chart{width:100%;height:auto;font:15px system-ui,sans-serif;fill:#5c5650}.chart .small{font-size:14px;fill:#1f2937}.chart .phase{font-size:14px;font-weight:600;fill:#18324a}.terms{font-size:14px;color:#18324a;background:#f7f4ef;border-radius:8px;padding:8px 12px;margin:0 0 16px}
.legend{font-size:13px;color:#5c5650;margin:4px 0 0}.legend span{display:inline-block;width:12px;height:12px;border-radius:3px;margin:0 6px -1px 14px}.legend span:first-child{margin-left:0}
table{width:100%;border-collapse:collapse;font-size:14px}
th,td{padding:8px 10px;border-bottom:1px solid #e7e1d7;text-align:right}
th:first-child,td.name{text-align:left}th{background:#f2eee7;color:#18324a}
td.hid{color:#8a8275;font-style:italic}
td,th{white-space:nowrap}td.name{white-space:normal;min-width:9em}
.scroll{overflow-x:auto}
.note{font-size:13px;color:#5c5650;margin-top:24px;border-top:1px solid #e7e1d7;padding-top:12px}
@media(max-width:640px){.tiles{grid-template-columns:1fr}h1{font-size:22px}th,td{padding:7px 6px}}
@media print{body{padding:0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body>
<header>${mark}<div><h1>${esc(r.name)}</h1><p>DeftBrain Usage Summary · ${periodOf(r)}</p></div></header>
<p class="sub">Visits that started on deftbrain.com/for/${esc(r.partner)}${r.byMember ? ' or a member page under it' : ''}, and the tools those visitors used.</p>
${r.terms ? `<p class="terms">${termsLine(r.terms, asOf)}</p>` : ''}
<div class="tiles">${tile('Visits', T.visits)}${tile('Tool uses', T.started)}${top ? `<div class="tile"><b style="font-size:18px">${esc(toolTitles[top.label] || top.label)}</b><span>Most used tool</span></div>` : ''}</div>
<h2>By month</h2>
${monthChartSVG(months, accent)}
${table('Month', months, [['visits', 'Visits'], ['started', 'Tool uses']], x => x.phase ? `${x.label} (${x.phase.toLowerCase()})` : x.label)}
<h2>Tools used</h2>
${table('Tool', tools, [['started', 'Uses']], x => toolTitles[x.label] || x.label)}${r.sensitive ? '<p class="sub" style="margin-top:6px">This package includes support and wellbeing tools, so it is reported as a whole: no counts per tool and no topics.</p>' : ''}
${r.byMember ? `<h2>By member</h2>
${table('Member', r.byMember, [['visits', 'Visits'], ['started', 'Tool uses']])}` : ''}
<h2>What people came for</h2>
${r.sensitive ? '<p>Not shown for this package (reported as a whole).</p>' : (r.byTopic || []).length ? table('Category', r.byTopic, [['started', 'Tool uses']], x => x.trend ? `${x.label} (${x.trend})` : x.label) : '<p>No tools used in this period.</p>'}
${(r.byTopic || []).some(x => x.trend) ? `<p class="sub" style="margin-top:6px">Rising or falling compares ${monthName(r.to)} with the month before, where both months have at least ${r.minGroup}.</p>` : ''}
<h2>Busiest days</h2>
${table('Day (UTC)', r.byWeekday || [], [['visits', 'Visits']])}
<h2>Where visits came from</h2>
${r.byLink.length ? table('Link', r.byLink, [['visits', 'Visits']]) : '<p>No visits in this period.</p>'}
</body></html>`;
}

// One page for funders and boards (partner perk, owner 2026-11-27): reach,
// completion, what people came for, and how the numbers were counted, in the
// form grant and community-benefit reports ask for. Same suppressed numbers as
// the full report; nothing new is counted.
function renderFunderSummaryHTML(r) {
  const T = r.totals;
  const n = v => (v === null ? 'fewer than 20' : Number(v).toLocaleString('en-US'));
  const rate = T.started && T.finished !== null && T.started !== null ? `${Math.round((T.finished / T.started) * 100)}%` : null;
  const topics = (r.byTopic || []).filter(x => x.started !== null && x.started > 0).slice(0, 5);
  // The organization's own header and footer (owner, 2026-12-03): it is their report to their funders.
  const brand = r.brand || {};
  const accent = hexOr(brand.accent, '#18324a');
  const accent2 = hexOr(brand.accent2, accent);
  const logo = logoDataUri(brand.logo);
  const mark = logo ? `<img src="${logo}" alt="" width="64" height="64">`
    : `<span class="badge" style="background:${accent}" aria-hidden="true">${esc(brand.initials || r.name.slice(0, 2).toUpperCase())}</span>`;
  const contact = [...(brand.address || []), brand.serviceLine && brand.serviceLine.phone ? `${brand.serviceLine.label || 'Phone'}: ${brand.serviceLine.phone}` : null,
    brand.website ? String(brand.website).replace(/^https?:\/\//, '') : null].filter(Boolean);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>${esc(r.name)}: summary for funders, ${periodOf(r)}</title>
<style>
body{font-family:system-ui,sans-serif;color:#1f2937;max-width:760px;margin:0 auto;padding:28px 20px;background:#fff;line-height:1.55}
h1{font-family:Georgia,serif;color:#18324a;font-size:28px;margin:0 0 4px}
h2{font-family:Georgia,serif;color:#18324a;font-size:18px;margin:26px 0 8px}
.sub{color:#5c5650;margin:0 0 18px}
.big{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.big div{border:1px solid #ded7cc;border-radius:10px;padding:12px}
.big b{display:block;font-size:24px;color:#18324a}.big span{font-size:13px;color:#5c5650}
ul{margin:0;padding-left:1.2rem}
.note{font-size:13px;color:#5c5650;margin-top:24px;border-top:1px solid #e7e1d7;padding-top:12px}
.org-head{display:flex;align-items:center;gap:14px;border-top:8px solid ${accent};border-bottom:3px solid ${accent2};padding:14px 0;margin:0 0 22px}
.org-head img{flex:none}.org-head b{display:block;font-size:22px;color:${accent}}.org-head span{font-size:14px;color:#5c5650}
.badge{display:inline-grid;place-items:center;width:56px;height:56px;border-radius:12px;color:#fff;font-weight:800}
.org-foot{margin-top:28px;padding:14px 18px;background:${accent};border-top:4px solid ${accent2};color:#fff;font-size:13px;line-height:1.6;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.org-foot b{font-size:15px}
@media print{body{padding:0}}
</style></head><body>
<header class="org-head">${mark}<div><b>${esc(r.name)}</b>${brand.tagline ? `<span>${esc(brand.tagline)}</span>` : ''}</div></header>
<h1>${esc(r.name)}: what DeftBrain provided</h1>
<p class="sub">${periodOf(r)} · summary for funders, boards and annual reports</p>
<div class="big">
<div><b>${n(T.visits)}</b><span>visits by the people you serve</span></div>
<div><b>${n(T.started)}</b><span>times someone worked through a situation</span></div>
<div><b>${rate || n(T.finished)}</b><span>${rate ? 'of those reached a finished result' : 'finished results'}</span></div>
</div>
<h2>What people came for</h2>
${r.sensitive ? '<p>Reported for the package as a whole, to protect the privacy of the people who used it.</p>' : topics.length ? `<ul>${topics.map(x => `<li>${esc(x.label)}: ${n(x.started)}</li>`).join('')}</ul>` : '<p>Not enough activity in this period to show topics without risking identifying anyone.</p>'}
<h2>What the service is</h2>
<p>DeftBrain is free, private, guided help for everyday situations: bills and paperwork, health visits, work and money decisions, difficult conversations. People answer a few questions and DeftBrain provides guidance for their situation and suggests options to consider, what their options are and what to ask next. No account is needed, and the help is available in 13 languages, at any hour.</p>
<h2>How these numbers were counted</h2>
<p class="note" style="margin-top:0;border:0;padding:0">A visit is a browser session that started on ${esc(r.name)}'s DeftBrain page. Activity is counted for the whole session, including help the visitor opened after leaving that page. Any number from 1 to ${r.minGroup - 1} is shown as "fewer than 20", and where one hidden number could be worked out from a total, a second is hidden too; other numbers are rounded to the nearest 5. DeftBrain never records or reports what anyone typed or was shown, names, email or IP addresses. Months are calendar months in UTC. Prepared by DeftBrain from its own first-party usage counts.</p>
<footer class="org-foot"><div><b>${esc(r.name)}</b>${contact.map(l => `<br>${esc(l)}`).join('')}</div><div style="align-self:flex-end">Powered by DeftBrain</div></footer>
</body></html>`;
}

// Fictional usage for a sample partner (sample: true in partners.json), so
// prospects can see a full report before any real numbers exist (owner,
// 2026-11-27: example consortium). Deterministic: the same partner and months
// always give the same report. Never used for a real partner.
function sampleEvents(partner, { months = 6, now = new Date() } = {}) {
  let seed = [...String(partner.id || partner.name || 'sample')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const pages = [`/for/${partner.id}`, ...Object.keys(partner.members || {}).map(m => `/for/${partner.id}/${m}`)];
  const weight = pages.map((_, i) => (i === 0 ? 1.4 : 1 / (i + 0.6)));
  const tools = Array.isArray(partner.tools) && partner.tools.length ? partner.tools : ['PlainTalk'];
  const extra = ['PlainTalk', 'DocumentDetective', 'ScamRadar', 'DoctorVisitPrep', 'MoneyDiplomat'];
  // Realistic shape (owner, 2026-12-03): a launch-month spike from the member email,
  // a dip, a bump from the week-4 reminder, then a steady tail; email and the website
  // card bring most visits, about one in five arrive with no tracked link, and the
  // package's first tools get most of the use.
  const channels = [['email', 0.30], ['website', 0.22], ['print', 0.12], ['staff', 0.10], ['social', 0.06], [null, 0.20]];
  const pickChannel = () => { let r = rand(); for (const [c, w] of channels) { if ((r -= w) < 0) return c; } return null; };
  const toolWeight = tools.map((_, i) => 1 / (i + 1) ** 0.9);
  const toolTotal = toolWeight.reduce((a, b) => a + b, 0);
  const pickTool = () => { let r = rand() * toolTotal; for (let i = 0; i < tools.length; i++) { if ((r -= toolWeight[i]) < 0) return tools[i]; } return tools[0]; };
  const curve = [1, 0.55, 0.7, 0.5, 0.45, 0.5];
  const base = pages.length > 1 ? 260 : 600;
  const out = [];
  const ym = d => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  for (let k = months; k >= 1; k--) {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1));
    const days = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
    const shape = curve[Math.min(months - k, curve.length - 1)];
    pages.forEach((landing, i) => {
      const visits = Math.round(weight[i] * base * shape * (0.9 + rand() * 0.2));
      for (let v = 0; v < visits; v++) {
        const day = 1 + Math.floor(rand() * days);
        // weekdays busier than weekends
        const at = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), day, 9 + Math.floor(rand() * 10)));
        if ([0, 6].includes(at.getUTCDay()) && rand() < 0.45) continue;
        const iso = at.toISOString();
        const slug = landing.slice(5);
        const channel = pickChannel();
        const ref = channel ? `${slug}-${channel}` : undefined;
        out.push({ kind: 'event', event: 'page_view', at: iso, landing, ref, props: { newSession: true } });
        if (rand() < 0.72) out.push({ kind: 'event', event: 'interact', at: iso, landing });
        if (rand() < 0.55) {
          const id = rand() < 0.9 ? pickTool() : extra[Math.floor(rand() * extra.length)];
          out.push({ kind: 'event', event: 'tool_run', at: iso, landing, path: `/${id}` });
          if (rand() < 0.78) out.push({ kind: 'event', event: 'tool_complete', at: iso, landing, path: `/${id}` });
        }
      }
    });
  }
  return { events: out, from: ym(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1))), to: ym(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))) };
}

// The sample banner goes right after <body> so nobody mistakes it for real usage.
const markSample = html => html.replace('<body>', '<body><p style="background:#fff4d6;border:1px solid #e3c77a;border-radius:8px;padding:8px 12px;font-size:14px;color:#5c4a12;margin:0 0 18px"><b>Sample report.</b> The organization and every number here are fictional, to show what a partner sees.</p>');

module.exports = { monthRange, lastMonth, buildPartnerReport, renderPartnerReportHTML, renderFunderSummaryHTML, sampleEvents, sampleTerms, markSample, suppressColumn, MIN_GROUP };
