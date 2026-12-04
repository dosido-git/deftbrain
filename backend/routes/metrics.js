const express = require('express');
const router = express.Router();
const { rateLimit, summarizeRateLimits } = require('../lib/rateLimiter');
const fs = require('fs');
const nodePath = require('path');
const geoip = require('geoip-lite');
const crypto = require('crypto');
const { isDatacenterIp, rangeCount: DC_RANGE_COUNT } = require('../lib/datacenterIp');
const { reportRenderCrash, reportToolError } = require('../lib/alerts');
const { LOG_FILE, logMetric } = require('../lib/metricsSink');
const { deviceInfo } = require('../lib/deviceInfo');
const { isRealTool, TOOL_CATALOG } = require('../lib/toolCatalog');
const { monthRange, lastMonth, buildPartnerReport, renderPartnerReportHTML, renderFunderSummaryHTML, sampleEvents, sampleTerms, markSample } = require('../lib/partnerReport');
const { REPORT_FILE, findEntry } = require('../lib/pricingCodes');
const { resolvePartner, allPartnerIds } = require('../lib/partners');
const partnerAdmin = require('../lib/partnerAdmin');
const partnerContent = require('../lib/partnerContent');
// A tool's topic for partner reports: its first catalog category.
const TOPIC_OF = Object.fromEntries(TOOL_CATALOG.map(t => [t.id, String(t.category || '').split(', ')[0] || null]));
const topicOf = id => (id && TOPIC_OF[id]) || null;
// Guides are reported under the site's own categories (the ones the guide
// lists and tool pages show), not their URL folders. Totals come from the same
// files the guide build uses, so the heading can't drift from the site.
const GUIDE_CATS = require('../../src/data/guide-categories.json').guides;
const GUIDE_KEEP = (() => {
  const keep = require('../../guides/keep-list.json').keep;
  return new Set(Object.entries(keep).flatMap(([folder, slugs]) => slugs.map(sl => `${folder}/${sl}`)));
})();
const GUIDE_TOTAL = Object.keys(GUIDE_CATS).length;
const GUIDE_INDEXABLE = Object.keys(GUIDE_CATS).filter(g => GUIDE_KEEP.has(g)).length;
const { scrubNumbers } = require('../lib/scrubNumbers');

function metricPath(value) {
  return typeof value === 'string' && /^\/(?!\/)[^?#\s\\]*$/.test(value)
    ? value.slice(0, 240) : undefined;
}

function isGuidePath(value) {
  return typeof value === 'string' && value.length <= 240 && /^\/guides\/[a-z0-9-]+\/[a-z0-9-]+$/.test(value);
}

function metricTool(path) {
  if (typeof path !== 'string' || !/^\/[A-Z][A-Za-z0-9]*$/.test(path)) return null;
  const tool = path.slice(1);
  return tool === 'ToolFinder' || isRealTool(tool) ? tool : null;
}

function keyMatches(provided, expected) {
  if (!expected || typeof provided !== 'string') return false;
  const a = Buffer.from(provided), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// A referrer host as a person would name it, so one source isn't split across
// hosts (Google search arrives as www.google.com and as the Android Google
// app). Unknown hosts pass through unchanged.
const SOURCE_NAMES = [
  [/^com\.google\.android\.gm$/i, 'Gmail'],
  [/(^|\.)google\.[a-z.]+$|^com\.google\.android\.googlequicksearchbox$/i, 'Google'],
  [/(^|\.)bing\.com$/i, 'Bing'],
  [/(^|\.)search\.yahoo\.com$/i, 'Yahoo'],
  [/(^|\.)duckduckgo\.com$/i, 'DuckDuckGo'],
  [/(^|\.)ecosia\.org$/i, 'Ecosia'],
  [/(^|\.)qwant\.com$/i, 'Qwant'],
  [/(^|\.)yandex\.[a-z.]+$/i, 'Yandex'],
  [/(^|\.)facebook\.com$/i, 'Facebook'],
  [/(^|\.)linkedin\.com$/i, 'LinkedIn'],
  [/(^|\.)chatgpt\.com$|^chatgpt$/i, 'ChatGPT'],
  [/(^|\.)perplexity(\.ai)?$/i, 'Perplexity'],
  [/^(?:www\.)?producthunt(?:\.com)?$/i, 'Product Hunt'],
  [/^link\.edgepilot\.com$/i, 'Email (EdgePilot link scanner)'],
];
function sourceName(ref) {
  if (typeof ref !== 'string' || !ref) return 'direct';
  const hit = SOURCE_NAMES.find(([re]) => re.test(ref));
  return hit ? hit[1] : ref;
}

function requestIp(req) {
  // req.ip is derived from the trusted proxy hop (server.js `trust proxy`),
  // not the spoofable leftmost X-Forwarded-For value.
  return req.ip || req.connection?.remoteAddress || null;
}

// Derive a coarse location ("City, Region, Country" — as available) from the
// request IP AT WRITE TIME, then discard the IP. Offline lookup (geoip-lite
// ships its own bundled database) — no third-party network call, consistent
// with this file's "owned, no third party" analytics stance. Never store the
// raw IP itself, only the derived string.
function locationOf(req) {
  try {
    const ip = requestIp(req);
    if (!ip) return undefined;
    const geo = geoip.lookup(ip); // null for private/local/unresolvable IPs
    if (!geo) return undefined;
    const parts = [geo.city, geo.region, geo.country].filter(Boolean);
    return parts.length ? parts.join(', ') : undefined;
  } catch (_) {
    return undefined; // never let a lookup failure break the request
  }
}

// Operator self-exclusion — comma-separated list of IPs (e.g. home/office/VPN)
// whose traffic should never be counted, so dashboard numbers reflect only
// real visitors. Set via Railway env var; unset = nothing excluded. Checked
// before any logMetric call, so excluded traffic leaves no trace at all
// (not just hidden in the report).
const EXCLUDED_IPS = (process.env.METRICS_EXCLUDE_IPS || '')
  .split(',').map(s => s.trim()).filter(Boolean);
// Normalize IPv4-mapped IPv6 (::ffff:1.2.3.4 → 1.2.3.4) so an exact-string match
// doesn't miss just because the proxy hands us the mapped form (or vice versa).
// req.ip is frequently ::ffff-mapped behind a proxy — the #1 reason a correct
// METRICS_EXCLUDE_IPS entry silently fails to match.
function stripMapped(ip) { return ip && ip.startsWith('::ffff:') ? ip.slice(7) : ip; }
const EXCLUDED_IPS_NORM = EXCLUDED_IPS.map(stripMapped);
// All candidate IPs for THIS request: req.ip plus every hop in X-Forwarded-For,
// normalized. Behind a multi-hop proxy the last hop (req.ip) can rotate across a
// pool, but the operator's stable origin IP still appears in the forwarded chain
// — so match the exclude list against the WHOLE chain. Metrics-only: the rate
// limiter still keys on req.ip alone, so this can't be abused to evade limits
// (worst case a client spoofs XFF to exclude ITSELF from analytics — harmless).
function candidateIps(req) {
  const xff = (req.headers['x-forwarded-for'] || '').split(',').map(s => stripMapped(s.trim())).filter(Boolean);
  const ip = stripMapped(requestIp(req));
  return ip ? xff.concat(ip) : xff;
}
function reqExcludedByList(req) {
  if (!EXCLUDED_IPS_NORM.length) return false;
  return candidateIps(req).some(ip => EXCLUDED_IPS_NORM.includes(ip));
}

// Known bots / crawlers / uptime monitors — their hits are noise, not users.
const BOT_UA = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|quora link preview|pinterest|redditbot|whatsapp|telegrambot|discordbot|semrush|ahrefs|mj12|dotbot|petalbot|dataforseo|headlesschrome|python-requests|curl|wget|go-http|axios|node-fetch|uptime|monitor|pingdom|statuscake|gtmetrix|lighthouse|inspectiontool/i;

function isBotRequest(req) {
  // Bot / crawler / monitor traffic by UA — never counts.
  const ua = req.headers['user-agent'] || '';
  if (!ua || BOT_UA.test(ua)) return true;
  const ip = requestIp(req);
  // Cloud/datacenter IPs (AWS/GCP/Oracle/DO) — bots wearing a browser UA that
  // the UA filter can't catch. See lib/datacenterIp + build-datacenter-ranges.
  return !!(ip && isDatacenterIp(ip));
}

function isExcluded(req) {
  if (isBotRequest(req)) return true;
  // Operator self-exclusion (METRICS_EXCLUDE_IPS) — matches any hop in the chain,
  // mapped-form tolerant, so a rotating last hop doesn't defeat it.
  if (reqExcludedByList(req)) return true;
  return false;
}

// ════════════════════════════════════════════════════════════
// METRICS — lightweight, owned, privacy-clean validation signal.
//
// Two endpoints capture the only things we need at validation stage:
//   POST /api/events    — funnel beacons (page_view, tool_view, tool_run,
//                         tool_complete, tool_error, tool_render_error) so we
//                         can see drop-off. tool_complete means the SERVER
//                         answered; subtract tool_render_error for the number
//                         of users who actually saw an answer.
//   POST /api/feedback  — explicit "did this help?" with an optional note,
//                         the highest-signal evidence that a tool addresses a
//                         real concern.
//
// Storage: each record is written two ways — (1) a structured one-line JSON to
// stdout (grep `METRIC`), which on Railway lands in the captured logs (the durable
// prod sink); and (2) appended as JSONL to a local file (default <repo>/metrics.jsonl,
// override with METRICS_LOG_FILE) so you can read it directly — `tail -f metrics.jsonl`.
// The file persists in local dev; on Railway the filesystem is ephemeral (wiped each
// deploy), so stdout remains the prod sink there. Owned, no third party, no cookies,
// no PII. Deliberately right-sized for a validation probe; when traffic earns it, swap
// `logMetric` for a durable store — the rest of the app never changes because every
// metric funnels through that one call.
// ════════════════════════════════════════════════════════════

// Lenient — these are tiny fire-and-forget beacons, NOT token-spending LLM calls.
const METRIC_LIMITS = { perMinute: 60, perDay: 5000 };

// Sink moved to lib/metricsSink so middleware can write to it too (the
// completeness observer has no business importing a route module).

// web-vitals metric → Google's "good" threshold (ms; CLS unitless).
const WEB_VITALS = { FCP: 1800, LCP: 2500, CLS: 0.1, TTFB: 800, FID: 100 };

// From this moment `interact` carries returning/bucket and page_views carry
// props.human; before it, returning came from the session's first page_view.
const HUMAN_SIGNAL_SINCE = '2026-11-18T18:00:00.000Z';

// Funnel events. Body: { event, ...props } (path/ts added client-side).
router.post('/events', rateLimit(METRIC_LIMITS, 'metrics:'), (req, res) => {
  if (isExcluded(req)) return res.status(204).end();
  const { event, path, props, ref, sawGuide, landing, firstInSession } = req.body || {};
  if (!event || typeof event !== 'string') return res.status(204).end();
  if (event === 'guide_tool_click') {
    const tool = props?.tool;
    if (isGuidePath(path)
        && typeof tool === 'string' && /^[A-Z][A-Za-z0-9]{0,79}$/.test(tool)) {
      logMetric('event', { event, path, props: { tool, ...(props.revisited === true ? { revisited: true } : {}) } });
    }
    return res.status(204).end();
  }
  if (event === 'guide_tool_start' || event === 'guide_tool_result') {
    if (metricTool(path) && isGuidePath(props?.guide)) {
      logMetric('event', { event, path, props: { guide: props.guide } });
    }
    return res.status(204).end();
  }
  if (event === 'tool_session_run' || event === 'tool_result_visible') {
    const now = Date.now();
    const value = event === 'tool_session_run' ? props?.viewedAt : props?.ms;
    const valid = Number.isSafeInteger(value) && (event === 'tool_session_run'
      ? value > 0 && value <= now + 60_000
      : value >= 0 && value <= 86_400_000);
    if (metricTool(path) && valid) {
      logMetric('event', { event, path, props: {
        ...(event === 'tool_session_run' ? { viewedAt: value } : { ms: value }),
        ...(props.revisited === true ? { revisited: true } : {}),
      } });
    }
    return res.status(204).end();
  }
  // Real-visitor load times (web-vitals, once per page load). Name and value
  // are whitelisted and bounded: this endpoint is public. Device is derived
  // from the UA like the session labels; the UA itself is not stored.
  if (event === 'web_vital') {
    const name = props?.name, value = props?.value;
    if (WEB_VITALS[name] && typeof value === 'number' && Number.isFinite(value)
        && value >= 0 && value <= (name === 'CLS' ? 100 : 120_000)) {
      logMetric('event', {
        event, path: metricPath(path),
        props: { name, value: name === 'CLS' ? Math.round(value * 1000) / 1000 : Math.round(value) },
        device: deviceInfo(req.headers['user-agent']).device,
      });
    }
    return res.status(204).end();
  }
  if (event === 'missing_page' || event === 'missing_page_interact') {
    const missingPath = metricPath(path);
    if (missingPath) logMetric('event', {
      event, path: missingPath,
      props: { entrance: props?.entrance === true, from: metricPath(props?.from) },
      ...(typeof ref === 'string' && ref ? { ref: ref.slice(0, 120) } : {}),
    });
    return res.status(204).end();
  }
  // One location per session, not per event. Two events qualify, and both are
  // once-per-session by construction: the new-session page_view, and `interact`
  // (analytics.js fires it exactly once, guarded by sessionStorage). Tagging
  // `interact` too is what makes "which countries are actually HUMAN" answerable
  // — without it the location table cannot be crossed against the human signal,
  // and a block of non-interactive sessions from one country is indistinguishable
  // from real readers (asked 2026-08-01: 19 BR sessions, 23/26 reporting en-US).
  // Same privacy posture as before: derived at write time, IP discarded, never stored.
  const isSessionScoped = (event === 'page_view' && props && props.newSession) || event === 'interact';
  const location = isSessionScoped ? locationOf(req) : undefined;
  // Same session-scoped rule as location: one device/os/browser reading per
  // session, not per event, derived from the UA header at write time. The raw
  // UA string itself is never stored on the event — just the three derived
  // labels — matching the "derive then discard" posture locationOf uses for IP.
  const device = isSessionScoped ? deviceInfo(req.headers['user-agent']) : undefined;
  const landingPath = metricPath(landing);
  // `interact` is the likely-person session record, but only the session's
  // first page_view carries props.lang; Accept-Language's first tag is the
  // same value navigator.language reports.
  const acceptLang = String(req.headers['accept-language'] || '').split(',')[0].trim().slice(0, 5);
  logMetric('event', {
    event: event.slice(0, 60),
    path,
    props: event === 'interact' && props && typeof props === 'object' && !props.lang && acceptLang ? { ...props, lang: acceptLang } : props,
    ...(ref ? { ref: String(ref).slice(0, 120) } : {}),
    ...(sawGuide === true ? { sawGuide: true } : {}),
    ...(landingPath ? { landing: landingPath } : {}),
    ...(landingPath && firstInSession === true && ['tool_run', 'tool_complete'].includes(event) ? { firstInSession: true } : {}),
    ...(location ? { location } : {}),
    ...(device ? { device: device.device, os: device.os, browser: device.browser } : {}),
  });
  // A render crash is the one beacon worth waking someone for: the response was
  // a valid 200 and the user still got a white screen, so nothing else in the
  // stack reports it. Deduped, cooled down and hard-capped inside lib/alerts —
  // this endpoint is public, so it must never become an email amplifier. Runs
  // after isExcluded, so bot traffic can't trigger mail. Never blocks the 204.
  if (event === 'tool_render_error' || event === 'tool_error') {
    try {
      const common = {
        tool: props && props.tool,
        message: props && props.message,
        path,
        userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
      };
      if (event === 'tool_render_error') {
        reportRenderCrash({ ...common, where: props && props.where });
      } else {
        // Rate-based, not first-occurrence: one failed request is usually one
        // user's connection. See lib/alerts for why the two differ.
        reportToolError(common);
      }
    } catch (err) {
      console.error('[alerts] reporting failed:', err.message);
    }
  }
  return res.status(204).end();
});

// Explicit feedback. Body: { tool, helpful, comment, path }.
router.post('/feedback', rateLimit(METRIC_LIMITS, 'metrics:'), (req, res) => {
  if (isExcluded(req)) return res.status(204).end();
  const { tool, helpful, comment, path } = req.body || {};
  logMetric('feedback', {
    tool: (tool || 'unknown').toString().slice(0, 60),
    helpful: helpful === true || helpful === 'yes',
    comment: (comment || '').toString().slice(0, 500),
    path,
  });
  return res.status(204).end();
});


// Tool-idea capture ("No tool for your problem? Describe it — we build fast.").
// Always logged to the sink (kind: 'idea', surfaced in the report). Also sent
// as an email to hello@deftbrain.com when RESEND_API_KEY is set — same
// graceful-degradation pattern as the newsletter: the feature works without
// the key, the email just doesn't fire. Tight limits: humans submit once.
const IDEA_LIMITS = { perMinute: 3, perDay: 10 };
router.post('/idea', rateLimit(IDEA_LIMITS, 'idea:'), (req, res) => {
  // Bots only — NOT the operator IP list. An idea is a message, not a metric;
  // the operator's own submissions used to vanish here silently (2026-10-04).
  if (isBotRequest(req)) return res.status(204).end();
  const { problem, source, query, path } = req.body || {};
  const text = scrubNumbers((problem || '').toString().trim().slice(0, 1000));
  if (!text) return res.status(400).json({ error: 'Describe the problem first.' });
  logMetric('idea', {
    problem: text,
    source: (source || 'unknown').toString().slice(0, 60),
    query: scrubNumbers((query || '').toString().slice(0, 200)),
    path: (path || '').toString().slice(0, 200),
  });
  // Best-effort email — never blocks or fails the request.
  const key = process.env.RESEND_API_KEY;
  if (key) {
    // Same capture pipe, but a broken-link report (404 page) reads very
    // differently from a tool-idea submission — label the subject so it's
    // scannable in the inbox instead of looking like an unlabeled idea.
    const isBrokenLink = (source || '').toString().startsWith('404-broken-link');
    fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.IDEA_EMAIL_FROM || 'DeftBrain Ideas <ideas@deftbrain.com>',
        to: ['hello@deftbrain.com'],
        subject: isBrokenLink
          ? `🔗 Broken link reported: ${(path || 'unknown path').toString().slice(0, 60)}`
          : `💡 Tool idea (${(source || 'site').toString().slice(0, 40)})`,
        text: isBrokenLink
          ? `A visitor hit a 404 and reported it as a broken link.\n\nBroken path: ${path || '—'}\nReferrer: ${query || '—'}`
          : `Problem described:\n${text}\n\nSearch query: ${scrubNumbers(query) || '—'}\nSource: ${source || '—'}\nPath: ${path || '—'}`,
      }),
    }).catch(err => console.error('[idea-email] send failed:', err.message));
  }
  return res.status(204).end();
});


// ════════════════════════════════════════════════════════════
// METRICS REPORT — the dashboard, as easy as opening a web page.
//
// GET /api/metrics/report?key=<METRICS_KEY>
// Renders a self-contained HTML page (inline SVG charts, no external assets)
// aggregated from the JSONL sink. Guarded by the METRICS_KEY env var; if the
// var is unset the route 404s — safe by default.
//
// NOTE Railway's filesystem is ephemeral: without a volume mounted at
// METRICS_LOG_FILE's directory, the report covers "since last deploy" (stdout
// METRIC lines remain the backup sink either way).
// ════════════════════════════════════════════════════════════

function readMetrics() {
  try {
    const raw = fs.readFileSync(LOG_FILE, 'utf8');
    return raw.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean);
  } catch (_) { return []; }
}

function escH(x) { return String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function pct(n, d) { return d ? Math.round((n / d) * 100) + '%' : '—'; }

// Tiny inline-SVG dual line chart (views + runs per day).
function lineChart(days) {
  const W = 720, H = 160, P = 28;
  // Vertical scale: round the top up to a tidy step so gridlines land on
  // readable numbers (4 steps of 1, 2, 2.5 or 5 times a power of ten).
  const peak = Math.max(1, ...days.map(d => Math.max(d.views, d.runs)));
  const mag = 10 ** Math.floor(Math.log10(peak / 4 || 1));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(st => st * 4 >= peak && Number.isInteger(st)) || Math.ceil(peak / 4);
  const max = step * 4;
  const x = i => days.length === 1 ? W / 2 : P + (i * (W - 2 * P)) / (days.length - 1);
  const y = v => H - P - (v * (H - 2 * P)) / max;
  const pts = k => days.map((d, i) => `${x(i).toFixed(1)},${y(d[k]).toFixed(1)}`).join(' ');
  // A polyline needs two points. The past-day range often has one bucket, which
  // drew an empty chart under a heading, so a lone day is plotted as dots.
  const dots = days.length === 1
    ? `<circle cx="${x(0)}" cy="${y(days[0].views)}" r="3" fill="#165b9a"/>`
      + `<circle cx="${x(0)}" cy="${y(days[0].runs)}" r="3" fill="#c8872e"/>`
    : '';
  const labels = days.map((d, i) => (i === 0 || i === days.length - 1 || i === Math.floor(days.length / 2))
    ? `<text x="${x(i)}" y="${H - 8}" font-size="10" text-anchor="middle" fill="#888">${d.day.slice(5)}</text>` : '').join('');
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:${W}px">
    ${[0, 1, 2, 3, 4].map(k => `<line x1="${P}" x2="${W - P}" y1="${y(k * step)}" y2="${y(k * step)}" stroke="#e5e5e5"/><text x="${P - 4}" y="${y(k * step) + 3}" font-size="10" text-anchor="end" fill="#888">${k * step}</text>`).join('')}
    <polyline points="${pts('views')}" fill="none" stroke="#165b9a" stroke-width="2"/>
    <polyline points="${pts('runs')}" fill="none" stroke="#c8872e" stroke-width="2"/>
    ${dots}
    ${labels}
    <text x="${W - P}" y="14" font-size="10" text-anchor="end"><tspan fill="#165b9a">— views</tspan>  <tspan fill="#c8872e">— runs</tspan></text>
  </svg>`;
}

function barRow(label, value, max, extra) {
  const w = max ? Math.max(1, Math.round((value / max) * 100)) : 0;
  return `<tr><td>${escH(label)}</td><td style="width:50%"><div style="background:#165b9a;height:12px;width:${w}%;border-radius:2px"></div></td><td>${value}</td><td>${extra || ''}</td></tr>`;
}

// ════════════════════════════════════════════════════════════
// GET /api/metrics — the clickable dashboard shell.
//
// A tiny PUBLIC page (it holds NO data — the report fetch below is still
// key-gated). It has a key field; the key is kept in THIS browser's
// localStorage, never in a URL or referrer. Because the page is same-origin
// with /api/metrics/report, its fetch() can set the x-metrics-key header —
// which a plain browser navigation cannot. The report renders inside an
// iframe (srcdoc) so its styles stay isolated.
//
// Visit: https://deftbrain.com/api/metrics
// ════════════════════════════════════════════════════════════
router.get('/metrics', rateLimit(METRIC_LIMITS, 'metrics-dash:'), (req, res) => {
  res.type('html').send(`<!DOCTYPE html><html><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <title>DeftBrain metrics</title>
  <style>
    *{box-sizing:border-box}
    body{margin:0;font-family:system-ui,sans-serif;background:#f8f7f4;color:#222}
    header{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 16px;background:#1a2e44;color:#fff;position:sticky;top:0;z-index:2}
    header b{font-size:14px;margin-right:6px}
    input[type=password]{padding:6px 10px;border:1px solid #ccc;border-radius:6px;font-size:13px;min-width:220px}
    button{padding:6px 12px;border:0;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer;background:#c8872e;color:#fff}
    button.ghost{background:transparent;color:#cbd5e1;font-weight:400}
    select{padding:6px 10px;border:1px solid #ccc;border-radius:6px;font-size:13px;background:#fff;color:#222;cursor:pointer}
    label{font-size:12px;color:#cbd5e1;display:flex;gap:4px;align-items:center;cursor:pointer}
    #msg{font-size:12px;margin-left:auto;color:#cbd5e1}
    iframe{width:100%;border:0;display:block;height:calc(100vh - 52px)}
    #login{padding:48px 16px;text-align:center;color:#666;font-size:14px}
    /* Printing. The report lives in an iframe (srcdoc) so its styles stay
       isolated from this shell. An iframe's content is painted as a SINGLE
       unit and clipped at the first page break — it never paginates, however
       tall the box is. Making the iframe taller (tried first) does nothing.
       So for printing, beforeprint() copies the report's styles and body OUT
       of the frame and into #printhost in this document, where the printer
       can break it across pages normally. */
    #printhost { display: none; }
    @media print {
      header, #login, iframe { display: none !important; }
      body { background: #fff; }
      #printhost { display: block !important; }
    }
  </style></head><body>
  <header>
    <b>📊 DeftBrain metrics</b>
    <input id="key" type="password" placeholder="metrics key" autocomplete="off" spellcheck="false">
    <label><input id="remember" type="checkbox" checked> remember</label>
    <select id="range" onchange="onRange()">
      <option value="today">Today so far</option>
      <option value="1d">Yesterday</option>
      <option value="7d">Last 7 full days</option>
      <option value="14d">Last 14 full days</option>
      <option value="30d" selected>Last 30 full days</option>
      <option value="90d">Last 90 full days</option>
      <option value="all">All time (incl. today)</option>
    </select>
    <button onclick="load()">Load</button>
    <button class="ghost" onclick="openReport()">open report ↗</button>
    <select id="partner" title="partner">${allPartnerIds().map(id => `<option value="${escH(id)}">${escH(resolvePartner(id).name)}${id.includes('/') ? ` (${escH(resolvePartner(id).edition)})` : ''}</option>`).join('')}</select>
    <input id="pfrom" type="date" title="from day (a pilot's start, say)">
    <input id="pto" type="date" title="to day">
    <button class="ghost" onclick="partnerReport()">partner report</button>
    <button class="ghost" onclick="reset()">reset baseline</button>
    <button class="ghost" onclick="forget()">forget key</button>
    <span id="msg"></span>
  </header>
  <div id="login">Enter your metrics key above and click <b>Load</b>.</div>
  <iframe id="report" title="metrics report" style="display:none"></iframe>
  <script>
    var K='dbMetricsKey', RK='dbMetricsRange';
    var keyEl=document.getElementById('key');
    var rem=document.getElementById('remember');
    var rangeEl=document.getElementById('range');
    var msg=document.getElementById('msg');
    var frame=document.getElementById('report');
    var login=document.getElementById('login');
    function say(t,ok){msg.style.color=ok?'#86efac':'#fca5a5';msg.textContent=t;}
    function onRange(){localStorage.setItem(RK,rangeEl.value);if(keyEl.value.trim())load();}
    function forget(){localStorage.removeItem(K);keyEl.value='';frame.style.display='none';login.style.display='block';login.textContent='Key forgotten. Enter it again to view.';msg.textContent='';}
    function load(){
      var k=keyEl.value.trim();
      if(!k){say('enter a key');return;}
      msg.style.color='#cbd5e1';msg.textContent='loading\\u2026';
      localStorage.setItem(RK,rangeEl.value);
      fetch('/api/metrics/report?range='+encodeURIComponent(rangeEl.value),{headers:{'x-metrics-key':k}}).then(function(r){
        if(r.status===200)return r.text();
        if(r.status===404)throw new Error('key rejected');
        throw new Error('error '+r.status);
      }).then(function(html){
        if(rem.checked)localStorage.setItem(K,k);else localStorage.removeItem(K);
        frame.srcdoc=html;frame.style.display='block';login.style.display='none';say('loaded',true);
      }).catch(function(e){
        frame.style.display='none';login.style.display='block';login.textContent='Could not load: '+e.message;say(e.message);
      });
    }
    // Lift the report out of the iframe for printing. Sizing the frame was
    // tried and does not work: an iframe is painted as one unit and clipped
    // at the page boundary regardless of height. Only content in THIS
    // document gets paginated, so copy the report's <style> blocks and body
    // into #printhost, print, then throw the copy away.
    window.addEventListener('beforeprint', function(){
      var f = document.getElementById('report');
      if (!f || f.style.display === 'none') return;
      try {
        var d = f.contentDocument;
        if (!d || !d.body) return;
        var host = document.getElementById('printhost');
        if (!host) {
          host = document.createElement('div');
          host.id = 'printhost';
          document.body.appendChild(host);
        }
        // Scope the report's rules to #printhost. Copied verbatim, its own
        // body rule (padding 24px, max-width 960px, margin auto) would apply
        // to the SHELL's body and add a trailing blank page.
        // NO BACKTICKS anywhere in here: this whole block is inside a
        // template literal, and a backtick ends it. Cost three debug rounds.
        var css = '';
        Array.prototype.forEach.call(d.querySelectorAll('style'), function(n){
          css += n.textContent.split('body{').join('#printhost{')
                                .split('body {').join('#printhost {');
        });
        host.innerHTML = '<style>' + css + '</style>' + d.body.innerHTML;
      } catch (e) { /* srcdoc is same-origin, but fail soft rather than block print */ }
    });
    window.addEventListener('afterprint', function(){
      var host = document.getElementById('printhost');
      if (host) host.innerHTML = '';
    });

    function openReport(){
      var k=keyEl.value.trim();
      if(!k){say('enter a key');return;}
      say('opening\\u2026');
      fetch('/api/metrics/report?range='+encodeURIComponent(rangeEl.value),{headers:{'x-metrics-key':k}}).then(function(r){
        if(r.status===404)throw new Error('key rejected');
        if(r.status!==200)throw new Error('error '+r.status);
        return r.text();
      }).then(function(html){
        var w=window.open('','_blank');
        if(w){ w.document.open();w.document.write(html);w.document.close();say('opened — use ⌘P to print',true); }
        else { document.open();document.write(html);document.close(); } // popup blocked → replace this tab (reload to return)
      }).catch(function(e){say(e.message);});
    }
    // Per-partner report: same key, same iframe. Days are optional (a pilot's
    // midpoint or final dates); blank means the first to the last month with data.
    function partnerReport(){
      var k=keyEl.value.trim();
      if(!k){say('enter a key');return;}
      var q='partner='+encodeURIComponent(document.getElementById('partner').value);
      var f=document.getElementById('pfrom').value, t=document.getElementById('pto').value;
      if(f)q+='&fromDay='+f; if(t)q+='&toDay='+t;
      say('loading\u2026');
      fetch('/api/metrics/partner-report?'+q,{headers:{'x-metrics-key':k}}).then(function(r){
        if(r.status===404)throw new Error('key rejected or unknown partner');
        if(r.status!==200)throw new Error('error '+r.status);
        return r.text();
      }).then(function(html){frame.srcdoc=html;frame.style.display='block';login.style.display='none';say('partner report loaded',true);})
        .catch(function(e){say(e.message);});
    }
    function reset(){
      var k=keyEl.value.trim();
      if(!k){say('enter a key');return;}
      if(!confirm('Archive current data and start a fresh baseline? Nothing is deleted \\u2014 the old data is kept as an archive file.'))return;
      fetch('/api/metrics/reset',{method:'POST',headers:{'x-metrics-key':k}}).then(function(r){
        if(r.status===404)throw new Error('key rejected');
        return r.json();
      }).then(function(j){say(j.ok?'baseline reset':'reset failed',!!j.ok);if(j.ok)load();}).catch(function(e){say(e.message);});
    }
    keyEl.addEventListener('keydown',function(e){if(e.key==='Enter')load();});
    var savedR=localStorage.getItem(RK);
    if(savedR)rangeEl.value=savedR;
    var saved=localStorage.getItem(K);
    if(saved){keyEl.value=saved;load();}
  </script>
  </body></html>`);
});

router.get('/metrics/report', rateLimit(METRIC_LIMITS, 'metrics-report:'), (req, res) => {
  const KEY = process.env.METRICS_KEY;
  if (!keyMatches(req.get('x-metrics-key'), KEY)) return res.status(404).end();
  try {
    // ── time-range filter (query param; key stays in the header) ──
    //
    // CALENDAR days in METRICS_TZ, not a rolling 24h window. Rolling meant two
    // people loading the report an hour apart saw different numbers for the
    // same label and neither was wrong, and it compared a window straddling
    // one weekend against a window straddling another. Whole local days are
    // reproducible and quotable, and they match the daily chart below, which
    // has always bucketed by calendar date.
    //
    // TODAY IS EXCLUDED from every range: a partial day next to complete ones
    // always reads as a crash. "So far today" is its own tile, compared with
    // the same elapsed slice of yesterday so it is like-for-like.
    //
    // The zone is a real IANA zone, so spring-forward days are 23 hours and
    // fall-back days 25. That is the cost of judging in local time and it is
    // deliberate — set METRICS_TZ=UTC for ragged-free buckets instead.
    const TZ = process.env.METRICS_TZ || 'America/New_York';
    // Offset between wall clock in TZ and UTC at a given instant.
    const tzOffset = (d) => {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
        timeZone: TZ, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
      }).formatToParts(d).filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
      // Compare against whole seconds: the formatter has no ms field, so keeping
      // d's milliseconds here smears every day boundary by up to 999ms.
      return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - (d.getTime() - d.getMilliseconds());
    };
    // Midnight (local) of the day containing `d`. Two passes: the first uses the
    // offset at `d`, the second corrects it if the boundary sits the other side
    // of a DST change.
    const dayStart = (d) => {
      const off = tzOffset(d);
      const local = new Date(d.getTime() + off);
      const mid = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
      return new Date(mid - tzOffset(new Date(mid - off)));
    };
    // n whole local days before `start`. Stepping 12h at a time from a midnight
    // always lands inside the previous local day, whatever DST is doing.
    const fmtDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    const backDays = (start, n) => { let t = start; for (let i = 0; i < n; i++) t = dayStart(new Date(t.getTime() - 12 * 3600 * 1000)); return t; };
    // The calendar day a stored event (`at`, UTC ISO) falls on IN METRICS_TZ —
    // not the UTC date slice of its timestamp. UTC's midnight lands hours
    // before local midnight (e.g. 8pm the previous day in America/New_York
    // during EDT), so a raw `.slice(0,10)` on `at` puts a whole evening's
    // worth of events one calendar day ahead of where every day-bucketed view
    // in this report (daily series, Ledger) should place them relative to
    // "So far today" and dayStart(), which are already TZ-aware.
    const dayOf = (r) => {
      const t = r && r.at;
      if (!t) return '';
      const d = new Date(t);
      return isNaN(d.getTime()) ? '' : fmtDay(d);
    };

    const RANGE_DAYS = { '1d': 1, '7d': 7, '14d': 14, '30d': 30, '90d': 90 };
    // Ranges are whole days ending yesterday (so a part-day never sits beside
    // full ones), except 'today' — local midnight to now — and 'all', which
    // includes today. The labels say so (2026-10-04: "Past day" read as the
    // last 24 hours and hid today's runs and errors).
    const rangeParam = RANGE_DAYS[req.query.range] ? String(req.query.range)
      : (req.query.range === 'all' || req.query.range === 'today' ? req.query.range : '30d'); // default: last 30 full days
    const rangeDays = RANGE_DAYS[rangeParam] || null;
    const rangeText = { today: 'today so far', '1d': 'yesterday', '7d': 'last 7 full days', '14d': 'last 14 full days', '30d': 'last 30 full days', '90d': 'last 90 full days', all: 'all time, including today' }[rangeParam];

    const allRows = readMetrics();
    const now = new Date();
    const todayStart = dayStart(now);
    const isToday = rangeParam === 'today';
    const windowEnd = rangeDays ? todayStart : (isToday ? now : null);  // exclusive
    const windowStart = rangeDays ? backDays(todayStart, rangeDays) : (isToday ? todayStart : null);
    const cutoffISO = windowStart ? windowStart.toISOString() : null;
    const endISO = windowEnd ? new Date(windowEnd.getTime() + (isToday ? 1 : 0)).toISOString() : null;
    const rows = cutoffISO
      ? allRows.filter(r => { const t = r.at || ''; return t >= cutoffISO && t < endISO; })
      : allRows;
    const events = rows.filter(r => r.kind === 'event');

    // ── so far today: local midnight → now, against the same elapsed slice of
    // yesterday. Comparing a part-day to a whole day is the mistake this avoids.
    const elapsedMs = now.getTime() - todayStart.getTime();
    const ystStart = backDays(todayStart, 1);
    const todayISO = todayStart.toISOString();
    const ystSliceEndISO = new Date(ystStart.getTime() + elapsedMs).toISOString();
    // A view by a likely person: one per interact (the page it fired on) plus
    // every view flagged human after it. Same rule as the day-by-day ledger.
    const isPersonView = e => e.event === 'interact' || (e.event === 'page_view' && !!(e.props && e.props.human));
    const countIn = (from, to, pred) => allRows.filter(r => r.kind === 'event' && (r.at || '') >= from && (r.at || '') < to && pred(r)).length;
    const todaySoFar = {
      views: countIn(todayISO, now.toISOString(), isPersonView),
      sessions: countIn(todayISO, now.toISOString(), e => e.event === 'interact'),
      runs: countIn(todayISO, now.toISOString(), e => e.event === 'tool_run'),
      prevViews: countIn(ystStart.toISOString(), ystSliceEndISO, isPersonView),
      prevSessions: countIn(ystStart.toISOString(), ystSliceEndISO, e => e.event === 'interact'),
      prevRuns: countIn(ystStart.toISOString(), ystSliceEndISO, e => e.event === 'tool_run'),
      hours: Math.max(1, Math.round(elapsedMs / 3600000)),
    };
    // The Daily ledger's own "so far" row (today, in the table below) hit the
    // exact mistake the comment above says todaySoFar avoids: its delta used
    // to compare today's partial hours against ALL of yesterday, so it read
    // as a ~100% crash every single morning regardless of actual traffic.
    // Reuses todaySoFar's already-computed same-elapsed-hours counts.
    const todaySoFarPrevBucket = {
      views: todaySoFar.prevViews,
      sessions: todaySoFar.prevSessions,
      runs: todaySoFar.prevRuns,
    };

    const feedback = rows.filter(r => r.kind === 'feedback');
    // Dismissed ideas (2026-10-04): the sink is append-only, so dismissing
    // writes an 'idea_dismiss' record naming the idea's timestamp and the
    // report hides it from then on. Read from every record, not the range.
    const dismissedIdeas = new Set(allRows.filter(r => r.kind === 'idea_dismiss' && r.ref).map(r => r.ref));
    const ideas = rows.filter(r => r.kind === 'idea' && !dismissedIdeas.has(r.at));
    // Canonical per-tool key = the frontend tool id from the page path
    // (PascalCase, e.g. /TheCrux → "TheCrux"), so runs/completes/errors line up
    // with views on ONE row — and multi-endpoint calls (the-crux/study-guide…)
    // fold into their parent tool. Fall back to the backend endpoint string
    // (props.tool) only when the path isn't a tool page.
    // A browser that reports "Failed to fetch" / "Load failed" / NetworkError
    // never got a reply: the visitor closed or left the page mid-request, or
    // lost their connection. Not a server fault, so counted as "left early"
    // rather than an error (2026-10-04: a History Today visitor who left
    // during a 55-second wait read as a server error).
    const LEFT_EARLY_RE = /failed to fetch|load failed|networkerror|network connection was lost|aborted|the operation was aborted/i;
    const isLeftEarly = r => r.event === 'tool_error' && LEFT_EARLY_RE.test(String((r.props && r.props.message) || ''));
    const toolOf = r => {
      const seg = (r.path || '').split('/')[1];
      if (seg && /^[A-Z]/.test(seg)) return seg;
      return (r.props && r.props.tool) || seg || '?';
    };

    // Sink health — logMetric's file writes are deliberately silent-on-error
    // (logging must never break a request), so surface here whether the sink
    // is writable. Catches a Railway volume mounted with wrong permissions,
    // which would otherwise lose the file sink silently.
    let sinkStatus;
    try {
      fs.accessSync(nodePath.dirname(LOG_FILE), fs.constants.W_OK);
      const st = fs.existsSync(LOG_FILE) ? fs.statSync(LOG_FILE) : null;
      sinkStatus = {
        ok: true,
        detail: st
          ? `writable · ${Math.max(1, Math.round(st.size / 1024))} KB · oldest record ${((allRows[0] && allRows[0].at) || '').slice(0, 10) || '—'}`
          : 'writable · file not created yet (no events since this deploy)',
      };
    } catch (_) {
      sinkStatus = { ok: false, detail: 'NOT WRITABLE — file sink is losing events (stdout METRIC lines still captured in Railway logs)' };
    }

    // ── headline ──
    // Likely people only (owner, 2026-11-21): every count in this report
    // leaves out visits that never clicked, typed, scrolled or stayed 15s.
    // A session is one `interact`; a view is isPersonView. Events carry no
    // session id, so this is the only join available.
    const pv = events.filter(isPersonView);
    const sessions = events.filter(e => e.event === 'interact');
    const allVisits = events.filter(e => e.event === 'page_view' && e.props && e.props.newSession).length;
    // `interact` carries returning only since HUMAN_SIGNAL_SINCE.
    const returningSessions = sessions.filter(e => e.props && e.props.returning);
    const returnLandings = new Map();
    for (const e of returningSessions) {
      const path = metricPath(e.landing || e.path);
      if (path) returnLandings.set(path, (returnLandings.get(path) || 0) + 1);
    }
    const returnLandingRows = [...returnLandings.entries()].sort((a, b) => b[1] - a[1])
      .map(([path, count]) => `<tr><td>${escH(path)}</td><td>${count}</td></tr>`).join('');
    const revisits = new Map();
    const revisitStages = new Map([
      ['page_view', 'views'], ['tool_session_run', 'runs'],
      ['tool_result_visible', 'results'], ['guide_tool_click', 'clicks'],
    ]);
    for (const e of events) {
      const stage = revisitStages.get(e.event);
      if (!stage || e.props?.revisited !== true) continue;
      const guide = isGuidePath(e.path);
      if (!guide && !metricTool(e.path)) continue;
      const row = revisits.get(e.path) || { guide, views: 0, runs: 0, results: 0, clicks: 0 };
      row[stage]++;
      revisits.set(e.path, row);
    }
    const revisitRows = [...revisits.entries()].sort((a, b) => b[1].views - a[1].views)
      .map(([path, row]) => `<tr><td>${escH(path)}</td><td>${row.views}</td>
        <td>${row.guide ? '—' : row.runs}</td><td>${row.guide ? '—' : row.results}</td>
        <td>${row.guide ? row.clicks : '—'}</td></tr>`).join('');
    const runs = events.filter(e => e.event === 'tool_run');
    const completes = events.filter(e => e.event === 'tool_complete');
    const errors = events.filter(e => e.event === 'tool_error');
    // A run replaced by a newer one, or stopped by a reset (since 2026-11-27).
    const cancelled = events.filter(e => e.event === 'tool_cancelled');
    // A 200 the user never actually saw: the response parsed, then React threw
    // while rendering it. `tool_complete` fires before render, so without this
    // a white-screen crash counted as a success. See ToolErrorBoundary.
    const renderErrors = events.filter(e => e.event === 'tool_render_error');
    // A 200 that rendered as empty cards. Not a crash and not an error — the
    // third way a user gets nothing useful. See lib/completeness.
    const thinResults = events.filter(e => e.event === 'tool_thin_result');
    const taken = events.filter(e => ['print', 'copy', 'share'].includes(e.event));

    // ── Section funnel: how far down a page people actually get. ──
    // Answers the question the copy review could not: does a first-time
    // visitor ever reach the closing call-to-action, or decide long before
    // it? Percentage-of-document depth would have been useless here — the
    // home page carries the whole catalog below the intro, so the closer
    // sits about a sixth of the way down.
    //
    // The denominator is home page views, because the home page is the only
    // one carrying markers today. Give another page markers and this needs
    // splitting by path, or the percentages quietly become nonsense.
    // The denominator MUST be home views since the markers went live, not all
    // home views in the range. Dividing by the whole range makes every section
    // look unreached for as long as the window still contains pre-marker
    // traffic — the first report read "hero: 7% of home views", which is not a
    // finding about the hero, it is 28 of 30 views having happened before the
    // instrumentation existed. Same failure mode as the per-country interaction
    // column, which shipped wrong once for exactly this reason.
    //
    // Self-calibrating: the earliest section_view IS the deploy, so no date to
    // hardcode and nothing to update the next time markers move.
    //
    // One layout at a time (2026-09-27). Markers carry props.layout (the
    // page's data-db-layout), and only the NEWEST layout's markers count —
    // otherwise a redesign reusing "hero"/"closing" blends two different
    // pages into one funnel, and its denominator reaches back to the old
    // page's first marker across a stretch with no markers at all (the 09-16
    // redesign dropped them until 09-27). Markers from before layouts were
    // tagged count only when no tagged layout exists yet.
    // Markers carry props.human since 2026-11-21 (analytics.js holds them
    // until `interact`); untagged ones may be bots and are left out.
    const markerEvents = events.filter(e => e.event === 'section_view' && e.at && e.props && e.props.human);
    const newestTagged = markerEvents.reduce((best, e) =>
      e.props && e.props.layout && (!best || e.at > best.at) ? e : best, null);
    const currentLayout = newestTagged ? newestTagged.props.layout : null;
    const layoutMarkers = currentLayout
      ? markerEvents.filter(e => e.props && e.props.layout === currentLayout)
      : markerEvents;
    const firstMarkerAt = layoutMarkers.reduce((min, e) => (!min || e.at < min) ? e.at : min, null);
    const homeViewsAll = pv.filter(e => e.path === '/').length;
    const homeViews = firstMarkerAt
      ? pv.filter(e => e.path === '/' && (e.at || '') >= firstMarkerAt).length
      : 0;
    const homeViewsBefore = homeViewsAll - homeViews;
    const secSeen = {};
    for (const e of layoutMarkers) {
      const name = e.props && e.props.section;
      if (!name) continue;
      const rec = secSeen[name] || (secSeen[name] = { n: 0, idx: 999 });
      rec.n++;
      // idx is the marker's position on the page, sent by the client so the
      // funnel can be ordered without this file knowing the page's layout.
      const i = e.props.idx;
      if (typeof i === 'number' && i < rec.idx) rec.idx = i;
    }
    const secOrdered = Object.entries(secSeen).sort((a, b) => a[1].idx - b[1].idx);
    const secMax = Math.max(1, ...secOrdered.map(([, r]) => r.n), 1);
    const secRows = secOrdered.map(([name, r], i) => {
      const prev = i > 0 ? secOrdered[i - 1][1].n : null;
      // A "-50% drop" between 2 and 1 is arithmetic, not attention. Below a
      // handful of views the percentage says more than the data supports, so
      // it is withheld rather than dressed up.
      const drop = prev && prev > r.n && prev >= 8
        ? ` <span style="color:#b45309">\u2212${Math.round((1 - r.n / prev) * 100)}%</span>`
        : '';
      return barRow(name, r.n, secMax, `${pct(r.n, homeViews)} of home views${drop}`);
    }).join('');

    // ── per tool ──
    const tools = {};
    const bump = (t, k, n) => { tools[t] = tools[t] || { views: 0, runs: 0, completes: 0, errors: 0, left: 0, cancelled: 0, renderErrors: 0, thin: 0, taken: 0, yes: 0, no: 0, viewedSessions: 0, ranSessions: 0, firstVisible: [], ms: [] }; tools[t][k] += (n == null ? 1 : n); };
    for (const e of pv) { const seg = (e.path || '').split('/')[1]; if (seg && /^[A-Z]/.test(seg)) bump(seg, 'views'); }
    // Match each first run to the date of its first view, even if the
    // visitor leaves a tab open past midnight. No session ID is collected.
    const viewInRange = value => {
      if (!Number.isSafeInteger(value) || value <= 0 || value > now.getTime()) return false;
      const viewedAt = new Date(value).toISOString();
      return !cutoffISO || (viewedAt >= cutoffISO && viewedAt < endISO);
    };
    for (const e of allRows) {
      if (e.kind !== 'event' || !['page_view', 'tool_session_run'].includes(e.event)) continue;
      const tool = metricTool(e.path);
      const isView = e.event === 'page_view';
      if (tool && viewInRange(isView ? e.props?.toolViewedAt : e.props?.viewedAt)) {
        bump(tool, isView ? 'viewedSessions' : 'ranSessions');
      }
    }
    for (const e of events) {
      if (e.event !== 'tool_result_visible') continue;
      const tool = metricTool(e.path);
      if (tool && Number.isFinite(e.props?.ms)) {
        bump(tool, 'views', 0);
        tools[tool].firstVisible.push(e.props.ms);
      }
    }
    for (const e of runs) bump(toolOf(e), 'runs');
    for (const e of completes) { const t = toolOf(e); bump(t, 'completes'); if (e.props && e.props.ms) tools[t].ms.push(e.props.ms); }
    for (const e of errors) bump(toolOf(e), isLeftEarly(e) ? 'left' : 'errors');
    for (const e of cancelled) bump(toolOf(e), 'cancelled');
    for (const e of renderErrors) bump(toolOf(e), 'renderErrors');
    for (const e of thinResults) bump(toolOf(e), 'thin');
    for (const e of taken) { const seg = (e.path || '').split('/')[1]; if (seg && /^[A-Z]/.test(seg)) bump(seg, 'taken'); }
    for (const f of feedback) bump(f.tool || '?', f.helpful ? 'yes' : 'no');
    // Recent errors (2026-10-04): the last 10 failures with their message —
    // the Tools table only counts them, so a one-off had to be guessed at.
    // Drawn from every record, not the range: an error is worth seeing
    // whichever range is picked.
    const recentErrors = allRows
      .filter(r => r.kind === 'event' && (r.event === 'tool_error' || r.event === 'tool_render_error'))
      .slice(-10).reverse();
    const failureKind = e => e.event === 'tool_render_error' ? 'render' : isLeftEarly(e) ? 'left early' : 'server';
    const failureGroups = new Map();
    for (const e of [...errors, ...renderErrors]) {
      const tool = toolOf(e);
      const kind = failureKind(e);
      const message = String(e.props?.message || e.props?.where || '—');
      const key = JSON.stringify([tool, kind, message]);
      const group = failureGroups.get(key) || { tool, kind, message, count: 0 };
      group.count++;
      failureGroups.set(key, group);
    }
    const recurringErrorRows = [...failureGroups.values()].filter(group => group.count > 1)
      .sort((a, b) => a.tool.localeCompare(b.tool) || b.count - a.count)
      .map(({ tool, kind, message, count }) => `<tr><td>${escH(tool)}</td><td>${kind}</td><td>${count}</td><td>${escH(message)}</td></tr>`).join('');
    // ── Rate limits: who the limiter turned away, and whether they came back. ──
    const rl = summarizeRateLimits(rows);
    const rlRows = rl.table.map(x => `<tr><td>${escH(x.path)}</td><td>${escH(x.tier)}</td><td>${x.minute}</td><td>${x.daily}</td><td>${x.visitors}</td><td>${x.partner}</td><td>${x.near}</td></tr>`).join('');
    const rlHours = rl.firstDailyHours.map(at => new Date(at).toLocaleString('en-US', { timeZone: TZ, hour: 'numeric' }));
    const rlSummary = `Browser saw ${rl.limited} refusal${rl.limited === 1 ? '' : 's'}; ${rl.recovered} later got an answer in the same visit.`
      + (rlHours.length ? ` First daily-limit hits at: ${escH(rlHours.join(', '))}.` : '');
    const errorRows = recentErrors.map(e => {
      const when = e.at ? new Date(e.at).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
      const kind = failureKind(e);
      const msg = (e.props && (e.props.message || e.props.where)) || '—';
      return `<tr><td>${escH(when)}</td><td>${escH(toolOf(e))}</td><td>${kind}</td><td>${escH(String(msg))}</td></tr>`;
    }).join('');
    // Slow runs (2026-10-14). The average hid the problem: Safari gives up at
    // about 60s, so what matters is how slow the slow runs are. "Slowest 10%"
    // is the 90th percentile of visitor-measured times (with under 10 runs,
    // the slowest one). Red above SLOW_WARN_S; the tools over it are also
    // listed above the table, whatever caused it — a code change, longer real
    // inputs or a slower model.
    const SLOW_WARN_S = 45;
    const slowOf = (ms) => {
      if (!ms.length) return null;
      const sorted = [...ms].sort((a, b) => a - b);
      return Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.9) - 1)] / 1000);
    };
    const averageSeconds = samples => samples.length
      ? (samples.reduce((sum, ms) => sum + ms, 0) / samples.length / 1000).toFixed(1) + 's'
      : '—';
    const toolRow = ([t, v]) => {
        const runsPerView = v.views ? (v.runs / v.views).toFixed(2) : '—';
        const sessionRate = v.viewedSessions && v.ranSessions <= v.viewedSessions
          ? pct(v.ranSessions, v.viewedSessions) + ' (' + v.ranSessions + '/' + v.viewedSessions + ')' : '—';
        const firstVisible = v.firstVisible.length ? averageSeconds(v.firstVisible) + ' (n=' + v.firstVisible.length + ')' : '—';
        const slowS = slowOf(v.ms);
        const slowTd = slowS == null ? '<td>—</td>' : slowS > SLOW_WARN_S ? `<td style="color:#b91c1c;font-weight:700">${slowS}s</td>` : `<td>${slowS}s</td>`;
        // A render error is louder than a server error: the request looked
        // fine and the user still got nothing, so it stays red at any count.
        const rx = v.renderErrors
          ? `<td style="color:#b91c1c;font-weight:700">${v.renderErrors}</td>`
          : '<td>0</td>';
        const tx = v.thin ? `<td style="color:#b45309;font-weight:700">${v.thin}</td>` : '<td>0</td>';
        return `<tr><td>${escH(t)}</td><td>${v.views}</td><td>${v.runs}</td><td>${runsPerView}</td><td>${sessionRate}</td><td>${Math.max(0, v.completes - v.renderErrors)}</td><td>${v.errors}</td><td>${v.left}</td><td>${v.cancelled}</td>${rx}${tx}<td>${escH(firstVisible)}</td><td>${averageSeconds(v.ms)}</td>${slowTd}<td>${v.taken}</td><td>${v.yes + v.no ? pct(v.yes, v.yes + v.no) : '—'}</td></tr>`;
      };
    // Tools somebody ran first; tools only viewed fold below (2026-10-04).
    const sortedTools = Object.entries(tools).sort((a, b) => b[1].runs - a[1].runs || b[1].views - a[1].views);
    const toolRows = sortedTools.filter(([, v]) => v.runs > 0).map(toolRow).join('');
    const slowTools = sortedTools.map(([t, v]) => [t, slowOf(v.ms), v.ms.length]).filter(([, sec]) => sec != null && sec > SLOW_WARN_S).sort((a, b) => b[1] - a[1]);
    const viewedOnly = sortedTools.filter(([, v]) => v.runs === 0);
    const viewedOnlyRows = viewedOnly.map(toolRow).join('');

    // ── LLM usage by route ──
    // One 'llm_usage' record per model call, written by lib/claude.js and keyed
    // by the route slug the request scope carries. Dollar figures come from the
    // price table in lib/models.js — estimates, reconcile against the console.
    // Fixed trailing 7 days from the moment the report loads, independent of
    // the range picker above — like the Ledger below, this answers "what did
    // the last week cost," which shouldn't silently shrink to a single day
    // just because "Past day" is selected up top for the rest of the report.
    const usageCutoffISO = new Date(now.getTime() - 7 * 24 * 3600 * 1000).toISOString();
    const usageRows = allRows.filter(r => r.kind === 'llm_usage' && (r.at || '') >= usageCutoffISO);
    const usage = {};
    // testCalls/testUsd track the subset of calls/cost flagged as a direct
    // API hit (curl, a script, an audit-session verification step — see
    // lib/requestClient.js) rather than a real page load. Included in every
    // total above (the dashboard shows ALL calls, by design), and broken out
    // here so that cost doesn't read as real visitor demand for a tool
    // nobody actually opened.
    let usageTotals = { calls: 0, input: 0, output: 0, cache_read: 0, cache_write: 0, usd: 0, unpriced: 0, testCalls: 0, testUsd: 0 };
    // Model cost per partner (internal, for margin per account; since 2026-11-27).
    const partnerCost = {};
    for (const r of usageRows) {
      if (!r.partner) continue;
      const pc = partnerCost[r.partner] = partnerCost[r.partner] || { calls: 0, usd: 0 };
      pc.calls++; if (typeof r.usd === 'number') pc.usd += r.usd;
    }
    const partnerCostHtml = Object.entries(partnerCost).sort((a, b) => b[1].usd - a[1].usd)
      .map(([id, v]) => `<tr><td>${escH(id)}</td><td>${v.calls}</td><td>$${v.usd.toFixed(2)}</td></tr>`).join('');
    for (const r of usageRows) {
      const k = r.route || r.label || '?';
      const u = usage[k] = usage[k] || { calls: 0, input: 0, output: 0, cache_read: 0, cache_write: 0, usd: 0, unpriced: 0, ms: 0, timed: 0, maxMs: 0, models: {}, testCalls: 0, testUsd: 0 };
      if (r.ms) { u.timed++; u.maxMs = Math.max(u.maxMs, r.ms); }
      u.calls++; u.input += r.input || 0; u.output += r.output || 0; u.cache_read += r.cache_read || 0; u.cache_write += r.cache_write || 0; u.ms += r.ms || 0;
      if (typeof r.usd === 'number') u.usd += r.usd; else u.unpriced++;
      u.models[r.model || '?'] = (u.models[r.model || '?'] || 0) + 1;
      if (r.testClient) { u.testCalls++; if (typeof r.usd === 'number') u.testUsd += r.usd; }
      usageTotals.calls++; usageTotals.input += r.input || 0; usageTotals.output += r.output || 0; usageTotals.cache_read += r.cache_read || 0; usageTotals.cache_write += r.cache_write || 0;
      if (typeof r.usd === 'number') usageTotals.usd += r.usd; else usageTotals.unpriced++;
      if (r.testClient) { usageTotals.testCalls++; if (typeof r.usd === 'number') usageTotals.testUsd += r.usd; }
    }
    // Requests per route = tool_run events for the matching frontend tool, in
    // the SAME fixed 7-day window as usageRows above (not the range-filtered
    // `runs`) — otherwise "Past day" up top would divide a week of cost by a
    // single day of requests and every $/request figure would be nonsense.
    // The two keys differ (route slug vs PascalCase tool id), so this is
    // joined by normalising both to lowercase alphanumerics —
    // 'signal-vs-noise' ↔ 'SignalVsNoise'. Where no run event matches, cost
    // per request shows '—' rather than dividing by a guess.
    const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const usageWindowRuns = allRows.filter(r => r.kind === 'event' && r.event === 'tool_run' && (r.at || '') >= usageCutoffISO);
    const runsByNorm = {};
    for (const e of usageWindowRuns) { const k = norm(toolOf(e)); runsByNorm[k] = (runsByNorm[k] || 0) + 1; }
    const fmtK = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n);
    const fmtUsd = (n, unpriced) => (n || unpriced) ? `$${n.toFixed(2)}${unpriced ? '*' : ''}` : '—';
    // "N test" — the subset of calls made directly against the API (curl, a
    // script, audit-session verification) rather than through the site.
    // Never subtracted from the number to its left; just labeled.
    const testNote = (n, usd) => n ? ` <span style="color:#b45309;font-size:11px" title="made directly against the API (curl/script) — e.g. audit-session testing, not a site visitor${usd ? ` — $${usd.toFixed(2)} of the total` : ''}">(${n} test)</span>` : '';
    const usageRowsHtml = Object.entries(usage).sort((a, b) => b[1].usd - a[1].usd || b[1].calls - a[1].calls).slice(0, 60)
      .map(([route, u]) => {
        const reqs = runsByNorm[norm(route)] || 0;
        const perReq = reqs && !u.unpriced ? `$${(u.usd / reqs).toFixed(3)}` : '—';
        const models = Object.entries(u.models).sort((a, b) => b[1] - a[1]).map(([m, n]) => `${escH(m.replace(/^claude-/, ''))}×${n}`).join(', ');
        // Seconds per model call (the server's own timing; a tool run can make
        // several calls, some in parallel, so this is not the visitor's wait).
        const avgS = u.timed ? `${(u.ms / u.timed / 1000).toFixed(1)}s` : '—';
        const maxS = u.timed ? `${(u.maxMs / 1000).toFixed(0)}s` : '—';
        return `<tr><td>${escH(route)}</td><td>${u.calls}${testNote(u.testCalls, u.testUsd)}</td><td>${reqs || '—'}</td><td>${avgS}</td><td>${maxS}</td><td>${fmtK(u.input)}</td><td>${fmtK(u.cache_read)}</td><td>${fmtK(u.cache_write)}</td><td>${fmtK(u.output)}</td><td>${fmtUsd(u.usd, u.unpriced)}</td><td>${perReq}</td><td style="font-size:11px;color:#666">${models}</td></tr>`;
      }).join('');
    // Total requests = only the runs matched to routes that have usage
    // records. Dividing by every tool_run in the range would spread this
    // deploy's cost over requests made before usage was recorded.
    const usageMatchedRuns = Object.keys(usage).reduce((n, route) => n + (runsByNorm[norm(route)] || 0), 0);
    const usageTotalHtml = usageTotals.calls
      ? `<tr style="font-weight:600;border-top:2px solid #ccc"><td>total</td><td>${usageTotals.calls}${testNote(usageTotals.testCalls, usageTotals.testUsd)}</td><td>${usageMatchedRuns || '—'}</td><td></td><td></td><td>${fmtK(usageTotals.input)}</td><td>${fmtK(usageTotals.cache_read)}</td><td>${fmtK(usageTotals.cache_write)}</td><td>${fmtK(usageTotals.output)}</td><td>${fmtUsd(usageTotals.usd, usageTotals.unpriced)}</td><td>${usageMatchedRuns && !usageTotals.unpriced ? `$${(usageTotals.usd / usageMatchedRuns).toFixed(3)}` : '—'}</td><td></td></tr>`
      : '';

    // Milestones are counted on the day they occurred. The browser sends
    // first-run and first-completion flags without assigning a session ID.
    const sourceOf = e => sourceName(e.ref || e.props?.ref);
    const sources = new Map();
    const emptyStages = () => ({ entrances: 0, started: 0, completed: 0 });
    const getRow = (map, key, create) => {
      if (!map.has(key)) map.set(key, create());
      return map.get(key);
    };
    for (const e of events) {
      const tool = isPersonView(e) ? metricTool(e.path) : null;
      let stage;
      if (e.event === 'interact') stage = 'entrances';
      if (e.event === 'tool_run' && e.firstInSession) stage = 'started';
      if (e.event === 'tool_complete' && e.firstInSession) stage = 'completed';
      if (!stage && !tool && e.event !== 'tool_run') continue;
      const source = getRow(sources, sourceOf(e), () => ({
        ...emptyStages(), runs: 0, landings: new Map(), tools: new Map(),
      }));
      if (e.event === 'tool_run') source.runs++;
      if (stage) {
        source[stage]++;
        const landing = e.landing || (stage === 'entrances' ? e.path : null);
        if (landing) getRow(source.landings, landing, emptyStages)[stage]++;
      }
      if (tool) source.tools.set(tool, (source.tools.get(tool) || 0) + 1);
    }
    const stageCells = row => `<td>${row.entrances}</td><td>${row.started}</td><td>${row.completed}</td>`;
    const srcRows = [...sources.entries()].sort((a, b) => b[1].entrances - a[1].entrances)
      .map(([name, row]) => {
        const landings = [...row.landings.entries()].sort((a, b) => b[1].entrances - a[1].entrances)
          .map(([path, stages]) => `<tr><td>${escH(path)}</td>${stageCells(stages)}</tr>`).join('');
        const tools = [...row.tools.entries()].sort((a, b) => b[1] - a[1])
          .map(([tool, count]) => `<tr><td>${escH(tool)}</td><td>${count}</td></tr>`).join('');
        return `<details class="fold"><summary>${escH(name)} · ${row.entrances} visits · ${row.runs} tool runs</summary>
          <table><tr><th>landing page</th><th>visits</th><th>first run</th><th>first response</th></tr>
          ${landings || '<tr><td colspan="4">No landing pages recorded in this range.</td></tr>'}</table>
          ${tools ? `<table><tr><th>tool opened</th><th>page views</th></tr>${tools}</table>` : ''}
        </details>`;
      }).join('');

    const missing = events.filter(e => e.event === 'missing_page_interact');
    const missingByPath = new Map();
    const burstsBySource = new Map();
    const missingTime = new Intl.DateTimeFormat('en-US', {
      timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit',
    });
    for (const e of missing) {
      const source = sourceOf(e);
      const from = e.props?.from;
      const row = getRow(missingByPath, JSON.stringify([e.path, source, from]), () => ({
        path: e.path, source, from, views: 0, entrances: 0, last: '',
      }));
      row.views++;
      if (e.props?.entrance) row.entrances++;
      if (e.at > row.last) row.last = e.at;
      if (e.props?.entrance && Number.isFinite(Date.parse(e.at))) {
        getRow(burstsBySource, source, () => []).push(e);
      }
    }
    const missingRows = [...missingByPath.values()].sort((a, b) => b.views - a.views || b.last.localeCompare(a.last))
      .map(row => `<tr><td>${escH(row.path)}</td><td>${escH(row.source)}</td><td>${escH(row.from || '—')}</td>
        <td>${row.views}</td><td>${row.entrances}</td>
        <td>${row.last ? escH(missingTime.format(new Date(row.last))) : '—'}</td></tr>`).join('');
    const bursts = [];
    for (const [source, entries] of burstsBySource) {
      entries.sort((a, b) => a.at.localeCompare(b.at));
      let burst;
      for (const e of entries) {
        if (!burst || Date.parse(e.at) - Date.parse(burst.start) >= 60_000) {
          burst = { source, start: e.at, paths: new Set(), count: 0 };
          bursts.push(burst);
        }
        burst.paths.add(e.path);
        burst.count++;
      }
    }
    // ── pricing page by organization (backend/routes/pricing-access.js) ──
    // One access code per organization; each successful view is logged with
    // the organization's name (never the code). Range counts plus all-time last view.
    const pricingAll = allRows.filter(r => r.kind === 'pricing_access');
    const pricingByOrg = new Map();
    for (const r of pricingAll.filter(x => x.ok && x.org)) {
      const o = pricingByOrg.get(r.org) || { inRange: 0, total: 0, last: '', consortium: r.consortium || '' };
      o.total++;
      if (rows.includes(r)) o.inRange++;
      if ((r.at || '') > o.last) o.last = r.at || '';
      pricingByOrg.set(r.org, o);
    }
    const pricingFailed = rows.filter(r => r.kind === 'pricing_access' && !r.ok).length;
    const pricingRows = [...pricingByOrg.entries()].sort((x, y) => y[1].last.localeCompare(x[1].last))
      .map(([org, o]) => `<tr><td>${escH(org)}${o.consortium ? ` <small>(via ${escH(o.consortium)})</small>` : ''}</td><td>${o.inRange}</td><td>${o.total}</td><td>${o.last ? escH(missingTime.format(new Date(o.last))) : '—'}</td></tr>`).join('');
    const burstRows = bursts.filter(b => b.paths.size >= 3).sort((a, b) => b.start.localeCompare(a.start))
      .map(b => `<tr><td>${escH(missingTime.format(new Date(b.start)))}</td><td>${escH(b.source)}</td>
        <td>${b.count}</td><td>${escH([...b.paths].join(', '))}</td></tr>`).join('');

    // ── guides ──
    // Guide pages are static HTML and emitted nothing until 2026-08-02, so
    // readership was invisible and `sawGuide` was never set — which made the
    // crossover line below a number that could only ever be 0. Both fixed by
    // the beacon in scripts/build-guides.js.
    const guideViews = pv.filter(e => /^\/guides\//.test(e.path || ''));
    const guideByPath = {}, guideByCat = {};
    for (const e of guideViews) {
      const m = (e.path || '').match(/^\/guides\/([a-z-]+)(?:\/([a-z0-9-]+))?/);
      if (!m) continue;
      const cat = m[2] ? (GUIDE_CATS[`${m[1]}/${m[2]}`] || [])[0] || 'Uncategorized' : 'Guide index pages';
      guideByCat[cat] = (guideByCat[cat] || 0) + 1;
      const key = m[2] ? `${m[1]}/${m[2]}` : `${m[1]} (hub)`;
      guideByPath[key] = (guideByPath[key] || 0) + 1;
    }
    const guideMax = Math.max(1, ...Object.values(guideByCat));
    const guideCatRows = Object.entries(guideByCat).sort((a, b) => b[1] - a[1])
      .map(([c, n]) => barRow(c, n, guideMax)).join('');
    const guideTopRows = Object.entries(guideByPath).sort((a, b) => b[1] - a[1]).slice(0, 15)
      .map(([g, n]) => `<tr><td><a href="/guides/${escH(g.replace(' (hub)', ''))}">${escH(g)}</a></td><td>${n}</td></tr>`).join('');

    // ── guide→tool crossover + locale + recency ──
    const runsFromGuides = runs.filter(e => e.sawGuide).length;
    const guideBeaconLive = guideViews.length > 0;
    const guideToolClicks = events.filter(e => e.event === 'guide_tool_click');
    const guideHandoffs = new Map();
    const guidePair = (path, tool) => getRow(guideHandoffs, JSON.stringify([path, tool]), () => ({
      path, tool, views: 0, clicks: 0, starts: 0, results: 0,
    }));
    const guideViewCounts = new Map();
    for (const e of guideViews) {
      guideViewCounts.set(e.path, (guideViewCounts.get(e.path) || 0) + 1);
      if (isGuidePath(e.path) && isRealTool(e.props?.guideTool)) guidePair(e.path, e.props.guideTool).views++;
    }
    for (const { path, props: { tool } } of guideToolClicks) guidePair(path, tool).clicks++;
    for (const e of events) {
      if (e.event === 'guide_tool_start') guidePair(e.props.guide, metricTool(e.path)).starts++;
      if (e.event === 'guide_tool_result') guidePair(e.props.guide, metricTool(e.path)).results++;
    }
    const guideClickRows = [...guideHandoffs.values()].sort((a, b) => b.clicks - a.clicks || b.views - a.views)
      .map(({ path, tool, clicks, starts, results }) => `<tr><td><a href="${escH(path)}">${escH(path)}</a></td><td><a href="/${escH(tool)}">${escH(tool)}</a></td><td>${guideViewCounts.get(path) || 0}</td><td>${clicks}</td><td>${starts}</td><td>${results}</td></tr>`).join('');
    const langs = {};
    for (const e of sessions) { const l = (e.props && e.props.lang) || '?'; langs[l] = (langs[l] || 0) + 1; }
    const langRows = Object.entries(langs).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([l, n]) => `<tr><td>${escH(l)}</td><td>${n}</td></tr>`).join('');
    const buckets = {};
    for (const e of returningSessions) { const b = e.props.bucket || '?'; buckets[b] = (buckets[b] || 0) + 1; }

    // ── locations (session-scoped, derived server-side from IP at write time — see locationOf) ──
    // Sessions alone cannot tell readers from traffic. Each location is crossed
    // against the once-per-session `interact` beacon and the session's reported
    // browser language: a country with many sessions, ~no interaction and a
    // language that does not match it is proxy/scraper traffic, not an audience.
    const locs = {};
    const locInteract = {};
    const locLangs = {};
    for (const e of sessions) {
      const l = e.location; if (!l) continue;
      locs[l] = (locs[l] || 0) + 1;
      const lang = (e.props && e.props.lang) || '?';
      (locLangs[l] = locLangs[l] || {})[lang] = (locLangs[l][lang] || 0) + 1;
    }
    // `location` is only attached to `interact` from 2026-08-01, so events
    // recorded before that carry none. Count how many ARE attributable: with
    // zero, the per-country column is MISSING DATA, not a finding, and must
    // never be rendered as "no interaction" — that reads as evidence of bots
    // and is how this shipped wrong the first time.
    // ── Prompt-cache viability ───────────────────────────────────────
    // Anthropic flags a low cache hit rate and estimates a saving from token
    // volume alone. Volume is the wrong question: with caching on, a call that
    // misses pays 1.25x (a write) and a call that hits pays 0.1x, against 1.0x
    // with caching off. So caching pays when 1.25(1-h) + 0.1h < 1, i.e. when
    // the hit rate h is above ~22% at the 5-minute tier (2(1-h) + 0.1h < 1 →
    // ~53% at the 1-hour tier, whose write costs ~2x). What matters is
    // whether the same prompt prefix recurs inside the TTL.
    //
    // Since 2026-09-27 caching is OPT-IN per route (PROMPT_CACHE_ROUTES, see
    // lib/claude.js). The per-tool table below is how to choose: a tool
    // steadily above the break-even is a candidate to add.
    //
    // This measures the OPTIMISTIC case. tool_run carries the tool but not the
    // language, and the real cache key is tool+language+locale+currency —
    // 27 routes build the system string from all four. So a run counted as a
    // hit here might still miss in production. If even this number is small,
    // caching cannot pay, and no restructuring is worth doing.
    // Parameterized so the report can compare the current 5-minute ephemeral
    // tier against Anthropic's 1-hour tier (cache_control ttl:'1h') side by
    // side — lib/claude.js uses the 5-minute default for opted-in routes. The 1-hour tier writes at ~2x input price instead of
    // 1.25x (same 0.1x read rate), so it only pays off if enough real runs
    // are spaced beyond 5 minutes but within an hour — exactly what this
    // comparison is for, using this range's actual tool_run spacing instead
    // of guessing.
    function cacheViabilityFor(ttlMin) {
      const runsByTool = {};
      for (const e of events) {
        if (e.event !== 'tool_run' || !e.at) continue;
        const tool = (e.props && e.props.tool) || '?';
        const ms = Date.parse(e.at);
        if (Number.isNaN(ms)) continue;
        (runsByTool[tool] = runsByTool[tool] || []).push(ms);
      }
      let runs = 0, wouldHit = 0;
      const rows = Object.entries(runsByTool).map(([tool, times]) => {
        times.sort((a, b) => a - b);
        let hits = 0;
        for (let i = 1; i < times.length; i++) {
          if (times[i] - times[i - 1] <= ttlMin * 60 * 1000) hits++;
        }
        runs += times.length; wouldHit += hits;
        return { tool, runs: times.length, hits };
      }).filter(r => r.runs >= 2).sort((a, b) => b.hits - a.hits || b.runs - a.runs).slice(0, 12);
      const rate = runs ? Math.round(wouldHit / runs * 100) : 0;
      // Break-even hit rate from the cost comparison above: ~22% at the
      // 5-minute tier, ~53% at the 1-hour tier. (Until 2026-09-27 these read
      // 67% / 91% — "two hits per write" — which overstated the bar: one hit
      // saves 0.9x and a write only adds 0.25x.) Each tier gets its own bar.
      const breakEven = ttlMin <= 5 ? 22 : 53;
      const verdict = runs < 30
        ? 'Not enough runs yet to tell — this needs a few hundred before it means anything.'
        : rate >= breakEven
          ? `Worth it at this TTL (above the ~${breakEven}% break-even for its write cost).`
          : `Not worth it at this TTL — below the ~${breakEven}% break-even, cache writes would cost more than the hits save, and this is already the optimistic figure.`;
      const table = rows.map(r =>
        `<tr><td>${escH(r.tool)}</td><td>${r.runs}</td><td>${r.hits}</td><td>${pct(r.hits, r.runs)}</td></tr>`).join('');
      return { runs, wouldHit, rate, verdict, table };
    }
    const cache5 = cacheViabilityFor(5);
    const cache60 = cacheViabilityFor(60);

    // ── Second tool visited ──────────────────────────────────────────
    // One row per FIRST tool of a session, listing where people went next.
    // The pairing is done in the browser (analytics.js) because events carry
    // no session id — there is deliberately nothing to join on server-side.
    // A session contributes at most one pair, so `hops` is a count of
    // sessions that moved on, not of navigations.
    const hops = events.filter(e => e.event === 'second_tool' && e.props && e.props.from && e.props.to);
    const nextBy = {};
    for (const e of hops) {
      const from = String(e.props.from).slice(0, 40);
      const to = String(e.props.to).slice(0, 40);
      (nextBy[from] = nextBy[from] || {})[to] = (nextBy[from][to] || 0) + 1;
    }
    // Denominator is views of the first tool — "of the people who opened this,
    // how many opened another one" is the question worth answering.
    const nextRows = Object.entries(nextBy)
      .sort((a, b) => Object.values(b[1]).reduce((x, y) => x + y, 0) - Object.values(a[1]).reduce((x, y) => x + y, 0))
      .map(([from, tos]) => {
        const total = Object.values(tos).reduce((a, b) => a + b, 0);
        const seen = (tools[from] && tools[from].views) || 0;
        const list = Object.entries(tos).sort((a, b) => b[1] - a[1]).slice(0, 5)
          .map(([to, n]) => `${escH(to)} <b>${n}</b>`).join(' · ');
        return `<tr><td>${escH(from)}</td><td>${total}</td><td>${seen ? pct(total, seen) : '—'}</td><td>${list}</td></tr>`;
      }).join('');
    // ("Variants explored" removed 2026-10-04: it never recorded any data.)

    const interactAll = events.filter(e => e.event === 'interact');
    const interactLocated = interactAll.filter(e => e.location);
    for (const e of interactLocated) locInteract[e.location] = (locInteract[e.location] || 0) + 1;
    const interactAttributable = interactLocated.length > 0;
    const interactUnattributed = interactAll.length - interactLocated.length;
    // Grouped by country (2026-10-04): a location is "BR" or "City, ST, US",
    // so US visitors scattered over dozens of one-session city rows and the
    // country looked tiny next to Google Analytics. Cities list inside.
    const countryOf = l => { const parts = String(l).split(',').map(x => x.trim()); return parts[parts.length - 1] || l; };
    const byCountry = {};
    for (const [l, n] of Object.entries(locs)) {
      const c = countryOf(l);
      const g = byCountry[c] || (byCountry[c] = { n: 0, ia: 0, langs: {}, cities: {} });
      g.n += n; g.ia += locInteract[l] || 0;
      for (const [lang, k] of Object.entries(locLangs[l] || {})) g.langs[lang] = (g.langs[lang] || 0) + k;
      if (l !== c) g.cities[l.replace(new RegExp(',\\s*' + c + '$'), '')] = n;
    }
    // `lang` arrives in a client-POSTed props object and barRow renders raw
    // HTML, so it is escaped (stored XSS in an admin panel is still XSS).
    const countryLang = g => {
      const [best, n] = Object.entries(g.langs).sort((a, b) => b[1] - a[1])[0] || ['?', 0];
      const tot = Object.values(g.langs).reduce((a, b) => a + b, 0) || 1;
      return `${escH(best)} (${Math.round(n / tot * 100)}%)`;
    };
    const locMax = Math.max(1, ...Object.values(byCountry).map(g => g.n));
    const locRows = Object.entries(byCountry).sort((a, b) => b[1].n - a[1].n).slice(0, 20)
      .map(([c, g]) => {
        const cities = Object.entries(g.cities).sort((a, b) => b[1] - a[1]).slice(0, 4)
          .map(([city, n]) => `${escH(city)} ${n}`).join(' · ');
        const cityNote = cities ? ` <span style="color:#888">· ${cities}</span>` : '';
        if (!interactAttributable) return barRow(c, g.n, locMax, countryLang(g) + cityNote);
        const flag = g.ia === 0 && g.n >= 3 ? ' <span style="color:#b45309;font-weight:600">no interaction — likely bots</span>' : '';
        return barRow(c, g.n, locMax, `${g.ia} interactive · ${countryLang(g)}${flag}${cityNote}`);
      }).join('');
    const locKnown = Object.values(locs).reduce((a, b) => a + b, 0);

    // ════════════════════════════════════════════════════════════
    // DAILY LEDGER — one row per calendar day, Mon–Sun weekly / calendar-
    // month / half-year / annual rollups, click-through to the pages/tools
    // behind any number. Independent of the range selector above: a 1-year
    // rollup needs a year of days, so this always looks at `allRows`, not
    // the range-filtered `rows`.
    // ════════════════════════════════════════════════════════════
    const LEDGER_MAX_DAYS = 400; // ~13 months — a full year plus headroom for
                                  // the current partial year. Older history
                                  // simply isn't shown; raise this (and expect
                                  // a bigger payload) if that ever matters.
    const ledgerEvents = allRows.filter(r => r.kind === 'event');
    const todayDay = fmtDay(now);
    const earliestDay = ledgerEvents.reduce((min, e) => {
      const d = dayOf(e);
      return d && (!min || d < min) ? d : min;
    }, null);
    function daysBetween(fromStr, toStr) {
      const out = [];
      let t = new Date(fromStr + 'T00:00:00Z');
      const end = new Date(toStr + 'T00:00:00Z');
      while (t <= end) { out.push(t.toISOString().slice(0, 10)); t = new Date(t.getTime() + 86400000); }
      return out;
    }
    const addDaysStr = (dayStr, n) => { const d = new Date(dayStr + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    let ledgerStartDay = earliestDay || todayDay;
    let ledgerTruncated = false;
    {
      const full = daysBetween(ledgerStartDay, todayDay);
      if (full.length > LEDGER_MAX_DAYS) { ledgerStartDay = full[full.length - LEDGER_MAX_DAYS]; ledgerTruncated = true; }
    }
    const ledgerDayList = daysBetween(ledgerStartDay, todayDay);

    const pageNameOf = (path) => {
      const seg = (path || '').split('/')[1];
      return (seg && /^[A-Z]/.test(seg)) ? seg : (path || '(unknown)');
    };
    function emptyBucket() {
      return { views: 0, sessions: 0, returning: 0, runs: 0,
        completes: 0, errors: 0, renderErrors: 0, taken: 0, bucket1_7: 0,
        pages: {}, entries: {}, froms: {}, tools: {} };
    }
    const ledgerByDay = {};
    for (const d of ledgerDayList) ledgerByDay[d] = emptyBucket();
    for (const e of ledgerEvents) {
      const day = dayOf(e);
      const b = ledgerByDay[day];
      if (!b) continue; // older than the ledger window
      // People only (2026-11-18): a session counts once it sends `interact`
      // (a gesture, or 15s visible since that date). The page it happened on
      // is that session's first counted view; later views carry props.human.
      // Views before the human flag existed count only that one page.
      if (e.event === 'interact') {
        b.sessions++;
        b.views++;
        const pageName = pageNameOf(e.path);
        b.pages[pageName] = (b.pages[pageName] || 0) + 1;
        const landName = pageNameOf(e.landing || e.path);
        const en = b.entries[landName] || (b.entries[landName] = { n: 0, src: {} });
        en.n++;
        const src = sourceName(e.ref);
        en.src[src] = (en.src[src] || 0) + 1;
        if (e.props && e.props.returning === true) b.returning++;
        if (e.props && e.props.bucket === '1-7d') b.bucket1_7++;
      } else if (e.event === 'page_view') {
        // Before HUMAN_SIGNAL_SINCE, returning came from the session's first view.
        if (e.props && e.props.newSession && (e.at || '') < HUMAN_SIGNAL_SINCE) {
          if (e.props.returning) b.returning++;
          if (e.props.bucket === '1-7d') b.bucket1_7++;
        }
        if (!(e.props && e.props.human)) continue;
        b.views++;
        const pageName = pageNameOf(e.path);
        b.pages[pageName] = (b.pages[pageName] || 0) + 1;
        // The DeftBrain page they were on just before (props.from, sent since
        // 2026-09-25). Tool pages fold to their id like pageName does.
        const fromRaw = e.props && e.props.from;
        if (fromRaw && !(e.props && e.props.newSession)) {
          const fseg = String(fromRaw).split('/')[1];
          const fromName = (fseg && /^[A-Z]/.test(fseg)) ? fseg : String(fromRaw);
          const fm = b.froms[pageName] || (b.froms[pageName] = {});
          fm[fromName] = (fm[fromName] || 0) + 1;
        }
      } else if (e.event === 'tool_run') { b.runs++; b.tools[toolOf(e)] = (b.tools[toolOf(e)] || 0) + 1; }
      else if (e.event === 'tool_complete') { b.completes++; }
      else if (e.event === 'tool_error') { if (!isLeftEarly(e)) b.errors++; }
      else if (e.event === 'tool_render_error') { b.renderErrors++; }
      else if (['print', 'copy', 'share'].includes(e.event)) { b.taken++; }
    }
    for (const d of ledgerDayList) ledgerByDay[d].delivered = Math.max(0, ledgerByDay[d].completes - ledgerByDay[d].renderErrors);

    function sumBuckets(dayStrs) {
      const out = emptyBucket();
      for (const d of dayStrs) {
        const b = ledgerByDay[d]; if (!b) continue;
        out.views += b.views; out.sessions += b.sessions;
        out.returning += b.returning; out.runs += b.runs; out.completes += b.completes;
        out.errors += b.errors; out.renderErrors += b.renderErrors; out.taken += b.taken;
        out.bucket1_7 += b.bucket1_7;
        for (const [k, n] of Object.entries(b.pages)) out.pages[k] = (out.pages[k] || 0) + n;
        for (const [k, en] of Object.entries(b.entries)) {
          const o = out.entries[k] || (out.entries[k] = { n: 0, src: {} });
          o.n += en.n;
          for (const [sk, sn] of Object.entries(en.src)) o.src[sk] = (o.src[sk] || 0) + sn;
        }
        for (const [k, fm] of Object.entries(b.froms)) {
          const o = out.froms[k] || (out.froms[k] = {});
          for (const [fk, fn] of Object.entries(fm)) o[fk] = (o[fk] || 0) + fn;
        }
        for (const [k, n] of Object.entries(b.tools)) out.tools[k] = (out.tools[k] || 0) + n;
      }
      out.delivered = Math.max(0, out.completes - out.renderErrors);
      return out;
    }

    // ── period grouping (Mon-Sun weeks, calendar months) ──
    const isoDow = (dayStr) => new Date(dayStr + 'T00:00:00Z').getUTCDay(); // 0=Sun..6=Sat
    const mondayOf = (dayStr) => addDaysStr(dayStr, -((isoDow(dayStr) + 6) % 7));
    const monthOf = (dayStr) => dayStr.slice(0, 7);
    const monthBounds = (key) => { const [y, m] = key.split('-').map(Number); return [`${key}-01`, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)]; };
    const weekBounds = (key) => [key, addDaysStr(key, 6)];

    function groupPeriods(dayList, keyFn) {
      const map = new Map();
      for (const d of dayList) { const k = keyFn(d); if (!map.has(k)) map.set(k, []); map.get(k).push(d); }
      return [...map.entries()].map(([key, days]) => ({ key, days }));
    }
    const weekGroups = groupPeriods(ledgerDayList, mondayOf);
    const monthGroups = groupPeriods(ledgerDayList, monthOf);

    // Anomaly rule, stated plainly rather than hidden in a score: flag a
    // period where visitors showed up but nobody ran a tool, or where the
    // error rate is well above normal on a large-enough sample to mean
    // something. Both thresholds are named here, not buried in a formula.
    function anomalyOf(b) {
      const flags = [];
      if (b.sessions > 0 && b.runs === 0) flags.push('sessions but 0 tool runs');
      const errRate = b.runs ? (b.errors + b.renderErrors) / b.runs : 0;
      if (b.runs >= 5 && errRate > 0.25) flags.push(`${Math.round(errRate * 100)}% error rate`);
      return flags;
    }

    // Delta vs. the previous period. A COMPLETE period compares to the
    // previous complete one; the CURRENT (in-progress) period compares to
    // the same elapsed number of days at the start of the previous one —
    // the same "so far vs so far" rule the headline cards already use, so a
    // partial week never reads as a crash next to a full one.
    function periodDelta(groups, i, isCurrent) {
      const prev = groups[i - 1];
      if (!prev) return null;
      if (!isCurrent) return sumBuckets(prev.days);
      return sumBuckets(prev.days.slice(0, groups[i].days.length));
    }

    let ledgerRowId = 0;
    const ledgerDetail = {}; // rowId -> { pages: [[name,n,entered,sources]...], tools: [[name,n]...] }
    const topN = (obj, n) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n);
    function registerDetail(bucket) {
      const id = 'r' + (ledgerRowId++);
      // The list used to stop silently at 20 pages, so a day's list could add
      // up to fewer views than the row said (reported 2026-09-25: 40 views,
      // list summed to 31). Now 60, and whatever is left is counted in a
      // closing "+ N more pages" line so the list always adds up to the row.
      const PAGE_CAP = 60;
      const allPages = Object.entries(bucket.pages).sort((a, b) => b[1] - a[1]);
      const rest = allPages.slice(PAGE_CAP);
      const pagesMore = rest.length ? [rest.length, rest.reduce((t, [, n]) => t + n, 0)] : null;
      const pages = allPages.slice(0, PAGE_CAP).map(([name, n]) => {
        const en = bucket.entries[name];
        const srcText = en ? topN(en.src, 5).map(([k, v]) => `${k} ${v}`).join(', ') : '';
        const fm = bucket.froms[name];
        const fromText = fm ? topN(fm, 5).map(([k, v]) => `${k === '/' ? 'home page' : k} ${v}`).join(', ') : '';
        return [name, n, en ? en.n : 0, srcText, fromText];
      });
      ledgerDetail[id] = { pages, pagesMore, tools: topN(bucket.tools, 20) };
      return id;
    }

    const fmtPct1 = (n, d) => d ? `${Math.round((n / d) * 1000) / 10}%` : '—';
    const deltaPct = (cur, prevBucket, field) => {
      if (!prevBucket) return '';
      const prev = prevBucket[field];
      if (!prev) return cur > 0 ? ' <span style="color:#15803d;font-size:11px">new</span>' : '';
      const d = Math.round(((cur - prev) / prev) * 100);
      if (d === 0) return ' <span style="color:#999;font-size:11px">±0%</span>';
      const up = d > 0;
      // Show the baseline: a bare % read as a comparison with the row below (owner, 2026-11-18).
      return ` <span style="color:${up ? '#15803d' : '#b91c1c'};font-size:11px;font-weight:600">${up ? '▲' : '▼'}${Math.abs(d)}%</span>` +
        ` <span style="color:#999;font-size:11px">vs ${prev}</span>`;
    };
    const anomalyBadge = (flags) => flags.length
      ? ` <span title="${escH(flags.join('; '))}" style="color:#b45309;cursor:help">⚠️</span>` : '';
    const rowLabelBtn = (id, label) => `<button class="ledger-open" data-row="${id}" aria-expanded="false" style="all:unset;cursor:pointer;color:#165b9a;font-weight:600"><span class="ledger-caret" aria-hidden="true" style="display:inline-block;width:1em;color:#888">\u25B8</span><span style="text-decoration:underline;text-decoration-style:dotted">${escH(label)}</span></button>`;

    function ledgerTr(label, b, prevBucket, opts) {
      const id = registerDetail(b);
      const flags = anomalyOf(b);
      // weekStart: a heavier top rule on the day list only, marking Monday —
      // the first day of the week per the Monday–Sunday convention stated
      // just above the tables. Purely visual; adds no row, no colspan.
      const styles = [];
      if (opts && opts.summary) styles.push('background:#f4f1ea', 'font-weight:600');
      if (opts && opts.weekStart) styles.push('border-top:2px solid #c8ad6e');
      const cls = styles.length ? ` style="${styles.join(';')}"` : '';
      return `<tr${cls}><td>${rowLabelBtn(id, label)}${opts && opts.tag ? ` <span style="font-weight:400;font-size:11px;color:#888">${opts.tag}</span>` : ''}${anomalyBadge(flags)}</td>` +
        `<td><b>${b.delivered}</b></td>` +
        `<td>${b.taken}</td>` +
        `<td>${b.returning}</td>` +
        `<td>${b.runs}${deltaPct(b.runs, prevBucket, 'runs')}</td>` +
        `<td>${fmtPct1(b.delivered, b.sessions)}</td>` +
        `<td>${b.sessions}${deltaPct(b.sessions, prevBucket, 'sessions')}</td>` +
        `<td style="color:#888">${b.views}${deltaPct(b.views, prevBucket, 'views')}</td></tr>`;
    }

    // ── three separate, stacked lists (day / week / month) rather than one
    // table with summary rows interleaved between the days that make them up
    // — the interleaved version buried each summary between its own days,
    // which read as noise rather than a rollup you could scan on its own. ──
    // Daily is capped to the most recent 2 weeks for the same reason the
    // weekly table is capped to 4 weeks below: the ledger's day-list can run
    // back a full year (LEDGER_MAX_DAYS), but a day-by-day view only earns
    // its granularity for a recent stretch — older than that, the weekly and
    // monthly rollups already answer "how's it going." Sliced AFTER mapping
    // (not by pre-truncating ledgerDayList), so a day just outside the
    // window still exists in ledgerByDay for the oldest displayed day's
    // "vs yesterday" delta to compare against.
    const DAILY_DISPLAY_COUNT = 14;
    const historyDays = ledgerDayList.filter(day => day < todayDay).slice(-DAILY_DISPLAY_COUNT)
      .map(day => ({ day, views: ledgerByDay[day].views, runs: ledgerByDay[day].runs }));
    const dayRows = ledgerDayList.map(d => {
      const db = ledgerByDay[d];
      const isToday = d === todayDay;
      // Today is still in progress — compare against yesterday's same
      // elapsed hours, not yesterday's full day (see todaySoFarPrevBucket).
      const prevDayBucket = isToday ? todaySoFarPrevBucket : (ledgerByDay[addDaysStr(d, -1)] || null);
      const dayLabel = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));
      const isMonday = new Date(d + 'T00:00:00Z').getUTCDay() === 1;
      return ledgerTr(dayLabel, db, prevDayBucket, {
        weekStart: isMonday,
        ...(isToday ? { tag: '(so far, ' + Math.max(1, Math.round((now.getTime() - todayStart.getTime()) / 3600000)) + 'h)' } : {}),
      });
    }).slice(-DAILY_DISPLAY_COUNT);
    // Displayed rows are capped to the most recent 4 weeks (current week +
    // the 3 before it) — the ledger's day-list can span up to LEDGER_MAX_DAYS,
    // but the weekly rollup only needs to answer "how are the last few weeks
    // trending," not replay a year of history. Delta still compares against
    // the FULL weekGroups array (sliced after mapping), so the oldest
    // displayed week's ▲▼ still has a real previous week behind it rather
    // than reading as "new" just because its neighbor scrolled off.
    const WEEKLY_DISPLAY_COUNT = 4;
    const weekRows = weekGroups.map((g, i) => {
      const isCurrent = g.days[g.days.length - 1] === todayDay && g.days.length < 7;
      const [wStart, wEnd] = weekBounds(g.key);
      const b = sumBuckets(g.days);
      const prevB = periodDelta(weekGroups, i, isCurrent);
      const label = `Week of ${wStart.slice(5)}–${wEnd.slice(5)}`;
      return ledgerTr(label, b, prevB, { summary: true, tag: isCurrent ? `(so far, ${g.days.length}/7 days)` : (g.days[0] !== wStart ? '(partial — data starts here)' : '') });
    }).slice(-WEEKLY_DISPLAY_COUNT);
    const monthRows = monthGroups.map((g, i) => {
      const [, mEnd] = monthBounds(g.key);
      const isCurrent = g.days[g.days.length - 1] === todayDay && g.days[g.days.length - 1] !== mEnd;
      const b = sumBuckets(g.days);
      const prevB = periodDelta(monthGroups, i, isCurrent);
      const label = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(g.key + '-01T00:00:00Z'));
      return ledgerTr(label, b, prevB, { summary: true, tag: isCurrent ? `(month so far, ${g.days.length} day${g.days.length === 1 ? '' : 's'})` : (monthBounds(g.key)[0] !== g.days[0] ? '(partial — data starts here)' : '') });
    });
    // Newest at the top in every list — the row someone opens this page to
    // check is today's, this week's, or this month's.
    const dayRowsHtml = dayRows.slice().reverse().join('');
    const weekRowsHtml = weekRows.slice().reverse().join('');
    const monthRowsHtml = monthRows.slice().reverse().join('');

    // ── Retention trend (approximation — see caveat rendered with it) ──
    // "% of this week's sessions that self-reported as having returned
    // within the last 7 days" — a proxy for "came back within a week," not a
    // true cohort ("of LAST week's visitors, how many came back"), because
    // no persistent identifier crosses sessions in this anonymous design
    // (see analytics.js `visitContext` — only a coarse recency bucket is
    // ever sent, never an id). A real cohort number would need one.
    const retentionWeeks = weekGroups.slice(-26).map(g => {
      const b = sumBuckets(g.days);
      return { key: g.key, rate: b.sessions ? Math.round((b.bucket1_7 / b.sessions) * 100) : 0, sessions: b.sessions };
    });

    // ── Devices (session-scoped, derived server-side from User-Agent at
    // write time — see lib/deviceInfo; only present on events recorded after
    // this shipped, so earlier sessions carry none). ──
    const deviceCounts = {}, osCounts = {}, browserCounts = {};
    let deviceKnown = 0;
    for (const e of sessions) {
      if (!e.device && !e.os && !e.browser) continue;
      deviceKnown++;
      if (e.device) deviceCounts[e.device] = (deviceCounts[e.device] || 0) + 1;
      if (e.os) osCounts[e.os] = (osCounts[e.os] || 0) + 1;
      if (e.browser) browserCounts[e.browser] = (browserCounts[e.browser] || 0) + 1;
    }
    const deviceMax = Math.max(1, ...Object.values(deviceCounts), 1);
    const osMax = Math.max(1, ...Object.values(osCounts), 1);
    const browserMax = Math.max(1, ...Object.values(browserCounts), 1);
    const deviceRows = Object.entries(deviceCounts).sort((a, b) => b[1] - a[1]).map(([k, n]) => barRow(k, n, deviceMax, pct(n, deviceKnown))).join('');
    const osRows = Object.entries(osCounts).sort((a, b) => b[1] - a[1]).map(([k, n]) => barRow(k, n, osMax, pct(n, deviceKnown))).join('');
    const browserRows = Object.entries(browserCounts).sort((a, b) => b[1] - a[1]).map(([k, n]) => barRow(k, n, browserMax, pct(n, deviceKnown))).join('');

    // ── Real-visitor load times: p75 per metric and device (Google judges a
    // page by its 75th percentile). Path decides page type. ──
    const pageType = (path) => !path ? 'other' : path === '/' ? 'home' : path.startsWith('/guides') ? 'guide' : metricTool(path) ? 'tool' : 'other';
    const quantile = (xs, q) => { const a = [...xs].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(q * a.length))]; };
    const vitalGroups = {};
    for (const e of events) {
      if (e.event !== 'web_vital' || !e.props || !WEB_VITALS[e.props.name]) continue;
      const k = `${e.props.name}|${e.device || 'Other'}|${pageType(e.path)}`;
      (vitalGroups[k] = vitalGroups[k] || []).push(e.props.value);
    }
    const fmtVital = (name, v) => name === 'CLS' ? v.toFixed(2) : v >= 1000 ? (v / 1000).toFixed(1) + ' s' : Math.round(v) + ' ms';
    // The selected range, for headings whose numbers follow the range picker.
    const rangeSpan = `<span style="font-weight:400;font-size:13px;color:#888">${escH(rangeText)}${windowStart && !isToday ? ` · ${escH(fmtDay(windowStart))} → ${escH(fmtDay(new Date(windowEnd.getTime() - 1)))}` : ''}${isToday ? ` · ${escH(fmtDay(now))}` : ''}</span>`;
    const VITAL_NAMES = { FCP: 'First paint: first text or image appears', LCP: 'Largest paint: the main content appears', CLS: 'Layout shift: how much the page jumps while loading (no unit)', TTFB: 'Server response: first byte arrives from the server', FID: 'First input: delay before the first click or tap is handled' };
    const fmtGood = (name, v) => name === 'CLS' ? String(v) : v >= 1000 ? `${v / 1000} s` : `${v} ms`;
    const vitalKey = Object.keys(WEB_VITALS).map(n => `<tr><td><b>${n}</b></td><td>${escH(VITAL_NAMES[n] || n)}</td><td>${escH(fmtGood(n, WEB_VITALS[n]))}</td></tr>`).join('');
    const vitalRows = Object.entries(vitalGroups)
      .sort(([a], [b]) => Object.keys(WEB_VITALS).indexOf(a.split('|')[0]) - Object.keys(WEB_VITALS).indexOf(b.split('|')[0]) || a.localeCompare(b))
      .map(([k, xs]) => {
        const [name, device, type] = k.split('|');
        const p75 = quantile(xs, 0.75);
        const good = p75 <= WEB_VITALS[name];
        return `<tr><td>${escH(name)}</td><td>${escH(device)}</td><td>${escH(type)}</td><td style="color:${good ? '#1a7f37' : '#b42318'};font-weight:600">${escH(fmtVital(name, p75))}</td><td>${escH(fmtVital(name, quantile(xs, 0.5)))}</td><td>${xs.length}</td></tr>`;
      }).join('');

    const ideaRows = ideas.slice(-50).reverse().map(r =>
      `<tr><td>${escH(r.problem || '')}</td><td>${escH(r.source || '')}</td><td>${escH(r.query || '')}</td><td style="white-space:nowrap">${escH((r.at || '').slice(0, 10))}</td><td><button type="button" class="idea-dismiss" data-at="${escH(r.at || '')}" title="Hide this idea from the report">Dismiss</button></td></tr>`
    ).join('');

    const fbRows = feedback.slice(-25).reverse().map(f =>
      `<tr><td>${escH(f.tool || '?')}</td><td>${f.helpful ? '👍' : '👎'}</td><td>${escH(f.comment || '')}</td><td style="white-space:nowrap">${escH((f.at || '').slice(0, 10))}</td></tr>`).join('');


    res.type('html').send(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>DeftBrain metrics</title>
    <meta name="robots" content="noindex,nofollow">
    <style>body{font-family:system-ui,sans-serif;background:#f8f7f4;color:#222;margin:0;padding:24px;max-width:960px;margin:auto}
    h1{font-size:20px} h2{font-size:15px;margin:28px 0 8px;color:#1a2e44}
    table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5e2da;border-radius:8px;font-size:13px}
    th,td{text-align:left;padding:6px 10px;border-bottom:1px solid #f0ede6} th{background:#faf8f5;font-weight:600}
    .cards{display:flex;gap:12px;flex-wrap:wrap}
    h2.sec{font-size:19px;margin:40px 0 4px;padding-top:16px;border-top:2px solid #e5e2da;color:#1a2e44}
    .secsub{font-weight:400;font-size:12px;color:#888}
    details.fold{margin:12px 0;background:#fff;border:1px solid #e5e2da;border-radius:8px;padding:8px 12px}
    details.fold > summary{cursor:pointer;font-weight:600;font-size:13px;color:#1a2e44}
    details.fold[open] > summary{margin-bottom:8px}</style></head><body>
    <h1>DeftBrain metrics <span style="font-weight:400;font-size:13px;color:#888">${events.length} events · ${escH(rangeText)}${windowStart && !isToday ? ` · ${escH(fmtDay(windowStart))} → ${escH(fmtDay(new Date(windowEnd.getTime() - 1)))} (${escH(TZ)}, complete days)` : ''}${isToday ? ` · ${escH(fmtDay(now))} (${escH(TZ)}, so far)` : ''}${rows.length ? '' : ' · no data in this range'}</span></h1>
    <details style="margin:10px 0 4px;font-size:12.5px;background:#fff;border:1px solid #e5e2da;border-radius:8px;padding:8px 12px">
      <summary style="cursor:pointer;font-weight:600;color:#1a2e44">Key — what each number means</summary>
      <table style="border:0;margin-top:6px;font-size:12.5px">
        <tr><td style="white-space:nowrap"><b>delivered</b></td><td>Runs that came back AND displayed without crashing.</td></tr>
        <tr><td style="white-space:nowrap"><b>took it with them</b></td><td>Copy, print or share clicks on a result.</td></tr>
        <tr><td style="white-space:nowrap"><b>return visitors</b></td><td>Sessions from a browser that has visited DeftBrain before — any earlier visit, even earlier the same day. Cleared browser data looks new.</td></tr>
        <tr><td style="white-space:nowrap"><b>interactive</b></td><td>Sessions where someone clicked, tapped, typed or scrolled at least once, or (since Nov 18, 2026) kept the page open and visible for 15 seconds. The best guess at "a real person" — bots load pages but rarely do either. Browsers that announce they are automated send nothing at all.</td></tr>
        <tr><td style="white-space:nowrap"><b>tool runs</b></td><td>Times someone pressed a tool's main button and it asked for an answer — counted when the request starts, so failures count too. Follow-ups and "go deeper" buttons are extra runs.</td></tr>
        <tr><td style="white-space:nowrap"><b>sessions</b></td><td>Visits by a likely person (see interactive). One browser tab from its first DeftBrain page until it closes. A new tab is a new session. No one is identified. Every count in this report leaves likely bots out; Diagnostics says how many.</td></tr>
        <tr><td style="white-space:nowrap"><b>page views</b></td><td>How many times a page loaded. One person opening five pages = 5.</td></tr>
        <tr><td style="white-space:nowrap"><b>entered here</b></td><td>(In a day's pages list.) Views that started a visit — the person arrived on that page from outside: a search engine, a link, or typing the address ("direct"). Every other view of that page came from another DeftBrain page.</td></tr>
        <tr><td style="white-space:nowrap"><b>from</b></td><td>(In a day's pages list.) For views that did NOT start a visit: the DeftBrain page the person was on just before. Recorded since Sep 25, 2026.</td></tr>
        <tr><td style="white-space:nowrap"><b>/</b></td><td>The home page.</td></tr>
      </table>
    </details>
    <h2 class="sec">1 · At a glance <span class="secsub">today and the days before it — click a day for its pages and tools</span></h2>
    <h2>Day by day <span style="font-weight:400;font-size:12px;color:#888">— since ${escH(ledgerStartDay)}${ledgerTruncated ? ` (earlier data exists but is not shown — ${escH(LEDGER_MAX_DAYS)}-day window)` : ''}, independent of the range picker above</span></h2>
    <p style="font-size:11px;color:#888;margin:0 0 6px">Weeks run Monday–Sunday. ▲▼ compares each row with the period immediately before it (a partial period compares against the same number of elapsed days; today so far, against yesterday up to the same hour). "vs N" is the number it was compared with. ⚠️ = 0 tool runs or an error rate above 25% on 5+ runs. These tables count likely people only.</p>
    <div id="ledgerTables">
      <h3 style="font-size:13px;margin:16px 0 6px">Daily <span style="font-weight:400;color:#888">(last 2 weeks)</span></h3>
      <div style="overflow-x:auto"><table class="ledger-tbl"><tr><th>day</th><th>delivered</th><th>took it</th><th>returning</th><th>runs</th><th>delivered/session</th><th title="Visits by a likely person: someone clicked, tapped, typed or scrolled, or (since Nov 18, 2026) kept the page open 15 seconds.">interactive</th><th title="Pages opened during those visits. Before Nov 18, 2026, only the page where the person first showed up is counted.">views</th></tr>${dayRowsHtml || '<tr><td colspan=8 style="color:#888">No data yet.</td></tr>'}</table></div>
      <details class="fold"><summary>Weekly and monthly totals</summary>
      <h3 style="font-size:13px;margin:20px 0 6px">Weekly <span style="font-weight:400;color:#888">(Mon–Sun, last 4 weeks)</span></h3>
      <div style="overflow-x:auto"><table class="ledger-tbl"><tr><th>week</th><th>delivered</th><th>took it</th><th>returning</th><th>runs</th><th>delivered/session</th><th title="Visits by a likely person: someone clicked, tapped, typed or scrolled, or (since Nov 18, 2026) kept the page open 15 seconds.">interactive</th><th title="Pages opened during those visits. Before Nov 18, 2026, only the page where the person first showed up is counted.">views</th></tr>${weekRowsHtml || '<tr><td colspan=8 style="color:#888">No data yet.</td></tr>'}</table></div>
      <h3 style="font-size:13px;margin:20px 0 6px">Monthly</h3>
      <div style="overflow-x:auto"><table class="ledger-tbl"><tr><th>month</th><th>delivered</th><th>took it</th><th>returning</th><th>runs</th><th>delivered/session</th><th title="Visits by a likely person: someone clicked, tapped, typed or scrolled, or (since Nov 18, 2026) kept the page open 15 seconds.">interactive</th><th title="Pages opened during those visits. Before Nov 18, 2026, only the page where the person first showed up is counted.">views</th></tr>${monthRowsHtml || '<tr><td colspan=8 style="color:#888">No data yet.</td></tr>'}</table></div>
      </details>
    </div>
    <script>
      window.__ledgerDetail = ${JSON.stringify(ledgerDetail)};
      // Click a row's label to open its pages/tools as a row directly beneath
      // it — part of the table, so it scrolls with the page (it used to be a
      // sticky panel pinned to the bottom of the window). Several can be open.
      (function () {
        function esc(x) { return String(x).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
        // One line per item, never wrapped: long guide paths are cut with an
        // ellipsis and the full text is in the hover title.
        var LINE = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
        function pagesList(pairs, more) {
          if (!pairs || !pairs.length) return '<span style="color:#9db3c8">none</span>';
          var tail = more ? '<div style="color:#9db3c8">+ ' + more[0] + ' more page' + (more[0] === 1 ? '' : 's') + ' (' + more[1] + ' view' + (more[1] === 1 ? '' : 's') + ')</div>' : '';
          return pairs.map(function (p) {
            var name = p[0] === '/' ? '/ (home page)' : p[0];
            var entered = p[2] ? ' <span style="color:#9db3c8">· ' + p[2] + ' entered here' + (p[3] ? ' (' + esc(p[3]) + ')' : '') + '</span>' : '';
            var came = p[4] ? ' <span style="color:#9db3c8">· from ' + esc(p[4]) + '</span>' : '';
            var tip = name + ' — ' + p[1] + ' view(s)' + (p[2] ? '; ' + p[2] + ' opened a visit (' + p[3] + ')' : '') + (p[4] ? '; came from: ' + p[4] : '') + (p[1] - p[2] > 0 && !p[4] ? '; the rest came from another DeftBrain page (which one is recorded only since Sep 25)' : '');
            return '<div style="' + LINE + '" title="' + esc(tip) + '">' + esc(name) + ' <b>' + p[1] + '</b>' + entered + came + '</div>';
          }).join('') + tail;
        }
        function toolsList(pairs) {
          if (!pairs || !pairs.length) return '<span style="color:#9db3c8">none</span>';
          return pairs.map(function (p) { return '<div style="' + LINE + '" title="' + esc(p[0]) + '">' + esc(p[0]) + ' <b>' + p[1] + '</b></div>'; }).join('');
        }
        function detailHtml(d) {
          // width:0;min-width:100% keeps the unwrapped lines from widening the
          // table — the block takes the table's width instead of setting it.
          return '<div style="width:0;min-width:100%;display:flex;gap:24px;background:#1a2e44;color:#fff;border-radius:8px;padding:12px 16px;box-sizing:border-box">' +
            '<div style="flex:3;min-width:0"><div style="font-size:11px;color:#9db3c8;margin-bottom:4px">PAGES VISITED</div><div style="font-size:12.5px">' + pagesList(d.pages, d.pagesMore) + '</div></div>' +
            '<div style="flex:1;min-width:0"><div style="font-size:11px;color:#9db3c8;margin-bottom:4px">TOOLS RUN</div><div style="font-size:12.5px">' + toolsList(d.tools) + '</div></div>' +
          '</div>';
        }
        function closeRow(btn) {
          var tr = btn.closest('tr');
          var next = tr.nextElementSibling;
          if (next && next.classList.contains('ledger-detail-row')) next.remove();
          btn.setAttribute('aria-expanded', 'false');
          btn.querySelector('.ledger-caret').textContent = '\u25B8';
        }
        document.getElementById('ledgerTables').addEventListener('click', function (e) {
          var btn = e.target.closest('.ledger-open');
          if (!btn) return;
          if (btn.getAttribute('aria-expanded') === 'true') { closeRow(btn); return; }
          var d = window.__ledgerDetail[btn.getAttribute('data-row')];
          if (!d) return;
          var tr = btn.closest('tr');
          var row = document.createElement('tr');
          row.className = 'ledger-detail-row';
          row.innerHTML = '<td colspan="' + tr.children.length + '" style="padding:4px 6px 10px">' + detailHtml(d) + '</td>';
          tr.parentNode.insertBefore(row, tr.nextSibling);
          btn.setAttribute('aria-expanded', 'true');
          btn.querySelector('.ledger-caret').textContent = '\u25BE';
        });
        // Esc, or a click anywhere outside the open day and its detail, closes
        // it. The report runs in the dashboard's same-origin iframe, so the
        // dashboard's own keys and clicks are listened to as well — otherwise
        // Esc only works while the report has focus.
        function closeAll() { document.querySelectorAll('.ledger-open[aria-expanded="true"]').forEach(closeRow); }
        function onKey(e) { if (e.key === 'Escape') closeAll(); }
        document.addEventListener('keydown', onKey);
        document.addEventListener('click', function (e) {
          if (e.target.closest && e.target.closest('.ledger-open, .ledger-detail-row')) return;
          closeAll();
        });
        try {
          if (window.parent && window.parent !== window) {
            window.parent.document.addEventListener('keydown', onKey);
            window.parent.document.addEventListener('click', closeAll);
            // A reloaded report must not leave its listeners on the dashboard.
            window.addEventListener('pagehide', function () {
              window.parent.document.removeEventListener('keydown', onKey);
              window.parent.document.removeEventListener('click', closeAll);
            });
          }
        } catch (err) { /* not same-origin: the report's own listeners still work */ }
      })();
    </script>
    <h2 class="sec">2 · Needs attention</h2>
    <h2>Recurring failures</h2>
    <p>Failures with the same message and kind, grouped by tool in the selected date range.</p>
    <table><tr><th>tool</th><th>kind</th><th>count</th><th>message</th></tr>${recurringErrorRows || '<tr><td colspan="4">No recurring failures recorded in this range.</td></tr>'}</table>
    <h2>Rate limits <span style="font-weight:400;font-size:12px;color:#888">— resets on deploy (limits live in memory); visitors = first refusal per visitor per day, no IPs kept</span></h2>
    <p>${rlSummary}</p>
    <table><tr><th>endpoint</th><th>tier</th><th>per-minute refusals</th><th>daily refusals</th><th>visitors</th><th>on partner network</th><th>near misses (80% of day)</th></tr>${rlRows || '<tr><td colspan="7" style="color:#888">No refusals or near misses in this range.</td></tr>'}</table>
    <h2>Recent errors <span style="font-weight:400;font-size:12px;color:#888">(last 10, any date)</span></h2>
    <table><tr><th>when</th><th>tool</th><th>kind</th><th>message</th></tr>${errorRows || '<tr><td colspan=4 style="color:#888">No errors recorded.</td></tr>'}</table>
    <h2>Tool ideas${ideas.length ? ` (${ideas.length})` : ''}</h2>
    <table><tr><th>problem</th><th>source</th><th>query</th><th>date</th><th></th></tr>${ideaRows || '<tr><td colspan=5 style="color:#888">None yet.</td></tr>'}</table>
    <script>
      // Dismiss a tool idea: the report runs in the dashboard's same-origin
      // iframe, so it borrows the key the dashboard already holds and asks it
      // to reload once the dismissal is recorded.
      document.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('.idea-dismiss');
        if (!b) return;
        var keyEl = window.parent && window.parent.document.getElementById('key');
        var key = keyEl ? keyEl.value.trim() : '';
        if (!key) { alert('Enter the metrics key in the dashboard first.'); return; }
        b.disabled = true; b.textContent = 'Dismissing…';
        fetch('/api/metrics/ideas/dismiss', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-metrics-key': key }, body: JSON.stringify({ at: b.getAttribute('data-at') }) })
          .then(function (r) { if (!r.ok) throw new Error(r.status); var row = b.closest('tr'); if (row) row.remove(); })
          .catch(function () { b.disabled = false; b.textContent = 'Dismiss'; alert('Could not dismiss — try again.'); });
      });
    </script>
    <h2>Recent feedback</h2>
    <table><tr><th>tool</th><th></th><th>comment</th><th>date</th></tr>${fbRows || '<tr><td colspan=4 style="color:#888">None yet.</td></tr>'}</table>

    <h2 class="sec">3 · What people do</h2>
    <h2>How far down the home page people get</h2>
    <p style="font-size:11px;color:#888;margin:0 0 6px">Each section reports once per page load, the first time any part of it appears on screen. Rows are in page order, so the fall between them is where attention stops; the amber drop is shown only where the row above has enough views to mean anything. Percentages are of the ${homeViews} home page view(s) <strong>since the markers went live</strong>${currentLayout ? ` for the current layout (<code>${escH(currentLayout)}</code>)` : ''}${homeViewsBefore > 0 ? ` — the other ${homeViewsBefore} home view(s) in this range predate it and cannot report` : ''}.</p>
    <table>${secRows || '<tr><td style="color:#888">No data yet \u2014 section markers went live 2026-08-07, so anything before that reports nothing. This is MISSING DATA, not zero reach.</td></tr>'}</table>
    <h2>Tools <span style="font-weight:400;font-size:12px;color:#888">— tools somebody ran</span></h2>
    ${slowTools.length ? `<p style="color:#b91c1c;font-size:13px;margin:4px 0 8px">⏱ Slow for visitors (slowest 10% over ${SLOW_WARN_S}s; Safari gives up near 60s): ${slowTools.map(([t, sec, n]) => `<b>${escH(t)}</b> ${sec}s (${n} run${n === 1 ? '' : 's'})`).join(' · ')}</p>` : ''}
    <p>Session conversion uses the date of the first tool view and counts the first run from that tab. First-visible timing is measured on instrumented result regions and includes any wait before the result comes into view. Total time measures response completion.</p>
    <table><tr><th>tool</th><th title="Page loads. Each page opened counts once, so one visit can have several.">views</th><th>runs</th><th>runs per view</th><th>sessions that ran</th><th>delivered</th><th>server err</th><th title="The browser never got a reply: the visitor closed or left the page mid-request, or lost connection">left early</th><th title="Replaced by a newer run (the visitor asked again before the answer came) or stopped by a reset. Counted since Nov 27, 2026.">cancelled</th><th>render err</th><th>thin</th><th>avg to visible result</th><th>avg total time</th><th title="90th percentile of visitor-measured time (the slowest run when fewer than 10). Red above 45s — Safari gives up at about 60s.">slowest 10%</th><th>took it</th><th>helpful</th></tr>${toolRows || '<tr><td colspan=16 style="color:#888">No data yet.</td></tr>'}</table>
    ${viewedOnly.length ? `<details class="fold"><summary>${viewedOnly.length} more tool${viewedOnly.length === 1 ? '' : 's'} viewed but not run</summary><table><tr><th>tool</th><th title="Page loads. Each page opened counts once, so one visit can have several.">views</th><th>runs</th><th>runs per view</th><th>sessions that ran</th><th>delivered</th><th>server err</th><th>left early</th><th>cancelled</th><th>render err</th><th>thin</th><th>avg to visible result</th><th>avg total time</th><th title="90th percentile of visitor-measured time (the slowest run when fewer than 10). Red above 45s — Safari gives up at about 60s.">slowest 10%</th><th>took it</th><th>helpful</th></tr>${viewedOnlyRows}</table></details>` : ''}
    <h2>Second tool visited</h2>
    <p style="font-size:11px;color:#888;margin:0 0 6px">Of the people whose first tool of the session was X, which tool did they open next. One pair per session, counted on the first hop only — this answers what a tool leads to, not the whole path. Sessions that never opened a second tool are not counted, so "moved on" is the share that did.</p>
    <table><tr><th>first tool</th><th>moved on</th><th>of views</th><th>went to</th></tr>${nextRows || '<tr><td colspan="4" style="color:#888">No data yet \u2014 pairing went live 2026-08-15, so anything before that reports nothing. This is MISSING DATA, not zero crossover.</td></tr>'}</table>
    <h2>Guide → tool crossover</h2>
    <p>${runsFromGuides} of ${runs.length} tool runs (${pct(runsFromGuides, runs.length)}) came from sessions that read a guide first.${guideBeaconLive ? '' : ' <span style="color:#b45309">Guide pages only began reporting on 2026-08-02 — before that this could only ever read 0.</span>'}</p>
    <h3>Clicks from a guide to its linked tool</h3>
    <p>${guideToolClicks.length} clicks on the main tool link. Views and clicks count repeats. Starts and visible results count once per browser tab for each guide and tool. Events are counted when they happen, and visible results require an instrumented result region.</p>
    <table><tr><th>guide</th><th>linked tool</th><th>guide views</th><th>clicks</th><th>sessions started</th><th>sessions with visible result</th></tr>${guideClickRows || '<tr><td colspan="6">No guide handoff data recorded in this range.</td></tr>'}</table>

    <h2 class="sec">4 · How people find DeftBrain ${rangeSpan}</h2>
    <h2>Engagement by source</h2>
    <p>Open a source to see landing pages and tools opened. Landing-page milestones use the first interaction, run, and response received in a browser-tab session. They are counted when they happen, so they can fall in a later date range than the entrance. Older visits have limited milestone coverage.</p>
    <p>Direct traffic has no recorded referrer or source tag.</p>
    ${srcRows || '<p>No source activity recorded in this range.</p>'}
    <h2>Pricing page by organization</h2>
    <p style="font-size:11px;color:#888;margin:0 0 6px">Pricing views (the Pricing section of /organizations), by the organization each access code belongs to (codes: PRICING_ACCESS_CODES on Railway; make one with <code>node scripts/pricing-code.js "Name"</code>). ${pricingFailed} wrong-code attempt${pricingFailed === 1 ? '' : 's'} in this range.</p>
    <table><tr><th>organization</th><th>views in range</th><th>all time</th><th>last viewed</th></tr>${pricingRows || '<tr><td colspan="4" style="color:#888">No pricing views yet.</td></tr>'}</table>
    <h2>Page not found (404)</h2>
    <p>Missing-page screens someone clicked, tapped or typed on; screens nobody touched are left out as likely bots. Entrances are those that started a visit. Earlier ranges may predate this tracking.</p>
    <table><tr><th>requested path</th><th>source</th><th>previous site page</th><th>views</th><th>entrances</th><th>last viewed</th></tr>
    ${missingRows || '<tr><td colspan="6">No missing-page events recorded in this range.</td></tr>'}</table>
    ${burstRows ? `<details class="fold"><summary>Bursts of 404 entrances</summary>
      <p>Three or more distinct paths from the same source within one minute. A burst can contain visits from multiple browsers.</p>
      <table><tr><th>first seen</th><th>source</th><th>entrances</th><th>paths</th></tr>${burstRows}</table></details>` : ''}
    <h2>Guides <span style="font-weight:400;font-size:12px;color:#888">— ${GUIDE_TOTAL} pages; ${GUIDE_INDEXABLE === GUIDE_TOTAL ? 'all indexable' : `${GUIDE_INDEXABLE} indexable, the rest live but noindexed`}</span></h2>
    <p style="font-size:11px;color:#888;margin:0 0 6px">Guide pages are static HTML and began reporting on 2026-08-02; earlier windows show nothing regardless of real traffic.</p>
    <h3 style="font-size:14px;margin:12px 0 4px">By category</h3>
    <table>${guideCatRows || '<tr><td style="color:#888">No guide views in this window.</td></tr>'}</table>
    <h3 style="font-size:14px;margin:16px 0 4px">Most-read guides</h3>
    <table>${guideTopRows || '<tr><td style="color:#888">No guide views in this window.</td></tr>'}</table>
    <h2>Locations (sessions)</h2>
    <p style="font-size:11px;color:#888;margin:0 0 6px">Derived from IP at write time (offline lookup, no third-party call); the IP itself is discarded, never stored. ${locKnown}/${sessions.length} sessions resolved. ${interactAttributable
      ? '&ldquo;Interactive&rdquo; = sessions that produced a real gesture; a country with sessions but none of them, or a browser language that does not match the country, is very likely proxy traffic rather than readers.'
      : `Interaction is not yet attributable to a country: ${interactUnattributed} interactive session${interactUnattributed === 1 ? '' : 's'} in this window predate the 2026-08-01 change that records location on the interact beacon. The headline &ldquo;interactive&rdquo; count is unaffected. This column will populate as new sessions arrive.`}</p>
    <table>${locRows || '<tr><td style="color:#888">No data yet.</td></tr>'}</table>
    <h2>Languages (sessions)</h2><table>${langRows || '<tr><td style="color:#888">No data yet.</td></tr>'}</table>
    <h2>Devices (sessions) ${rangeSpan} <span style="font-weight:400;font-size:12px;color:#888">— ${deviceKnown}/${sessions.length} sessions resolved</span></h2>
    <p style="font-size:11px;color:#888;margin:0 0 6px">Derived from the User-Agent header at write time, same as Location — the header itself is never stored, only these three labels. Sessions recorded before this shipped (2026-09-08) carry none, so a low resolved count against an older range is missing data, not a real drop.</p>
    <div style="display:flex;gap:16px;flex-wrap:wrap">
      <div style="flex:1;min-width:220px"><h3 style="font-size:13px;margin:0 0 4px">Device</h3><table>${deviceRows || '<tr><td style="color:#888">No data yet.</td></tr>'}</table></div>
      <div style="flex:1;min-width:220px"><h3 style="font-size:13px;margin:0 0 4px">OS</h3><table>${osRows || '<tr><td style="color:#888">No data yet.</td></tr>'}</table></div>
      <div style="flex:1;min-width:220px"><h3 style="font-size:13px;margin:0 0 4px">Browser</h3><table>${browserRows || '<tr><td style="color:#888">No data yet.</td></tr>'}</table></div>
    </div>
    <h2>Load times (real visitors)</h2>
    <p style="font-size:11px;color:#888;margin:0 0 6px">Measured in visitors' browsers, once per page load (recorded since 2026-11-16). Small counts swing widely.</p>
    <details class="fold" open><summary>Key</summary>
      <table><tr><th>metric</th><th>what it measures</th><th>Google's &ldquo;good&rdquo; line</th></tr>${vitalKey}</table>
      <p style="font-size:11px;color:#555;margin:4px 0 0"><b>p75</b>: 3 in 4 page loads were this fast or faster; it is the number Google judges. <b style="color:#1a7f37">Green</b> = within the good line, <b style="color:#b42318">red</b> = over it. <b>median</b>: half were faster. <b>n</b>: page loads measured. <b>page</b>: home, tool, guide or other.</p>
    </details>
    <table><tr><th>metric</th><th>device</th><th>page</th><th>p75</th><th>median</th><th>n</th></tr>${vitalRows || '<tr><td colspan=6 style="color:#888">No data yet.</td></tr>'}</table>
    <h2 class="sec">5 · Do they come back ${rangeSpan}</h2>
    <h2>Return visitors <span style="font-weight:400;font-size:12px;color:#888">— a "return" is this browser (localStorage), not a verified unique person; no cross-device or persistent ID is used</span></h2>
    <p>${returningSessions.length} of ${sessions.length} sessions (${pct(returningSessions.length, sessions.length)}) were returning.</p>
    <details class="fold" open><summary>Where returning browsers landed</summary>
      <table><tr><th>landing page</th><th>returning sessions</th></tr>
      ${returnLandingRows || '<tr><td colspan="2">No returning entrances recorded in this range.</td></tr>'}</table>
    </details>
    <details class="fold" open><summary>Tools and guides revisited</summary>
      <p>A revisit means this browser opened the page in an earlier tab session. Each action counts once per page per tab and is counted on the day it happened. The browser remembers up to 200 pages from visits made after tracking began. Visible results require an instrumented result region.</p>
      <table><tr><th>page</th><th>revisit sessions</th><th>ran tool</th><th>result came into view</th><th>clicked guide tool link</th></tr>
      ${revisitRows || '<tr><td colspan="5">No page revisits recorded in this range.</td></tr>'}</table>
    </details>
    <table><tr><th>recency</th><th title="One visit: a browser tab from its first DeftBrain page until it closes. A new tab or a later visit is a new session.">sessions</th></tr>${Object.entries(buckets).sort((a, b) => b[1] - a[1]).map(([b, n]) => `<tr><td>${escH(b)}</td><td>${n}</td></tr>`).join('') || '<tr><td colspan=2 style="color:#888">No data yet.</td></tr>'}</table>
    <h2>Retention trend <span style="font-weight:400;font-size:12px;color:#888">— last ${retentionWeeks.length} Mon–Sun week(s), newest first, independent of the range picker</span></h2>
    <p style="font-size:11px;color:#888;margin:0 0 6px"><b>This is an approximation, not true cohort retention.</b> It plots the share of each week's sessions that self-reported (via the browser's own localStorage timestamp) as having first visited within the last 7 days — a proxy for "people are coming back within a week," not "of last week's specific visitors, how many came back," which this anonymous, no-persistent-ID design cannot answer. A real cohort number would need a stable (even if anonymous/hashed) per-browser identifier, which nothing here sends today by design.</p>
    <table><tr><th>week of</th><th title="One visit: a browser tab from its first DeftBrain page until it closes. A new tab or a later visit is a new session.">sessions</th><th>% reporting a return within 7 days</th></tr>${retentionWeeks.length ? [...retentionWeeks].reverse().map(w => `<tr><td>${escH(w.key)}</td><td>${w.sessions}</td><td style="width:50%"><div style="display:flex;align-items:center;gap:8px"><div style="background:#165b9a;height:12px;width:${w.rate}%;max-width:100%;border-radius:2px"></div><span>${w.rate}%</span></div></td></tr>`).join('') : '<tr><td colspan=3 style="color:#888">No data yet.</td></tr>'}</table>
    <h2 class="sec">6 · What it costs</h2>
    <h2>LLM usage by route <span style="font-weight:400;font-size:12px;color:#888">(last 7 days, independent of the range picker above)</span></h2>
    <p style="font-size:11px;color:#888;margin:0 0 6px">One row per backend route, one record per model call (lib/claude.js writes them; a request to a fan-out tool is several calls). <b>in</b> is uncached input; <b>cache read/write</b> are the prompt-cache columns; <b>$</b> is an <b>estimate</b> from the price table in lib/models.js — reconcile against the Anthropic console, and an asterisk means some calls used a model the table doesn't price. <b>$/req</b> divides by tool_run events for the matching tool. Records only exist since this was deployed; before that, the only trace is the <code>cache:</code> line in the deploy log. <span style="color:#b45309">(N test)</span> next to a call count is the subset made directly against the API (curl, a script, an audit-session verification step) rather than through the site — still counted in every number here, just labeled so it doesn't read as real visitor demand for a tool nobody actually opened.</p>
    <table><tr><th>route</th><th>calls</th><th>requests</th><th title="average seconds per model call (server timing)">avg call</th><th title="slowest single model call">longest</th><th>in</th><th>cache read</th><th>cache write</th><th>out</th><th>$</th><th>$/req</th><th>models</th></tr>${usageRowsHtml || '<tr><td colspan=12 style="color:#888">No model calls recorded in this range.</td></tr>'}${usageTotalHtml}</table>
    <h2>Model cost by partner <span style="font-weight:400;font-size:12px;color:#888">(last 7 days; internal, never in partner reports)</span></h2>
    <table><tr><th>partner</th><th>calls</th><th>$</th></tr>${partnerCostHtml || '<tr><td colspan=3 style="color:#888">No partner-attributed model calls in the last 7 days.</td></tr>'}</table>
    <details class="fold"><summary>Prompt-cache viability — would caching save money?</summary>
    <h2>Prompt-cache viability — 5-minute vs. 1-hour TTL</h2>
    <p style="font-size:12px;margin:0 0 6px">Caching is <b>off unless a route is listed in <code>PROMPT_CACHE_ROUTES</code></b> (Railway variable; comma-separated route slugs, <code>*</code> = all). Currently on for: <b>${escH(process.env.PROMPT_CACHE_ROUTES || 'none')}</b>. Add a tool only if it stays above the ~22% break-even below.</p>
    <p style="font-size:11px;color:#888;margin:0 0 6px">A cache write costs 1.25x a normal token at the 5-minute tier, ~2x at the 1-hour tier; a hit costs 0.1x either way. This counts a run as a would-be hit when the same tool ran again within the TTL. It is the <b>optimistic</b> figure: the real cache key also includes language, locale and currency, which 27 routes build into the system string, so production would fragment further — treat these as an upper bound on what switching could achieve, not a guarantee.</p>
    <div style="display:flex;gap:16px;flex-wrap:wrap">
      <div style="flex:1;min-width:280px">
        <p style="font-size:13px;margin:0 0 6px"><b>5 min:</b> <b>${cache5.wouldHit} of ${cache5.runs} runs</b> (${cache5.rate}%) would have hit. ${escH(cache5.verdict)}</p>
        <table><tr><th>tool</th><th>runs</th><th>would hit</th><th>rate</th></tr>${cache5.table || '<tr><td colspan="4" style="color:#888">No tool has run twice yet in this range.</td></tr>'}</table>
      </div>
      <div style="flex:1;min-width:280px">
        <p style="font-size:13px;margin:0 0 6px"><b>1 hour (hypothetical):</b> <b>${cache60.wouldHit} of ${cache60.runs} runs</b> (${cache60.rate}%) would have hit. ${escH(cache60.verdict)}</p>
        <table><tr><th>tool</th><th>runs</th><th>would hit</th><th>rate</th></tr>${cache60.table || '<tr><td colspan="4" style="color:#888">No tool has run twice yet in this range.</td></tr>'}</table>
      </div>
    </div>
    </details>
    <h2 class="sec">7 · History</h2>
    <details class="fold" open><summary>Daily trend chart</summary>
    <h2>Daily trend <span style="font-weight:400;font-size:12px;color:#888">(last 14 complete days, independent of the range picker)</span></h2>${historyDays.length ? lineChart(historyDays) : '<p style="color:#888">No completed days with recorded history yet.</p>'}
    </details>
    <details class="fold"><summary>Diagnostics — data store, bot filters, testing without being counted</summary>
    <p style="font-size:11px;color:${sinkStatus.ok ? '#888' : '#b91c1c'};margin:2px 0 0">sink: <code>${escH(LOG_FILE)}</code> · ${escH(sinkStatus.detail)}</p>
    <p style="font-size:11px;color:#888;margin:2px 0 0">likely bots left out of every count above: ${Math.max(0, allVisits - sessions.length)} of ${allVisits} visits in this range never clicked, typed, scrolled or stayed 15 seconds. Not separable: tool &ldquo;sessions that ran&rdquo; denominators, second-tool hops and load times, which carry no human flag.</p>
    <p style="font-size:11px;color:#888;margin:2px 0 0">filters: bot user-agents + ${DC_RANGE_COUNT.toLocaleString()} cloud/datacenter IP ranges (AWS/GCP/Oracle/DO) excluded at write time · self-exclusion: ${EXCLUDED_IPS.length ? `${EXCLUDED_IPS.length} IP(s)` : 'none set (METRICS_EXCLUDE_IPS)'}</p>
    <p style="font-size:11px;color:#888;margin:2px 0 0">Testing the live site? Open it once with <code>?operator=1</code> in every browser and device you test from — that flag lives in the browser, so it holds when your IP does not (cellular, another network, Private Relay). <code>?operator=0</code> undoes it.</p>
    </details>
    </body></html>`);
  } catch (err) {
    console.error('metrics report failed:', err.message);
    return res.status(500).send('Report generation failed.');
  }
});

// GET /api/metrics/whoami — diagnostic: what IP does the server see for THIS
// request, and would this visit be counted or excluded? Use it to debug why
// self-exclusion isn't catching your own traffic (trust-proxy hop count, IPv6
// vs IPv4 / ::ffff-mapped form, stale IP, or unset METRICS_EXCLUDE_IPS). Does
// NOT reveal the excluded IPs themselves — only whether YOUR req.ip matches.
// GET /api/metrics/partner-report?partner=<id>&from=YYYY-MM&to=YYYY-MM[&format=json]
// or &fromDay=YYYY-MM-DD&toDay=YYYY-MM-DD for a pilot's midpoint/final report.
// One partner's usage, totals only, small groups hidden (lib/partnerReport).
// Same header key as the main report; a wrong key or unknown partner is a 404.
router.get('/metrics/partner-report', rateLimit(METRIC_LIMITS, 'metrics-partner:'), (req, res) => {
  if (!keyMatches(req.get('x-metrics-key'), process.env.METRICS_KEY)) return res.status(404).end();
  const id = String(req.query.partner || '');
  const partnerRec = resolvePartner(id);
  if (!partnerRec) return res.status(404).end();
  const month = v => (typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : undefined);
  const day = v => (typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v) ? v : undefined);
  const report = buildPartnerReport(readMetrics(), id, { partner: partnerRec, from: month(req.query.from), to: month(req.query.to), fromDay: day(req.query.fromDay), toDay: day(req.query.toDay), categoryOf: topicOf });
  if (req.query.format === 'json') return res.json(report);
  const toolTitles = Object.fromEntries(TOOL_CATALOG.map(t => [t.id, t.title]));
  res.set('Cache-Control', 'no-store').type('html').send(renderPartnerReportHTML(report, { toolTitles }));
});

// POST /api/partner-report { partner?, code?, month? ("2026-10", a finished month; default the last one)}
// — the same report, opened by the partner itself (partner perk, owner
// 2026-11-27): signed in to its Admin (session cookie, owner 2026-11-30), or
// with its report code (backend/data/report-codes.json, hashed with
// PRICING_CODE_SECRET; scripts/report-code.js).
const PARTNER_REPORT_LIMITS = { perMinute: 5, perDay: 30 };
router.post('/partner-report', rateLimit(PARTNER_REPORT_LIMITS, 'partner-report:'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const body = req.body || {};
  let id = null;
  try {
    const s = body.partner ? await partnerAdmin.sessionOf(req) : null;
    if (partnerAdmin.covers(s, String(body.partner))) id = String(body.partner);
  } catch (_) { /* no database: the code still works */ }
  if (!id) {
    const secret = process.env.PRICING_CODE_SECRET;
    let entries = [];
    try { entries = JSON.parse(fs.readFileSync(REPORT_FILE, 'utf8')).codes || []; } catch (_) { /* none */ }
    if (!body.code && body.partner) return res.status(401).json({ error: 'signed_out' });
    if (!secret || !entries.length) return res.status(503).json({ error: 'not_configured' });
    const match = findEntry(String(body.code || ''), secret, entries);
    id = match && match.partner;
  }
  let partnerRec = id ? resolvePartner(id) : null;
  if (!partnerRec) {
    logMetric('partner_report_access', { ok: false });
    return res.status(401).json({ error: 'wrong_code' });
  }
  // Self-serve reports cover one finished calendar month: fixed windows that
  // never overlap, so two reports can't be subtracted to reveal a hidden count.
  const range = monthRange(body.month || lastMonth());
  if (!range) return res.status(400).json({ error: 'bad_month' });
  logMetric('partner_report_access', { ok: true, partner: id });
  // The tools the organization chose on its own page, if it changed them.
  // What the organization changed on its own page: tools, and the header and footer its funder page shows.
  try {
    const own = (await partnerContent.readAll(id, { publicOnly: true }))['partner-page'];
    if (own) partnerRec = partnerContent.applyOwnPage(partnerRec, own);
  } catch (_) { /* defaults */ }
  const report = buildPartnerReport(readMetrics(), id, { partner: partnerRec, from: range.from, to: range.to, categoryOf: topicOf });
  const toolTitles = Object.fromEntries(TOOL_CATALOG.map(t => [t.id, t.title]));
  res.json({ name: report.name, from: report.from, to: report.to, report, html: renderPartnerReportHTML(report, { toolTitles }), funderHtml: renderFunderSummaryHTML(report) });
});

// Owner: organization admins and their edits (x-metrics-key header, like every
// /api/metrics route). GET lists admins; POST { action: add | remove | reset,
// partner, email } adds one, removes one, or clears a lost authenticator app.
router.get('/metrics/partner-admins', rateLimit(METRIC_LIMITS, 'metrics-padmins:'), async (req, res) => {
  if (!keyMatches(req.get('x-metrics-key'), process.env.METRICS_KEY)) return res.status(404).end();
  try { return res.json({ admins: await partnerAdmin.listAdmins(req.query.partner ? String(req.query.partner) : null) }); }
  catch (err) { return res.status(err.code === 'NO_DB' ? 503 : 500).json({ error: err.message }); }
});
router.post('/metrics/partner-admins', rateLimit(METRIC_LIMITS, 'metrics-padmins:'), async (req, res) => {
  if (!keyMatches(req.get('x-metrics-key'), process.env.METRICS_KEY)) return res.status(404).end();
  const { action, partner, email } = req.body || {};
  const p = resolvePartner(String(partner || ''));
  if (!p || !partnerAdmin.EMAIL_RE.test(partnerAdmin.normEmail(email))) return res.status(400).json({ error: 'partner and email' });
  try {
    if (action === 'add') await partnerAdmin.addAdmin(p.id, email);
    else if (action === 'remove') await partnerAdmin.removeAdmin(p.id, email);
    else if (action === 'reset') await partnerAdmin.resetAppCode(p.id, email);
    else return res.status(400).json({ error: 'action' });
    return res.json({ ok: true, admins: await partnerAdmin.listAdmins(p.id) });
  } catch (err) { return res.status(err.code === 'NO_DB' ? 503 : 500).json({ error: err.message }); }
});
// GET ?partner=&item= → versions, newest first; POST { partner, item, version } puts one back.
router.get('/metrics/partner-content/history', rateLimit(METRIC_LIMITS, 'metrics-pcontent:'), async (req, res) => {
  if (!keyMatches(req.get('x-metrics-key'), process.env.METRICS_KEY)) return res.status(404).end();
  try { return res.json({ versions: await partnerContent.history(String(req.query.partner || ''), String(req.query.item || '')) }); }
  catch (err) { return res.status(err.code === 'NO_DB' ? 503 : 500).json({ error: err.message }); }
});
router.post('/metrics/partner-content/restore', rateLimit(METRIC_LIMITS, 'metrics-pcontent:'), async (req, res) => {
  if (!keyMatches(req.get('x-metrics-key'), process.env.METRICS_KEY)) return res.status(404).end();
  const { partner, item, version } = req.body || {};
  try {
    const v = await partnerContent.restore(String(partner || ''), String(item || ''), Number(version), 'owner');
    return v ? res.json({ ok: true, version: v }) : res.status(404).json({ error: 'no such version' });
  } catch (err) { return res.status(err.code === 'NO_DB' ? 503 : 500).json({ error: err.message }); }
});

// GET /api/partner-report/sample?partner=<id>[&view=funder] — a full report
// from fictional usage, only for sample partners (partners.json sample: true),
// so prospects see what they would get. No code needed; nothing real in it.
router.get('/partner-report/sample', rateLimit(METRIC_LIMITS, 'partner-sample:'), (req, res) => {
  try {
    const id = String(req.query.partner || '');
    const partnerRec = resolvePartner(id);
    if (!partnerRec || !partnerRec.sample) return res.status(404).end();
    // A member's sample is cut from its consortium's, so the two agree.
    const owner = partnerRec.parentId ? resolvePartner(partnerRec.parentId) : partnerRec;
    const { events, from, to } = sampleEvents(owner);
    // The pilot dates span the six fictional months; the summary shows the last three (owner, 2026-12-03).
    const [ty, tm] = to.split('-').map(Number);
    const from3 = new Date(Date.UTC(ty, tm - 3, 1)).toISOString().slice(0, 7);
    const report = buildPartnerReport(events, id, { partner: { ...partnerRec, ...sampleTerms(from) }, from: from3 < from ? from : from3, to, categoryOf: topicOf });
    if (req.query.format === 'json') return res.set('Cache-Control', 'public, max-age=3600').json(report);
    const toolTitles = Object.fromEntries(TOOL_CATALOG.map(t => [t.id, t.title]));
    const html = req.query.view === 'funder' ? renderFunderSummaryHTML(report) : renderPartnerReportHTML(report, { toolTitles });
    res.set('Cache-Control', 'public, max-age=3600').set('X-Robots-Tag', 'noindex').type('html').send(markSample(html));
  } catch (err) {
    console.error('partner-report sample:', err.message);
    res.status(500).end();
  }
});

router.get('/metrics/whoami', rateLimit(METRIC_LIMITS, 'metrics-whoami:'), (req, res) => {
  const KEY = process.env.METRICS_KEY;
  if (!keyMatches(req.get('x-metrics-key'), KEY)) return res.status(404).end();
  const ua = req.headers['user-agent'] || '';
  const ip = requestIp(req);
  const normalized = stripMapped(ip);
  const botUA = !ua || BOT_UA.test(ua);
  const datacenter = ip ? isDatacenterIp(ip) : false;
  const candidates = candidateIps(req);
  const matched = candidates.find(c => EXCLUDED_IPS_NORM.includes(c)) || null;
  const inExcludeList = !!matched;
  const excluded = botUA || datacenter || inExcludeList;
  res.json({
    req_ip: ip,
    normalized_ip: normalized,
    is_ipv6: !!(ip && ip.includes(':') && !ip.startsWith('::ffff:')),
    x_forwarded_for: req.headers['x-forwarded-for'] || null,
    trust_proxy_setting: req.app.get('trust proxy'),
    candidate_ips: candidates, // every hop we match the exclude list against
    matched_exclude_ip: matched, // which candidate matched, if any
    would_be_counted: !excluded,
    reason: botUA ? 'EXCLUDED: bot user-agent'
      : datacenter ? 'EXCLUDED: datacenter IP'
      : inExcludeList ? `EXCLUDED: ${matched} matches METRICS_EXCLUDE_IPS`
      : 'COUNTED: no IP in the forwarded chain matches METRICS_EXCLUDE_IPS — this visit is being logged',
    exclude_list_size: EXCLUDED_IPS.length,
  });
});

// POST /api/metrics/reset?key=<METRICS_KEY>
// Archives the current sink (rename with a date stamp) and starts a fresh one —
// nothing is deleted; the archive stays on the volume for recovery. Added when
// the first two weeks of data were mostly self-traffic (pre-METRICS_EXCLUDE_IPS)
// and a clean baseline was wanted for real-traffic measurement.
router.post('/metrics/reset', rateLimit(METRIC_LIMITS, 'metrics-reset:'), (req, res) => {
  const KEY = process.env.METRICS_KEY;
  if (!keyMatches(req.get('x-metrics-key'), KEY)) return res.status(404).end();
  try {
    if (!fs.existsSync(LOG_FILE)) {
      return res.json({ ok: true, archived: null, note: 'sink was already empty' });
    }
    const stamp = new Date().toISOString().slice(0, 10);
    let archive = `${LOG_FILE}.archived-${stamp}`;
    let n = 1;
    while (fs.existsSync(archive)) archive = `${LOG_FILE}.archived-${stamp}.${n++}`;
    fs.renameSync(LOG_FILE, archive);
    res.json({ ok: true, archived: archive });
  } catch (err) {
    console.error('[metrics-reset]', err);
    res.status(500).json({ error: 'Reset failed: ' + err.message });
  }
});

// POST /api/metrics/ideas/dismiss — hide one tool idea from the report
// (2026-10-04). Key-gated like the report; append-only, like every record.
router.post('/metrics/ideas/dismiss', rateLimit(METRIC_LIMITS, 'metrics-dismiss:'), (req, res) => {
  const KEY = process.env.METRICS_KEY;
  if (!keyMatches(req.get('x-metrics-key'), KEY)) return res.status(404).end();
  const at = String((req.body && req.body.at) || '').slice(0, 40);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(at)) return res.status(400).json({ error: 'Which idea? (its timestamp)' });
  logMetric('idea_dismiss', { ref: at });
  return res.json({ ok: true });
});

module.exports = router;
