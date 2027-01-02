// Lightweight, owned, privacy-clean usage beacons.
// No cookies, no third party, no PII — just funnel signal so we can see whether
// real people open a tool, run it, and finish. Fire-and-forget: analytics must
// NEVER throw into or slow down the app.

import { recordPageRevisit } from './returnVisit';

const ENDPOINT = '/api/events';

// Resolve this session's source label. An explicit `?utm_source=` or `?ref=`
// query param wins — it survives referrers stripped by Slack/email/in-app
// browsers (Instagram, TikTok, LinkedIn) — else fall back to the referring
// hostname, else undefined ("direct"). Only read on the landing page of a new
// session; navigating further without params keeps the original source.
function resolveSource() {
  try {
    const params = new URLSearchParams(window.location.search);
    const explicit = (params.get('utm_source') || params.get('ref') || '').trim();
    if (explicit) return explicit.slice(0, 60);
  } catch (_) {}
  try {
    if (document.referrer && !document.referrer.includes(window.location.hostname)) {
      return (new URL(document.referrer)).hostname;
    }
  } catch (_) {}
  return undefined;
}

// Anonymous context: no identifier ever leaves the browser. The client alone
// knows whether it has been here before (localStorage timestamp) and reports
// only a boolean + a coarse recency bucket. Sessions are a sessionStorage flag.
function visitContext() {
  try {
    const now = Date.now();
    let first = null;
    try { first = parseInt(localStorage.getItem('db-first-seen'), 10) || null; } catch (_) {}
    const returning = !!first;
    if (!first) { try { localStorage.setItem('db-first-seen', String(now)); } catch (_) {} }
    const days = first ? Math.floor((now - first) / 86400000) : 0;
    const bucket = !returning ? 'new' : days <= 7 ? '1-7d' : days <= 30 ? '8-30d' : '30d+';
    let newSession = false;
    try {
      if (!sessionStorage.getItem('db-sess')) {
        sessionStorage.setItem('db-sess', '1');
        if (returning) sessionStorage.setItem('db-returning', '1');
        newSession = true;
      }
    } catch (_) {}
    let ref;
    if (newSession) {
      sessionStorage.setItem('db-landing', window.location.pathname);
      ref = resolveSource();
      if (ref) { try { sessionStorage.setItem('db-ref', ref); } catch (_) {} }
    }
    try { if (window.location.pathname.startsWith('/guides')) sessionStorage.setItem('db-saw-guide', '1'); } catch (_) {}
    return {
      returning,
      bucket,
      newSession,
      ref,
      lang: (navigator.language || '').slice(0, 5) || undefined,
    };
  } catch (_) { return {}; }
}

function sessionContext() {
  const ctx = {};
  try {
    const ref = sessionStorage.getItem('db-ref');
    if (ref) ctx.ref = ref;
    const landing = sessionStorage.getItem('db-landing');
    if (landing) ctx.landing = landing;
    if (sessionStorage.getItem('db-saw-guide')) ctx.sawGuide = true;
  } catch (_) {}
  return ctx;
}

// ── Operator self-exclusion (browser-level, network-independent). ──
// IP-based exclusion (METRICS_EXCLUDE_IPS) silently fails behind WARP/iCloud
// Private Relay: requests egress from rotating Cloudflare IPs, so the
// operator's home IP never appears in any hop. This flag lives in the browser
// instead: visit any page with ?operator=1 once (per browser/profile) and
// every beacon from it no-ops forever; ?operator=0 re-enables.
function operatorFlagFromUrl() {
  try {
    const v = new URLSearchParams(window.location.search).get('operator');
    if (v === '1') localStorage.setItem('db-operator', '1');
    else if (v === '0') localStorage.removeItem('db-operator');
  } catch (_) {}
  try {
    if (isOperator()) {
      console.info('[DeftBrain] operator mode ON — this browser sends no metrics (?operator=0 to undo)');
    }
  } catch (_) {}
}
function isOperator() {
  try { return localStorage.getItem('db-operator') === '1'; } catch (_) { return false; }
}

// Scripted browsers announce themselves: webdriver set, no languages, or a
// zero-size screen. Real visitors never match, so their beacons are dropped
// outright (2026-11-18). Twin of the check in scripts/build-guides.js.
function isAutomated() {
  try {
    return navigator.webdriver === true
      || (Array.isArray(navigator.languages) && navigator.languages.length === 0)
      || !window.screen || window.screen.width === 0 || window.screen.height === 0;
  } catch (_) { return false; }
}

// This browser sends no beacons. Its model calls say so too (callHeaders.js).
export function metricsOff() {
  return isOperator() || isAutomated();
}

function send(payload) {
  if (metricsOff()) return;
  try {
    const body = JSON.stringify({
      ...sessionContext(),
      ...payload,
      path: window.location.pathname,
      ts: Date.now(),
    });
    if (!navigator.sendBeacon || !navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }))) {
      fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => {});
    }
  } catch (_) {
    /* swallow — a broken beacon must never surface to the user */
  }
}

// Ties each crash to its run, so the report never subtracts a crash from an
// answer it did not cost (T19): one run can crash many times, or crash before
// it completes. crashed: this answer came back to a crashed page. lostAnswer:
// an answer already counted was lost.
let runState = 'idle'; // idle | running | completed | crashed
function outcomeProps(event, props) {
  const was = runState;
  if (event === 'tool_run') runState = 'running';
  else if (event === 'tool_complete' && was === 'crashed') return { ...props, crashed: true };
  else if (event === 'tool_complete') runState = 'completed';
  else if (event === 'tool_render_error') {
    runState = 'crashed';
    return { ...props, lostAnswer: was === 'completed' };
  }
  return props;
}

// Track a named funnel event with optional properties.
//   track('tool_run', { tool: 'DoctorVisitTranslator' })
export function track(event, props = {}) {
  let firstInSession;
  if (event === 'tool_run' || event === 'tool_complete') {
    try {
      const key = 'db-first-' + event;
      if (sessionStorage.getItem('db-landing') && !sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        firstInSession = true;
      }
    } catch (_) {}
  }
  send({ event, props: outcomeProps(event, props), firstInSession });
  // After a rate-limit refusal, did this visit still get an answer? One
  // limit_recovered per refusal, on the session's next finished run.
  try {
    if (event === 'tool_error' && props.limitType) sessionStorage.setItem('db-limited', props.limitType);
    else if (event === 'tool_complete' && sessionStorage.getItem('db-limited')) {
      send({ event: 'limit_recovered', props: { tool: props.tool, limitType: sessionStorage.getItem('db-limited') } });
      sessionStorage.removeItem('db-limited');
    }
  } catch (_) {}
  if (event === 'tool_run' && typeof window !== 'undefined') {
    const path = window.location.pathname;
    if (!TOOL_PATH.test(path)) return;
    try {
      const viewedAt = Number(sessionStorage.getItem('db-tool-view:' + path));
      if (viewedAt && oncePerTab('db-tool-run:' + path)) {
        send({ event: 'tool_session_run', props: { viewedAt, revisited: wasRevisited(path) } });
      }
      const guide = sessionStorage.getItem('db-guide-cta:' + path);
      if (guide && oncePerTab('db-guide-start:' + path + ':' + guide)) {
        send({ event: 'guide_tool_start', props: { guide } });
      }
    } catch (_) {}
  }
}

function oncePerTab(key) {
  if (sessionStorage.getItem(key)) return false;
  sessionStorage.setItem(key, '1');
  return true;
}

function wasRevisited(path) {
  try { return sessionStorage.getItem('db-revisit:' + path) === '1' || undefined; } catch (_) { return undefined; }
}

// Use the CTA's own URL tag so attribution survives opening it in a new tab.
// The tag is consumed on arrival and removed from the shareable URL.
function rememberGuideLink() {
  if (!TOOL_PATH.test(window.location.pathname)) return;
  try {
    const url = new URL(window.location.href);
    const guide = url.searchParams.get('from_guide');
    if (!guide || !/^\/guides\/[a-z0-9-]+\/[a-z0-9-]+$/.test(guide)) return;
    sessionStorage.setItem('db-guide-cta:' + url.pathname, guide);
    url.searchParams.delete('from_guide');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  } catch (_) {}
}

const RESULT_REGION = '[data-copy-results]:not(:empty), [data-keybox]:not(:empty), [data-metrics-result]:not(:empty)';
let stopResultTracking;
let latestResultRequest = 0;

// Called at request start. The returned callback arms visibility tracking
// just before the caller can render its first answer. Count only new or
// updated result regions, so a still-visible previous answer isn't sampled.
export function prepareResultTracking(startedAt) {
  stopResultTracking?.();
  const request = ++latestResultRequest;
  const page = lastPageView;
  if (!page || typeof MutationObserver === 'undefined' || typeof IntersectionObserver === 'undefined') return () => {};
  let guide;
  try { guide = sessionStorage.getItem('db-guide-cta:' + page.path); } catch (_) {}
  let armed = false;
  return () => {
    if (armed || request !== latestResultRequest || lastPageView !== page) return;
    armed = true;
    const root = document.querySelector('[data-tool-body]');
    if (!root) return;
    const original = new Set(root.querySelectorAll(RESULT_REGION));
    const visible = new Set();
    const observed = new Set();
    const report = () => {
      if (lastPageView !== page) { stop(); return; }
      if (document.visibilityState === 'hidden' || ![...visible].some(node => node.isConnected)) return;
      stop();
      try {
        const revisited = wasRevisited(page.path) && oncePerTab('db-revisit-result:' + page.path);
        send({ event: 'tool_result_visible', props: { ms: Date.now() - startedAt, revisited } });
      } catch (_) {
        send({ event: 'tool_result_visible', props: { ms: Date.now() - startedAt } });
      }
      try {
        if (guide && oncePerTab('db-guide-result:' + page.path + ':' + guide)) {
          send({ event: 'guide_tool_result', props: { guide } });
        }
      } catch (_) {}
    };
    const intersection = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRatio > 0) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      report();
    }, { threshold: [0, 0.001] });
    const mutations = new MutationObserver(records => {
      for (const node of root.querySelectorAll(RESULT_REGION)) {
        if (observed.has(node)) continue;
        if (!original.has(node) || records.some(record => node.contains(record.target))) {
          observed.add(node);
          intersection.observe(node);
        }
      }
    });
    const stop = () => {
      clearTimeout(timeout);
      mutations.disconnect();
      intersection.disconnect();
      document.removeEventListener('visibilitychange', report);
      if (stopResultTracking === stop) stopResultTracking = undefined;
    };
    const timeout = setTimeout(stop, 60_000);
    stopResultTracking = stop;
    mutations.observe(root, { childList: true, subtree: true, characterData: true });
    document.addEventListener('visibilitychange', report);
  };
}

// ── Section depth: which parts of a page people actually reach. ──
// Percentage-of-document depth would mislead here. The home page carries the
// whole catalog below the intro, so the closing call-to-action sits about a
// sixth of the way down a document that prints to eighteen pages — "reached
// 50%" would say nothing about whether anyone saw it. Named markers answer
// the question instead: an element opts in with data-db-section, and the
// first time any part of it is on screen we report it once per page load.
//
// idx is the element's position among the markers on that page, so the
// dashboard can order the funnel without the backend having to know the
// running order of a page it never sees.
// Markers wait for `interact`, so the home-page funnel counts likely people
// only: a bot that renders the page never sends them. Dropped on route change.
let heldMarkers = [];
function sendMarker(props) {
  let human = false;
  try { human = sessionStorage.getItem('db-int') === '1'; } catch (_) {}
  if (human) track('section_view', { ...props, human: true });
  else heldMarkers.push(props);
}
function flushMarkers() {
  const held = heldMarkers;
  heldMarkers = [];
  held.forEach(props => track('section_view', { ...props, human: true }));
}
function armSectionMarkers() {
  if (typeof IntersectionObserver === 'undefined') return;
  const seen = new Set();
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const name = e.target.getAttribute('data-db-section');
      if (!name || seen.has(name)) continue;
      seen.add(name);
      io.unobserve(e.target);
      // layout: the page version the marker belongs to (data-db-layout on an
      // ancestor), so the report can keep one layout's funnel apart from the
      // next redesign's even when section names repeat.
      const holder = e.target.closest && e.target.closest('[data-db-layout]');
      const layout = holder ? String(holder.getAttribute('data-db-layout')).slice(0, 40) : undefined;
      sendMarker({ section: String(name).slice(0, 40), idx: e.target.__dbIdx, layout });
    }
  }, { threshold: 0.01 });

  // React has usually not painted when a route change fires, and some blocks
  // arrive later still, so rescan a couple of times rather than once. Already
  // observed nodes are skipped; nodes from a previous route are gone with it.
  const scan = () => {
    try {
      document.querySelectorAll('[data-db-section]').forEach((el, i) => {
        if (el.__dbObserved) return;
        el.__dbObserved = true;
        el.__dbIdx = i;
        io.observe(el);
      });
    } catch (_) {}
  };
  const rescan = () => { heldMarkers = []; seen.clear(); scan(); setTimeout(scan, 400); setTimeout(scan, 1500); };
  rescan();
  return rescan;
}
let rescanSections = null;

// ── Auto-track pageviews across client-side routing, without touching the
//    router. Patches history.pushState/replaceState + popstate so every SPA
//    navigation fires one page_view. Guarded so it only installs once. ──
let lastPath = null;
// Which DeftBrain page the visitor was on just before this one. In-app
// navigation: the previous route. A full page load (arriving from a guide,
// a category page, or any other static page): the same-origin referrer —
// the site sends strict-origin-when-cross-origin, so same-origin referrers
// keep their path. Path only, never the query. Undefined when they came from
// outside the site; that side is `ref`.
function fromPath(prev) {
  if (prev) return prev;
  try {
    if (document.referrer) {
      const u = new URL(document.referrer);
      if (u.hostname === window.location.hostname && u.pathname !== window.location.pathname) return u.pathname.slice(0, 160);
    }
  } catch (_) {}
  return undefined;
}
function pageView() {
  if (typeof window === 'undefined') return;
  const p = window.location.pathname;
  if (p === lastPath) return;
  stopResultTracking?.();
  const from = fromPath(lastPath);
  lastPath = p;
  const visit = visitContext();
  lastPageView = { path: p, entrance: visit.newSession === true, from };
  let toolViewedAt;
  let revisited;
  if (TOOL_PATH.test(p)) {
    if (!isOperator()) revisited = recordPageRevisit(p);
    try {
      const key = 'db-tool-view:' + p;
      if (!sessionStorage.getItem(key)) {
        toolViewedAt = Date.now();
        sessionStorage.setItem(key, String(toolViewedAt));
      }
    } catch (_) {}
  }
  let human;
  try { human = sessionStorage.getItem('db-int') === '1' || undefined; } catch (_) {}
  track('page_view', { ...visit, ...(from ? { from } : {}), toolViewedAt, revisited, human });
  trackSecondTool(p);
  if (rescanSections) rescanSections();
}

let lastPageView;
let lastMissingPageView;
export function trackMissingPage(path) {
  const page = lastPageView;
  if (!page || page.path !== path) return;
  const props = { entrance: page.entrance, from: page.from };
  if (page !== lastMissingPageView) {
    lastMissingPageView = page;
    track('missing_page', props);
  }
  if (page.interacted) return;
  const gestures = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
  const stop = () => gestures.forEach(type => window.removeEventListener(type, interact));
  const interact = (event) => {
    if (!event.isTrusted || lastPageView !== page || page.interacted) return;
    page.interacted = true;
    stop();
    track('missing_page_interact', props);
  };
  gestures.forEach(type => window.addEventListener(type, interact, { passive: true }));
  return stop;
}

// ── "What did they open next?" ────────────────────────────────────────────
// Events carry no session id — deliberately, there is nothing to join on — so
// the pairing has to happen in the browser. The first tool page of a session
// is remembered in sessionStorage; the next DIFFERENT tool page fires one
// `second_tool` with both ends of the hop, and the flag is retired so a
// session reports at most one pair. Third and fourth tools are not tracked:
// the question is what a tool leads to, not the whole path.
//
// Tool routes are the catalog's own convention — /PascalCase at the root.
// Matching the shape rather than importing the catalog keeps this file free
// of a 5,000-line dependency it would only use for an includes() check.
const TOOL_PATH = /^\/[A-Z][A-Za-z0-9]*$/;
function trackSecondTool(path) {
  if (!TOOL_PATH.test(path)) return;
  try {
    const first = sessionStorage.getItem('db-first-tool');
    if (!first) { sessionStorage.setItem('db-first-tool', path); return; }
    if (first === path) return;              // reload or a return trip, not a hop
    sessionStorage.removeItem('db-first-tool');
    track('second_tool', { from: first.slice(1), to: path.slice(1) });
  } catch (_) { /* private mode — the pair is simply not reported */ }
}

// ── Variant depth: when a tool offers several takes on one result, which ones
// do people actually open? A tool can hand back three letters or five angles
// and have no idea whether anyone looks past the first — the question is not
// answerable from tool_run, which fires once per generation regardless.
//
// The first variant is auto-selected rather than chosen, so it is reported
// separately: `auto` is what the tool picked, `click` is a deliberate move to
// another one. Comparing the two is the whole point — if `click` never
// happens, the extra variants are costing generation time nobody spends.
//
// Deduped per result set, so re-reading a tab does not inflate the count.
const seenVariants = new Set();
export function trackVariant(tool, variant, how = 'click') {
  if (!tool || !variant) return;
  const key = `${tool}:${variant}:${how}`;
  if (seenVariants.has(key)) return;
  seenVariants.add(key);
  track('variant_view', { tool: String(tool).slice(0, 40), variant: String(variant).slice(0, 40), how });
}

// Call when a fresh result set replaces the last one, so the next run's
// variants are counted again rather than suppressed as already-seen.
export function resetVariants() {
  seenVariants.clear();
}

// ── Human-session signal: fire `interact` ONCE per session on the first real
// user gesture (click/tap/keypress/scroll). Page-loaders that never interact —
// headless bots with browser UAs, prefetches, link-preview renderers — never
// send it, so "interactive sessions" on the dashboard ≈ sessions with a human
// behind them. Behavioral, so it catches what UA and IP filters can't. ──
// Since 2026-11-18 it also fires after STAY_MS of the page being visible, so a
// person who reads without touching anything counts; bots rarely wait that long.
// It carries returning/bucket so the report can count returning PEOPLE, and
// every later page_view carries human:true so views can be counted the same way.
const STAY_MS = 15000;
function armInteractSignal() {
  try {
    if (sessionStorage.getItem('db-int')) return;
  } catch (_) { return; }
  const gestures = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'];
  let visibleMs = 0, since = document.visibilityState === 'visible' ? Date.now() : 0, timer;
  const fire = (how) => {
    try {
      if (sessionStorage.getItem('db-int')) return;
      sessionStorage.setItem('db-int', '1');
    } catch (_) { return; }
    gestures.forEach(t => window.removeEventListener(t, onGesture));
    document.removeEventListener('visibilitychange', onVisibility);
    clearTimeout(timer);
    let returning, bucket;
    try {
      const first = parseInt(localStorage.getItem('db-first-seen'), 10) || 0;
      const days = first ? Math.floor((Date.now() - first) / 86400000) : 0;
      returning = sessionStorage.getItem('db-returning') === '1';
      bucket = !returning ? 'new' : days <= 7 ? '1-7d' : days <= 30 ? '8-30d' : '30d+';
    } catch (_) {}
    track('interact', { how, returning, bucket });
    flushMarkers();
  };
  const onGesture = (e) => { if (!e || e.isTrusted !== false) fire('gesture'); };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => fire('stay'), Math.max(0, STAY_MS - visibleMs)); };
  const onVisibility = () => {
    if (document.visibilityState === 'visible') { since = Date.now(); schedule(); }
    else { if (since) visibleMs += Date.now() - since; since = 0; clearTimeout(timer); }
  };
  gestures.forEach(t => window.addEventListener(t, onGesture, { passive: true }));
  document.addEventListener('visibilitychange', onVisibility);
  if (since) schedule();
}

if (typeof window !== 'undefined' && !window.__dbAnalyticsInit) {
  window.__dbAnalyticsInit = true;
  operatorFlagFromUrl();
  rememberGuideLink();
  pageView();
  armInteractSignal();
  rescanSections = armSectionMarkers();
  const wrap = (method) => {
    const orig = window.history[method];
    window.history[method] = function () {
      const result = orig.apply(this, arguments);
      pageView();
      return result;
    };
  };
  wrap('pushState');
  wrap('replaceState');
  window.addEventListener('popstate', pageView);
  // "Took it with them": a print is one of the strongest validation signals —
  // the result is leaving the screen for the real world.
  //
  // beforeprint catches the PrintBtn and Cmd/Ctrl+P — in every engine except
  // Safari, which has never implemented it and announces a print only by
  // switching the print media query. A Safari user printing to PDF was
  // therefore invisible, and "took it" read 0 for sessions that ended in a
  // saved file. Both paths now funnel through one guarded call, so a browser
  // that fires both does not count the same print twice.
  let printingNow = false;
  const notePrint = () => {
    if (printingNow) return;
    printingNow = true;
    track('print');
    setTimeout(() => { printingNow = false; }, 3000);
  };
  window.addEventListener('beforeprint', notePrint);
  try {
    const printMq = window.matchMedia('print');
    const onPrintMq = (e) => { if (e.matches) notePrint(); };
    if (printMq.addEventListener) printMq.addEventListener('change', onPrintMq);
    else if (printMq.addListener) printMq.addListener(onPrintMq);   // older Safari
  } catch (_) { /* matchMedia absent — nothing to fall back to */ }
}
