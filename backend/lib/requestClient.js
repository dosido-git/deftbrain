// Who is making this request: a visitor, or not? ONE definition, used twice —
// routes/metrics.js drops the page's beacons (tool_run and friends) for anyone
// excluded here, and lib/claude.js labels their model calls "test" in the LLM
// usage report. Until 2026-12-20 each had its own rule, so a browser whose
// beacons were dropped still logged model calls that read as visitor demand
// with no requests (T16 in audit/DEFECT-TYPES.md).

const { isDatacenterIp } = require('./datacenterIp');

function requestIp(req) {
  // req.ip is derived from the trusted proxy hop (server.js `trust proxy`),
  // not the spoofable leftmost X-Forwarded-For value.
  return req.ip || req.connection?.remoteAddress || null;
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

// A model call that no visitor asked for: anyone isExcluded() drops, a browser
// with its own metrics switched off (X-DB-Test, src/utils/callHeaders.js), or a
// request that did not come from a page at all. Every browser sends Origin on a
// POST; curl, Node and Python scripts don't, whatever user agent they claim.
// Recorded, never excluded from the cost totals.
function isTestClient(req) {
  return !req.get('origin') || req.get('x-db-test') === '1' || isExcluded(req);
}

// A call the page made by itself (warm-up, status poll, background check): real
// cost, but no tool_run by design (useClaudeAPI pollToolEndpoint).
function isBackgroundCall(req) {
  return req.get('x-db-background') === '1';
}

module.exports = { BOT_UA, EXCLUDED_IPS, EXCLUDED_IPS_NORM, stripMapped, requestIp, candidateIps, isBotRequest, isExcluded, isTestClient, isBackgroundCall };
