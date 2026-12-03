// backend/server.js
const express = require('express');
const compression = require('compression');
const cors = require('cors');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const { rateLimit, DEFAULT_LIMITS, GAME_LIMITS, POLL_LIMITS } = require('./lib/rateLimiter');
const { observeJson } = require('./lib/completeness');

const app = express();
app.disable('x-powered-by'); // don't advertise the stack
const PORT = process.env.PORT || 3001;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Railway's edge rewrites X-Forwarded-For to exactly "client, edge-proxy"
// (a forged header from the visitor is dropped, verified 2026-11-26), and the
// socket peer is Railway-internal. Trust two hops so req.ip is the client.
// With 1, req.ip was the edge proxy: every visitor shared a rate-limit bucket
// per edge, and metrics located everyone at the edge's registered country
// (US readers showed as BR/GB/CZ). GET /api/metrics/whoami shows the chain.
app.set('trust proxy', 2);

const crypto = require('crypto');
function keyMatchesHdr(provided, expected) {
  if (!expected || typeof provided !== 'string') return false;
  const a = Buffer.from(provided), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ── Health check — FIRST, before every other middleware ──
// Railway's deploy healthcheck (and uptime monitors) hit this. It MUST run
// before the canonical http/www→https redirect: Railway's internal probe
// arrives without `x-forwarded-proto: https`, so that redirect would answer
// the healthcheck with a 301 → Railway marks the deploy unhealthy → failed
// deploys. Registered here, it always answers 200 regardless of host/proto.
// No model call, no rate limit, no side effects. /api/test is a local-test alias.
const { getApiBlock } = require('./lib/claude');

// Health means "can this thing do its job", not "is Node running". On
// 2026-07-30 the credit balance hit zero, every tool returned 500, and this
// endpoint kept saying ok — so nothing alerted. It now reports what real
// traffic has actually observed: a 401/403/credit-exhausted seen twice in a row
// with no success between them is the product being down for everyone.
//
// Safe on Railway's deploy probe by construction: the signal comes from calls
// this container has made, so a fresh boot has nothing to report and answers
// 200. It can only go red after the API has genuinely refused to serve someone.
app.get(['/api/health', '/api/test'], (req, res) => {
  const block = getApiBlock();
  const body = { status: 'ok', service: 'deftbrain-api', uptime_s: Math.floor(process.uptime()) };
  if (!block) return res.json(body);
  res.status(503).json({
    ...body,
    status: block.kind === 'billing' ? 'MODELS_UNREACHABLE_BILLING' : 'MODELS_UNREACHABLE_AUTH',
    detail: block.kind === 'billing'
      ? 'The API is refusing billed calls — check the credit balance and auto-reload.'
      : 'The API is refusing to authenticate — check ANTHROPIC_API_KEY.',
    observed_failures: block.consecutive,
    last_error: block.message,
    since_s: Math.floor((Date.now() - block.at) / 1000),
  });
});

// ── Model liveness endpoint ──
// Detect a retired model BEFORE a user hits a silent 500 (the 2026-07
// contrast-report outage). Returns 503 if any configured model is retired
// (404 not_found) — point a second uptime monitor here so a retirement pages
// us by email. Kept OFF the critical /api/health path so a retired model can't
// fail Railway's deploy probe. Result is cached (see lib/claude checkModels);
// refreshed on demand at most every 10 min so a monitor can't hammer the API.
const { checkModels, getModelStatus } = require('./lib/claude');
app.get('/api/health/models', async (req, res) => {
  let status = getModelStatus();
  if (!status || Date.now() - status.at > 10 * 60 * 1000) {
    try { status = await checkModels(); }
    catch (e) { return res.status(500).json({ status: 'check_failed', error: e.message }); }
  }
  // Two different emergencies, and the label has to say which: a retirement is
  // "one model went away", a block is "we cannot bill or authenticate at all".
  const state = status.allOk ? 'ok'
    : (status.blocked || []).length ? 'MODELS_BLOCKED'
    : 'MODEL_RETIRED';
  res.status(status.allOk ? 200 : 503).json({
    status: state,
    checked_at: new Date(status.at).toISOString(),
    retired: status.retired,
    blocked: status.blocked || [],
    models: status.results,
  });
});

// ── Middleware ──
// Compression, before anything that can produce a body. The app shipped its
// main bundle uncompressed: 19.9 MB on the wire, which is roughly half a
// minute of blank screen on mobile data. gzip takes that to 4.3 MB. Express
// negotiates from Accept-Encoding, so a client that cannot decompress simply
// gets what it always got.
//
// The default filter already skips anything already-encoded and anything with
// a no-transform directive, and honours `Cache-Control: no-transform`.
// Server-sent events are the one thing compression famously breaks by
// buffering; this app has none today, and if one is added it must opt out with
// `res.setHeader('Cache-Control', 'no-transform')`.
app.use(compression());

app.use(cors(
  IS_PRODUCTION
    ? { origin: ['https://deftbrain.com', 'https://www.deftbrain.com'] }
    : {}
));
// Tiered body limits: a small global default caps memory-exhaustion abuse,
// while the handful of routes that accept base64 images/PDFs get headroom.
// The large parser is mounted first and scoped to those paths; express.json
// skips re-parsing (req._body) so the global parser is a no-op for them.
const LARGE_BODY_PREFIXES = [
  '/api/bike-medic', '/api/buy-wise', '/api/caption-magic', '/api/laundro-mat',
  '/api/mise-en-place', '/api/pet-weirdness-decoder', '/api/plant-rescue',
  '/api/recipe-chaos-solver', '/api/the-final-word',
];
// PDF routes need their own tier. A file is sent as a data URL, and base64
// inflates it by a third — so the 12mb tier below actually capped uploads at
// about 8.5MB of PDF, while all six of these tools advertised 10MB. Anything
// in between 413'd with nothing in the UI to explain it. 30mb carries a 20MB
// PDF (~26.7MB encoded) and still lands under the Anthropic API's own 32MB
// request ceiling once the prompt is added.
const PDF_BODY_PREFIXES = [
  '/api/bill-rescue', '/api/doctor-visit-translator', '/api/heart-of-the-matter',
  '/api/lease-trap-detector', '/api/plaintalk', '/api/quote-check',
  '/api/document-detective',
];
const matches = (path, prefixes) => prefixes.some(p => path === p || path.startsWith(p + '/'));
const largeJson = express.json({ limit: '12mb' });
const pdfJson = express.json({ limit: '30mb' });
app.use((req, res, next) => {
  if (req.method !== 'POST') return next();
  if (matches(req.path, PDF_BODY_PREFIXES)) return pdfJson(req, res, next);
  if (matches(req.path, LARGE_BODY_PREFIXES)) return largeJson(req, res, next);
  next();
});
app.use(express.json({ limit: '2mb' }));

// ── Crawler request logging ──
// One stdout line per search-engine-bot request (shows in Railway logs). Exists so
// the NEXT indexing incident is diagnosable from our side: GSC's crawl-stats window
// is only 90 days and its exports are samples. UA matching is spoofable but fine
// for trend forensics; verify suspicious hits against Google's published IP ranges.
const BOT_UA = /Googlebot|Google-InspectionTool|bingbot|AdsBot|DuckDuckBot|Applebot/i;
app.use((req, res, next) => {
  const ua = req.headers['user-agent'] || '';
  if (BOT_UA.test(ua)) {
    res.on('finish', () => {
      console.log(`[bot] ${res.statusCode} ${req.method} ${req.originalUrl} ← ${ua.slice(0, 60)}`);
    });
  }
  next();
});

// ── Canonical host + protocol redirect (production) ──
// ONE hop to the canonical origin: http and/or www variants 301 straight to
// https://deftbrain.com. (Previously two chained middlewares: http://www.X
// hopped to https://www.X, then to the apex — a 2-hop chain Google flags.)
if (IS_PRODUCTION) {
  app.use((req, res, next) => {
    if (req.hostname === 'localhost' || req.hostname === '127.0.0.1') return next();
    const isHttp = req.headers['x-forwarded-proto'] !== 'https';
    const isWww  = req.hostname.startsWith('www.');
    if (isHttp || isWww) {
      return res.redirect(301, `https://deftbrain.com${req.url}`);
    }
    next();
  });
}

// ── Security headers (production) ──
if (IS_PRODUCTION) {
  // Framing: nobody, unless a partner's website is listed in partners.json
  // (`embedOrigins`, partner build list E5); then only those sites may.
  const EMBED_ORIGINS = require('./lib/partners').embedOrigins();
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (EMBED_ORIGINS.length) res.setHeader('Content-Security-Policy', `frame-ancestors ${EMBED_ORIGINS.join(' ')}`);
    else res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });
}

// ── Rate limiting ──
// Apply default rate limit to all API POST routes (the ones that call Claude)
//
// This layer runs BEFORE every route file's own rateLimit() call, and
// rateLimiter.js's own de-dup ("first limiter to see it decides, any later
// one on the SAME key is a no-op") only works when both layers agree on the
// key. A route asking for a different limit — The Final Word's Trivia Night
// needs GAME_LIMITS/POLL_LIMITS, not DEFAULT_LIMITS, see backend/routes/
// the-final-word.js — otherwise gets overruled right here before its own,
// more permissive check ever runs: this layer's stricter 429 fires first
// and the request never reaches the route. Matched by path so both layers
// use the SAME key/limit for these; keep this in sync with the rateLimit()
// calls in the-final-word.js if either changes.
// Renamed endpoint (2026-10-14): Trip Recon's route was still called
// sensory-minefield-mapper. A tab opened before the deploy still calls the old
// path; send it to the new one. Safe to remove after a few weeks.
app.use('/api', (req, res, next) => {
  if (req.url.startsWith('/sensory-minefield-mapper')) req.url = '/trip-recon' + req.url.slice('/sensory-minefield-mapper'.length);
  next();
});

const TFW_GAME_PATHS = /^\/the-final-word(\/room\/[^/]+\/next)?$/;
const TFW_POLL_PATHS = /^\/the-final-word\/room\/[^/]+\/(answer|reveal)$/;
const TFW_ROOM_PATHS = /^\/the-final-word\/room\/(create|[^/]+\/join)$/;
app.use('/api', (req, res, next) => {
  // Only rate-limit POST requests (the ones that cost money) — GET routes
  // (e.g. room state polling) are cheap reads with their own limit already.
  if (req.method !== 'POST') return next();
  if (TFW_GAME_PATHS.test(req.path)) return rateLimit(GAME_LIMITS, 'tfw-game:')(req, res, next);
  if (TFW_POLL_PATHS.test(req.path)) return rateLimit(POLL_LIMITS, 'tfw-poll:')(req, res, next);
  if (TFW_ROOM_PATHS.test(req.path)) return rateLimit(DEFAULT_LIMITS, 'tfw-room:')(req, res, next);
  rateLimit(DEFAULT_LIMITS)(req, res, next);
});

// ── Completeness observer ──
// The third failure a user can have, after "no answer" and "white screen": a
// valid 200 that renders as a page of empty cards. Nothing throws, so nothing
// else counts it. See lib/completeness for why this OBSERVES and never guards.
//
// Mounted here at app level, deliberately NOT as router.use inside routes/* —
// that mounts at '/' and runs on every route, which is how the rate-limit leak
// happened. Wraps res.json only, so streaming responses (res.write) are
// untouched. Every step is wrapped in try/catch: an observer must never be
// able to break the response it is observing.
app.use('/api', (req, res, next) => {
  if (req.method !== 'POST') return next();
  const originalJson = res.json.bind(res);
  res.json = (payload) => {
    try {
      // Inside app.use('/api', …) req.path is stripped of the mount point, so
      // it reads '/plot-twist' where the goldens say '/api/plot-twist'. Rebuild
      // the full path or nothing ever matches a baseline and the observer is
      // silently inert — which would look exactly like "no problems found".
      observeJson({
        fullPath: (req.baseUrl || '') + req.path,
        action: req.body && req.body.action,
        payload,
        statusCode: res.statusCode,
      });
    } catch (err) {
      console.error('[completeness] observer failed (response unaffected):', err.message);
    }
    return originalJson(payload);
  };
  next();
});

// ── Case-insensitive tool route redirect ──
// IDs are hardcoded here so this works in production where src/ is not deployed.
// To add a new tool: append its exact id from tools.js to TOOL_IDS below.
// Redirects /namestorm → /NameStorm, /plantrescue → /PlantRescue, etc.
const fs = require('fs');
const TOOL_IDS = [
  'AlternatePath','AnalogyEngine',
  'AwkwardSilenceFiller','BatchFlow','BeliefStressTest','BikeMedic',
  'BillRescue','Bookmark','BragSheetBuilder','BrainDumpBuddy','BrainRoulette',
  'BrainStateDeejay','BuyWise','CaptionMagic','ColdOpenCraft',
  'ComebackCooker','ComplaintEscalationWriter','ConflictCoach','ContextCollapse',
  'BeforeTheCrash','ContractDecoder','ChaosPilot','CultureBriefing','DateNight',
  'ArgueSmarter','DecisionCoach','DecoderRing','DifficultTalkCoach','DoctorVisitPrep','DoctorVisitTranslator',
'DreamPatternSpotter','DriveHome','EmailUrgencyTriager','PEP',
  'FakeReviewDetective','FanTheory','FinalWish','FocusPocus','FocusSoundArchitect',
  'FriendshipFadeAlerter','FutureProof','GentlePushGenerator','GhostWriter',
  'Giftology','GratitudeDebtClearer','BeforeHello','GriefGuide','HecklerPrep','HistoryToday','ConceptCoach',
  'HobbyMatch','LaundroMat','LayoverMaximizer','LazyWorkoutAdapter',
  'LeaseTrapDetector','LeverageLogic','GetNoticed','MagicMouth','MarkupDetective',
  'JustifyMyMeeting','MeetingHijackStopper','Mend','MentalHealthNavigator','MicroAdventureMapper','MiseEnPlace',
'MoneyDiplomat','NameAudit','NerveCheck','NameStorm','NameThatFeeling','DocumentDetective',
  'SmallChangeBigDifference','PaperworkPath','PartyArchitect','PetBehaviorDecoder','PlainTalk',
  'PlantRescue','PlotHoleFinder','DecisionPrism','BreakMyPlan','ProcedureProbe','HeartOfTheMatter',
'RecipeChaosSolver','QuoteCheck','RentersDepositSaver','ResearchDecoder','RoastMe','ReadTheRoom','RoommateCourt','WhatsThatMean','SomeoneSaidItBetter',
 'NotSoFast','SafeWalk','ScamRadar','PronounceItRight','TripRecon','SignalVsNoise',
  'SixDegreesOfMe','SkillGapMap','SleepArchitect','SocialBatteryAdvisor',
  'TaskAvalancheBreaker','TheWholeStory','TheDebrief',
  'TheFinalWord','MissingLink','TheRunthrough','TimeWarp','TipOfTongue','ToastWriter',
  'ToolFinder','TruthBomb','UpsellShield','VelvetHammer','VirtualBodyDouble',
  'WaitingModeLiberator','WhichLife','WhatsMyVibe',
  'WhereDidTheTimeGo','WrongAnswersOnly','TicketTackler',
];
const toolIdMap = {};
TOOL_IDS.forEach(id => { toolIdMap[id.toLowerCase()] = id; });
console.log(`Tool ID map: ${Object.keys(toolIdMap).length} tools`);

// ── Retired tools → 410 Gone ──
// Tells Google these pages no longer exist (avoids soft-404 from homepage redirect).
// Add slug exactly as Google knows it (case-sensitive).
// Orphan tools (per RENAMES.md "Known orphans") that Google has crawled get
// added here so they're explicitly de-indexed instead of soft-404'd.
const RETIRED_SLUGS = [
  '/Impartial', '/Presenter', '/TheNetwork',
  '/GradeGraveyard', '/PDF-Fixer',
  '/LedeBuilder', // internal content-pipeline tool; never meant to be public. De-index the soft-404 Google crawled.
];
RETIRED_SLUGS.forEach(slug => {
  app.get(slug, (req, res) => res.status(410).send('This tool has been retired.'));
});

// ── Legacy /tool/ route redirects ──
// Express matches these paths case-insensitively, so '/PlotHole' also catches
// /plothole and /PLOTHOLE; only kebab-case variants need entries of their own.
const LEGACY_REDIRECTS = {
  // Crisis Prioritizer -> Chaos Pilot, renamed 2026-09-19: the OLD Chaos
  // Pilot (routine-disruption tool, unrelated function) is renamed to Rut
  // Buster IN THE SAME COMMIT, but /ChaosPilot deliberately gets NO redirect
  // here — that URL is being reused live by this tool, not vacated. See
  // audit/RENAMES.md for the full reasoning (owner call: keep the indexed
  // /ChaosPilot URL rather than 404/redirect it away).
  '/CrisisPrioritizer':        '/ChaosPilot',  // renamed 2026-09-19
  '/crisis-prioritizer':       '/ChaosPilot',
  '/PlotHole':                 '/PlotHoleFinder',  // renamed 2026-09-06
  '/plot-hole':                '/PlotHoleFinder',
  '/PlotTwist':                '/DecisionPrism',  // renamed 2026-09-06
  '/plot-twist':               '/DecisionPrism',
  '/PreMortem':                '/BreakMyPlan',  // renamed 2026-09-07
  '/pre-mortem':               '/BreakMyPlan',
  '/PetWeirdnessDecoder':      '/PetBehaviorDecoder',  // renamed 2026-09-06
  '/pet-weirdness-decoder':    '/PetBehaviorDecoder',
  '/OnePercenter':             '/SmallChangeBigDifference',  // renamed 2026-09-05
  '/one-percenter':            '/SmallChangeBigDifference',
  '/MeetingHijackPreventer':   '/MeetingHijackStopper',  // renamed 2026-09-03
  '/meeting-hijack-preventer': '/MeetingHijackStopper',
  '/MeetingBSDetector':  '/JustifyMyMeeting',  // renamed 2026-09-02
  '/meeting-bs-detector': '/JustifyMyMeeting',
  '/LuckSurface': '/GetNoticed',   // renamed 2026-09-02
  '/luck-surface': '/GetNoticed',
  // Legacy /tool/ routes
 '/tool/renters-deposit-saver': '/RentersDepositSaver',
 '/tool/bill-rescue':           '/BillRescue',

  // Renamed tools (existing)
  '/SayItRight':                 '/PronounceItRight',
  '/WhatIfMachine':              '/WhichLife',
  '/RoommateCourtroom':          '/RoommateCourt',
  '/FridgeAlchemy':              '/MiseEnPlace',
  '/FoodSwap':                   '/MiseEnPlace',
  '/TimeVanishingExplainer':     '/WhereDidTheTimeGo',
  '/WhereDidItGo':               '/WhereDidTheTimeGo',
  '/PaperDigest':               '/ResearchDecoder',
  '/DopamineMenuBuilder':               '/PEP',
  '/MoneyMoves':                 '/MoneyDiplomat',
  '/NoiseCanceler':              '/DocumentDetective',
  '/CutToTheChase':              '/DocumentDetective',
  '/RoomReader':                 '/ReadTheRoom',
  '/GravityWell':                '/BeforeHello',
  '/SensoryMinefieldMapper':     '/TripRecon',
  '/SensoryScout':               '/TripRecon',

  // Idea Autopsy → Concept Coach, renamed 2026-08-31.
  '/IdeaAutopsy':                '/ConceptCoach',
  '/idea-autopsy':               '/ConceptCoach',

  // Renamed tools (new — were "no server.js redirect (added pre-launch)" in RENAMES.md)
  '/ApologyCalibrator':          '/Mend',
  '/RulebookBreaker':            '/NotSoFast',
  '/HiddenPaths':                '/NotSoFast',
  '/TheAlibi':                   '/TheWholeStory',
  '/TheGap':                     '/MissingLink',
  '/ArgueBetter':                '/ArgueSmarter',
  '/argue-better':               '/ArgueSmarter',
  '/BillGuiltEraser':            '/BillRescue',
  '/BrainDumpStructurer':        '/BrainDumpBuddy',
  '/BurnoutBreadcrumbTracker':   '/PEP',
  '/ConfrontationCoach':         '/ConflictCoach',
  '/ConflictTextCoach':          '/ConflictCoach',
  '/DifficultTalkRehearser':     '/DifficultTalkCoach',
  '/LeftoverRoulette':           '/MiseEnPlace',
  '/RoutineRuptureManager':      '/PEP',
  '/SocialBatteryForecaster':    '/SocialBatteryAdvisor',
  '/SpoonBudgeter':              '/PEP',

  // SubscriptionTamer retired 2026-09-13 (see audit/RENAMES.md) — AI's
  // actual contribution didn't clear the bar on live testing (the
  // generated question always reduced to "is this worth it," which a
  // spreadsheet column already prompts for free). Per this file's own
  // "deleting a tool that DID ship, treat it as a rename" rule, every slug
  // in its lineage — SubSweep (interim merge name) → Subscription Guilt
  // Trip (folded in) → Subscription Slayer (renamed 2026-07-06) →
  // Subscription Tamer (renamed 2026-07-10) — now single-hops to Bill
  // Rescue, the closest live tool (Subscription Tamer's own cross-ref
  // target), rather than 404ing bookmarks and backlinks with no warning.
  '/SubscriptionTamer':          '/BillRescue',
  '/subscription-tamer':         '/BillRescue',
  '/SubscriptionGuiltTrip':      '/BillRescue',
  '/subscription-guilt-trip':    '/BillRescue',
  '/SubSweep':                   '/BillRescue',
  '/sub-sweep':                  '/BillRescue',
  '/SubscriptionSlayer':         '/BillRescue',
  '/subscription-slayer':        '/BillRescue',

  // SpiralStopper retired 2026-09-13 (see audit/RENAMES.md) — live testing
  // showed the model's "exit" collapsing to the visitor's own already-
  // obvious next action ("reply to the text") whenever the spiral was
  // procrastination/avoidance rather than an actual fact-vs-story
  // confusion, with no reliable way to tell those apart in advance.
  // Redirects to PEP, its established reciprocal cross-ref partner
  // (energy/overwhelm) rather than 404ing.
  '/SpiralStopper':              '/PEP',
  '/spiral-stopper':             '/PEP',

  // JargonAssassin merged into PlainTalk, RutBuster into SmallChangeBigDifference
  // 2026-10-08 (owner, index review — overlapping tools; see audit/RENAMES.md).
  '/JargonAssassin':             '/PlainTalk',
  '/jargon-assassin':            '/PlainTalk',
  '/RutBuster':                  '/SmallChangeBigDifference',
  '/rut-buster':                 '/SmallChangeBigDifference',

  // CrowdWisdom merged into DecisionPrism 2026-10-08 (owner, index review —
  // overlapping decision tools; see audit/RENAMES.md).
  '/CrowdWisdom':                '/DecisionPrism',
  '/crowd-wisdom':               '/DecisionPrism',

  // WardrobeChaosHelper retired 2026-09-14 (see audit/RENAMES.md) — hard
  // delete, not a redesign call. The rewrite itself shipped clean, but the
  // five guides built around it (how-to-dress-for-unpredictable-weather,
  // how-to-get-dressed-when-you-cant-decide, etc.) have no true substitute
  // in the catalog — outfit-picking isn't a job any other live tool does.
  // Redirects to LaundroMat, the only tool with meaningful tag/category
  // overlap (per the RelatedLinks algorithm) and the closest live
  // "your clothes" tool, rather than 404ing bookmarks and backlinks.
  '/WardrobeChaosHelper':        '/LaundroMat',
  '/wardrobe-chaos-helper':      '/LaundroMat',

  // Merged tools — Recharge Radar folded into Social Battery Advisor (its
  // superset: SEA has an Energy Forecast mode that IS Recharge Radar's whole
  // job, plus 5 more modes). Consolidates two "social battery" pages.
  '/RechargeRadar':              '/SocialBatteryAdvisor',
  '/recharge-radar':             '/SocialBatteryAdvisor',
  '/SocialEnergyAudit':          '/SocialBatteryAdvisor',  // renamed 2026-07-06
  '/social-energy-audit':        '/SocialBatteryAdvisor',

  // Merged tools — thinking-cluster consolidation (2026-07-06).
  // Argument Simulator → Debate Me, renamed Argue Smarter 2026-07-10 (the
  // superset: multi-turn sparring, 5 formats, both sides). Both old slugs and
  // the interim Debate Me name point straight to the final URL — no chain.
  // Ego Killer → Belief Stress Test (same steelman-and-attack job).
  '/ArgumentSimulator':          '/ArgueSmarter',
  '/argument-simulator':         '/ArgueSmarter',
  '/DebateMe':                   '/ArgueSmarter',
  '/debate-me':                  '/ArgueSmarter',
  '/EgoKiller':                  '/BeliefStressTest',
  '/ego-killer':                 '/BeliefStressTest',

  // Merged + renamed — What If? (single-path) folded into The Contrast Report
  // (the both-paths superset), which took the What If? name and /WhatIf URL.
  // /ContrastReport → /WhatIf so the old survivor URL points at the new one.
  '/ContrastReport':             '/WhichLife',
  '/contrast-report':            '/WhichLife',
  '/WhatIf':                     '/WhichLife',
  '/what-if':                    '/WhichLife',

  // Renamed 2026-07-16 (c8d966b) — broadened beyond lectures, "Recall" ->
  // "The Crux". The rename shipped with a CLIENT-side alias only
  // (TOOL_ALIASES in ToolRenderer.js), which a crawler never reaches: the
  // server 404s first and the React redirect never runs. Confirmed live —
  // /Recall returned 404, not 301 — so every old link and any accrued
  // signal was being dropped on the floor.
  // "The Crux" -> "Heart of the Matter" 2026-09-13 (rebrand + CONTRACT
  // rewrite, source-grounding discipline) — chain collapsed to the final
  // name per convention. Deliberately NO /TheCrux redirect this time (owner
  // decision) — visiting it 404s rather than forwarding, unlike Recall
  // above.
  '/Recall':                     '/HeartOfTheMatter',

  // Kebab-case variants Google has crawled. The case-insensitive middleware
  // below normalizes /Ego-Killer → /EgoKiller, but only for slugs whose
  // dash-stripped form is in TOOL_IDS. For renamed tools (whose old name
  // is no longer a current tool ID), kebab variants need explicit entries.
  // Old lowercase/kebab forms of renamed tools resolve in ONE hop: leaving
  // the old id in TOOL_IDS would send /apologycalibrator to
  // /ApologyCalibrator and only then to /Mend.
  '/CrashPredictor':             '/BeforeTheCrash',
  '/crash-predictor':            '/BeforeTheCrash',
  '/apology-calibrator':         '/Mend',
  '/say-it-right':               '/PronounceItRight',
  '/where-did-it-go':            '/WhereDidTheTimeGo',
};
// Merged guides — a duplicate folded into the surviving page. Registered
// here (before express.static) so the removed URL 301s instead of 404ing.
// 2026-09-26: meetings/ and workplace/ each had "How to politely decline a
// meeting". The workplace one kept its URL (keep-list, indexed); the
// meetings one's material (the scripted line, "decline early") merged in.
const MERGED_GUIDE_REDIRECTS = {
  // Guide review 2026-10-09 (parallel rewrite): same question asked twice; one kept.
  '/guides/meetings/signs-your-meeting-could-be-an-email': '/guides/meetings/should-this-be-a-meeting-or-an-email',
  '/guides/meetings/signs-your-meeting-could-be-an-email.html': '/guides/meetings/should-this-be-a-meeting-or-an-email',
  '/guides/practical/how-to-stop-standing-in-front-of-your-closet': '/guides/practical/how-to-get-dressed-when-you-cant-decide',
  '/guides/practical/how-to-stop-standing-in-front-of-your-closet.html': '/guides/practical/how-to-get-dressed-when-you-cant-decide',
  '/guides/practical/what-to-wear-today': '/guides/practical/how-to-get-dressed-when-you-cant-decide',
  '/guides/practical/what-to-wear-today.html': '/guides/practical/how-to-get-dressed-when-you-cant-decide',
  '/guides/money/how-to-escape-a-high-pressure-sales-pitch-politely': '/guides/money/how-to-walk-away-from-a-high-pressure-sale',
  '/guides/money/how-to-escape-a-high-pressure-sales-pitch-politely.html': '/guides/money/how-to-walk-away-from-a-high-pressure-sale',
  '/guides/workplace/how-to-name-your-company-when-you-have-no-creative-ideas': '/guides/workplace/how-to-come-up-with-a-business-name',
  '/guides/workplace/how-to-name-your-company-when-you-have-no-creative-ideas.html': '/guides/workplace/how-to-come-up-with-a-business-name',
  '/guides/wellness/signs-youre-heading-for-burnout': '/guides/wellness/early-warning-signs-of-burnout-most-people-miss',
  '/guides/wellness/signs-youre-heading-for-burnout.html': '/guides/wellness/early-warning-signs-of-burnout-most-people-miss',
  '/guides/wellness/how-to-know-if-you-should-push-through-or-rest': '/guides/wellness/how-to-push-through-vs-when-to-stop',
  '/guides/wellness/how-to-know-if-you-should-push-through-or-rest.html': '/guides/wellness/how-to-push-through-vs-when-to-stop',
  '/guides/conversations/how-to-reconnect-with-an-old-friend-without-it-being-weird': '/guides/conversations/how-to-reach-out-to-a-friend-youve-lost-touch-with',
  '/guides/conversations/how-to-reconnect-with-an-old-friend-without-it-being-weird.html': '/guides/conversations/how-to-reach-out-to-a-friend-youve-lost-touch-with',
  '/guides/cooking/how-to-fix-a-cooking-disaster': '/guides/cooking/how-to-rescue-a-meal-thats-going-wrong',
  '/guides/cooking/how-to-fix-a-cooking-disaster.html': '/guides/cooking/how-to-rescue-a-meal-thats-going-wrong',
  // Guide review 2026-10-09: same question asked twice; the longer guide stays.
  '/guides/conversations/how-to-de-escalate-a-text-fight-with-your-partner': '/guides/conversations/how-to-de-escalate-a-fight-over-text',
  '/guides/conversations/how-to-de-escalate-a-text-fight-with-your-partner.html': '/guides/conversations/how-to-de-escalate-a-fight-over-text',
  '/guides/decisions/how-to-stop-secondguessing-decisions-you-already-made': '/guides/decisions/how-to-stop-second-guessing-yourself-after-you-decide',
  '/guides/decisions/how-to-stop-secondguessing-decisions-you-already-made.html': '/guides/decisions/how-to-stop-second-guessing-yourself-after-you-decide',
  '/guides/health/questions-to-ask-your-doctor': '/guides/health/what-questions-to-ask-your-doctor',
  '/guides/health/questions-to-ask-your-doctor.html': '/guides/health/what-questions-to-ask-your-doctor',
  // meetings/ and workplace/ held the same 9 meeting guides (2026-10-08, owner:
  // merge overlapping guides); meetings/ is their topical home.
  '/guides/workplace/how-to-make-sure-quiet-people-speak-up-in-meetings': '/guides/meetings/how-to-make-sure-quiet-people-speak-up-in-meetings',
  '/guides/workplace/how-to-make-sure-quiet-people-speak-up-in-meetings.html': '/guides/meetings/how-to-make-sure-quiet-people-speak-up-in-meetings',
  '/guides/workplace/how-to-tell-if-a-meeting-is-going-to-be-useful': '/guides/meetings/how-to-tell-if-a-meeting-is-going-to-be-useful',
  '/guides/workplace/how-to-tell-if-a-meeting-is-going-to-be-useful.html': '/guides/meetings/how-to-tell-if-a-meeting-is-going-to-be-useful',
  '/guides/workplace/how-to-set-a-meeting-agenda-that-actually-works': '/guides/meetings/how-to-set-a-meeting-agenda-that-actually-works',
  '/guides/workplace/how-to-set-a-meeting-agenda-that-actually-works.html': '/guides/meetings/how-to-set-a-meeting-agenda-that-actually-works',
  '/guides/workplace/how-to-run-a-meeting-that-doesnt-go-off-the-rails': '/guides/meetings/how-to-run-a-meeting-that-doesnt-go-off-the-rails',
  '/guides/workplace/how-to-run-a-meeting-that-doesnt-go-off-the-rails.html': '/guides/meetings/how-to-run-a-meeting-that-doesnt-go-off-the-rails',
  '/guides/workplace/how-to-bring-a-meeting-back-on-topic': '/guides/meetings/how-to-bring-a-meeting-back-on-topic',
  '/guides/workplace/how-to-bring-a-meeting-back-on-topic.html': '/guides/meetings/how-to-bring-a-meeting-back-on-topic',
  '/guides/workplace/how-to-handle-someone-who-dominates-meetings': '/guides/meetings/how-to-handle-someone-who-dominates-meetings',
  '/guides/workplace/how-to-handle-someone-who-dominates-meetings.html': '/guides/meetings/how-to-handle-someone-who-dominates-meetings',
  '/guides/workplace/signs-your-meeting-could-be-an-email': '/guides/meetings/should-this-be-a-meeting-or-an-email',
  '/guides/workplace/signs-your-meeting-could-be-an-email.html': '/guides/meetings/should-this-be-a-meeting-or-an-email',
  '/guides/workplace/how-to-suggest-making-a-meeting-async': '/guides/meetings/how-to-suggest-making-a-meeting-async',
  '/guides/workplace/how-to-suggest-making-a-meeting-async.html': '/guides/meetings/how-to-suggest-making-a-meeting-async',
  '/guides/workplace/should-this-be-a-meeting-or-an-email': '/guides/meetings/should-this-be-a-meeting-or-an-email',
  '/guides/workplace/should-this-be-a-meeting-or-an-email.html': '/guides/meetings/should-this-be-a-meeting-or-an-email',
  // apologies/ and conversations/ held the same 5 apology guides (2026-10-08,
  // owner: merge overlapping guides). The apologies/ copies were about twice as full.
  '/guides/conversations/the-difference-between-an-apology-and-an-explanation': '/guides/apologies/the-difference-between-an-apology-and-an-explanation',
  '/guides/conversations/the-difference-between-an-apology-and-an-explanation.html': '/guides/apologies/the-difference-between-an-apology-and-an-explanation',
  '/guides/conversations/how-to-apologize-to-your-partner-without-making-it-worse': '/guides/apologies/how-to-apologize-to-your-partner-without-making-it-worse',
  '/guides/conversations/how-to-apologize-to-your-partner-without-making-it-worse.html': '/guides/apologies/how-to-apologize-to-your-partner-without-making-it-worse',
  '/guides/conversations/how-to-apologize-at-work-for-a-mistake-everyone-saw': '/guides/apologies/how-to-apologize-at-work-for-a-mistake-everyone-saw',
  '/guides/conversations/how-to-apologize-at-work-for-a-mistake-everyone-saw.html': '/guides/apologies/how-to-apologize-at-work-for-a-mistake-everyone-saw',
  '/guides/conversations/how-to-apologize-when-you-really-screwed-up-at-work': '/guides/apologies/how-to-apologize-when-you-really-screwed-up-at-work',
  '/guides/conversations/how-to-apologize-when-you-really-screwed-up-at-work.html': '/guides/apologies/how-to-apologize-when-you-really-screwed-up-at-work',
  '/guides/conversations/how-to-apologize-for-ghosting-someone': '/guides/apologies/how-to-apologize-for-ghosting-someone',
  '/guides/conversations/how-to-apologize-for-ghosting-someone.html': '/guides/apologies/how-to-apologize-for-ghosting-someone',
  // career/ and workplace/ held the same 15 guides (2026-10-08, owner: merge
  // overlapping guides). Survivor: the indexed copy, else the stronger one.
  '/guides/career/how-to-figure-out-what-career-to-switch-to': '/guides/workplace/how-to-figure-out-what-career-to-switch-to',
  '/guides/career/how-to-figure-out-what-career-to-switch-to.html': '/guides/workplace/how-to-figure-out-what-career-to-switch-to',
  '/guides/career/how-to-identify-your-transferable-skills': '/guides/workplace/how-to-identify-your-transferable-skills',
  '/guides/career/how-to-identify-your-transferable-skills.html': '/guides/workplace/how-to-identify-your-transferable-skills',
  '/guides/career/how-to-know-if-your-job-is-at-risk': '/guides/workplace/how-to-know-if-your-job-is-at-risk',
  '/guides/career/how-to-know-if-your-job-is-at-risk.html': '/guides/workplace/how-to-know-if-your-job-is-at-risk',
  '/guides/career/how-to-know-if-youre-ready-for-the-next-level': '/guides/workplace/how-to-know-if-youre-ready-for-the-next-level',
  '/guides/career/how-to-know-if-youre-ready-for-the-next-level.html': '/guides/workplace/how-to-know-if-youre-ready-for-the-next-level',
  '/guides/career/how-to-make-the-case-for-your-promotion-in-writing': '/guides/workplace/how-to-make-the-case-for-your-promotion-in-writing',
  '/guides/career/how-to-make-the-case-for-your-promotion-in-writing.html': '/guides/workplace/how-to-make-the-case-for-your-promotion-in-writing',
  '/guides/career/how-to-switch-careers-to-tech': '/guides/workplace/how-to-switch-careers-to-tech',
  '/guides/career/how-to-switch-careers-to-tech.html': '/guides/workplace/how-to-switch-careers-to-tech',
  '/guides/workplace/how-to-talk-about-your-work-without-sounding-arrogant': '/guides/career/how-to-talk-about-your-work-without-sounding-arrogant',
  '/guides/workplace/how-to-talk-about-your-work-without-sounding-arrogant.html': '/guides/career/how-to-talk-about-your-work-without-sounding-arrogant',
  '/guides/workplace/how-to-write-resume-bullets-for-the-job-you-actually-did': '/guides/career/how-to-write-resume-bullets-for-the-job-you-actually-did',
  '/guides/workplace/how-to-write-resume-bullets-for-the-job-you-actually-did.html': '/guides/career/how-to-write-resume-bullets-for-the-job-you-actually-did',
  '/guides/workplace/how-to-write-self-review-bullets-that-get-you-the-raise': '/guides/career/how-to-write-self-review-bullets-that-get-you-the-raise',
  '/guides/workplace/how-to-write-self-review-bullets-that-get-you-the-raise.html': '/guides/career/how-to-write-self-review-bullets-that-get-you-the-raise',
  '/guides/career/is-accounting-going-to-be-replaced-by-ai': '/guides/workplace/is-accounting-going-to-be-replaced-by-ai',
  '/guides/career/is-accounting-going-to-be-replaced-by-ai.html': '/guides/workplace/is-accounting-going-to-be-replaced-by-ai',
  '/guides/career/is-it-too-late-to-learn-coding': '/guides/workplace/is-it-too-late-to-learn-coding',
  '/guides/career/is-it-too-late-to-learn-coding.html': '/guides/workplace/is-it-too-late-to-learn-coding',
  '/guides/career/what-jobs-will-be-in-demand-in-5-years': '/guides/workplace/what-jobs-will-be-in-demand-in-5-years',
  '/guides/career/what-jobs-will-be-in-demand-in-5-years.html': '/guides/workplace/what-jobs-will-be-in-demand-in-5-years',
  '/guides/career/what-skills-are-actually-futureproof': '/guides/workplace/what-skills-are-actually-futureproof',
  '/guides/career/what-skills-are-actually-futureproof.html': '/guides/workplace/what-skills-are-actually-futureproof',
  '/guides/career/what-skills-do-i-need-to-become-a-product-manager': '/guides/workplace/what-skills-do-i-need-to-become-a-product-manager',
  '/guides/career/what-skills-do-i-need-to-become-a-product-manager.html': '/guides/workplace/what-skills-do-i-need-to-become-a-product-manager',
  '/guides/workplace/what-to-say-in-a-performance-review-when-you-cant-remember': '/guides/career/what-to-say-in-a-performance-review-when-you-cant-remember',
  '/guides/workplace/what-to-say-in-a-performance-review-when-you-cant-remember.html': '/guides/career/what-to-say-in-a-performance-review-when-you-cant-remember',
  '/guides/meetings/how-to-politely-decline-a-meeting':      '/guides/workplace/how-to-politely-decline-a-meeting',
  '/guides/meetings/how-to-politely-decline-a-meeting.html': '/guides/workplace/how-to-politely-decline-a-meeting',
  // 2026-10-03: seven guides retired with Subscription Tamer (deleted
  // 2026-09-13). They were about tracking and judging subscriptions, which no
  // current tool does; none were in Google's index. Sent to the Money hub.
  '/guides/money/how-to-calculate-if-a-subscription-is-actually-worth-it':     '/guides/money',
  '/guides/money/how-to-calculate-if-a-subscription-is-actually-worth-it.html': '/guides/money',
  '/guides/money/how-to-audit-all-your-subscriptions-in-10-minutes':           '/guides/money',
  '/guides/money/how-to-audit-all-your-subscriptions-in-10-minutes.html':      '/guides/money',
  '/guides/money/how-to-avoid-free-trial-billing-traps':                       '/guides/money',
  '/guides/money/how-to-avoid-free-trial-billing-traps.html':                  '/guides/money',
  '/guides/money/how-to-find-recurring-charges-hidden-on-your-statement':      '/guides/money',
  '/guides/money/how-to-find-recurring-charges-hidden-on-your-statement.html': '/guides/money',
  '/guides/money/how-to-tell-if-a-subscription-is-actually-worth-it':          '/guides/money',
  '/guides/money/how-to-tell-if-a-subscription-is-actually-worth-it.html':     '/guides/money',
  '/guides/money/how-to-stop-paying-for-subscriptions-you-forgot-about':       '/guides/money',
  '/guides/money/how-to-stop-paying-for-subscriptions-you-forgot-about.html':  '/guides/money',
  '/guides/money/signs-you-have-subscription-creep':                           '/guides/money',
  '/guides/money/signs-you-have-subscription-creep.html':                      '/guides/money',
};
// Two loops, not one merged object: scripts/check-renames.js locates the tool
// map by the literal `Object.entries(LEGACY_REDIRECTS)`.
Object.entries(LEGACY_REDIRECTS).forEach(([from, to]) => {
  app.get(from, (req, res) => res.redirect(301, to));
});
Object.entries(MERGED_GUIDE_REDIRECTS).forEach(([from, to]) => {
  app.get(from, (req, res) => res.redirect(301, to));
});
// The printable tool list was /flier until 2026-11-26.
app.get(['/flier', '/flier.html'], (req, res) => res.redirect(301, '/all-tools'));
app.get('/flier.pdf', (req, res) => res.redirect(301, '/all-tools.pdf'));
// Opens in the browser as before, but a saved copy is named for the brand,
// whichever link it came from (the address itself stays short and lowercase).
app.get('/all-tools.pdf', (req, res, next) => {
  res.setHeader('Content-Disposition', 'inline; filename="DeftBrain-All-Tools.pdf"');
  next();
});

// FAQ pages moved from /faq/<slug> into a folder per topic (owner, 2026-11-25:
// organized by topic for topical authority). The deposit set had been live at
// the flat URL since 2026-11-19; every old flat URL 301s to its topic folder.
{
  const faqPages = require('../faq/pages');
  const { faqPath } = require('../faq/topics');
  faqPages.forEach(p => {
    app.get(`/faq/${p.slug}`, (req, res) => res.redirect(301, faqPath(p)));
  });
}

// ── One URL per page (2026-10-09 live URL scan) ──
// Every page also answered 200 at its .html file name (/ToastWriter.html,
// /guides/health/how-to-x.html — express.static's extensions option serves
// the file under both names), at /index.html for hub pages, with a doubled
// leading slash (//about), and /tools/... in capitals. Each was a duplicate
// copy of a real page. They now 301 to the one clean URL. Assets (/static,
// /og, anything with another extension) and /api are untouched.
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const raw = req.originalUrl.split('?')[0];
  const query = req.originalUrl.slice(raw.length);
  if (/^\/(api|static|og|fonts|icons|images)\//i.test(raw)) return next();
  let clean = raw.replace(/\/{2,}/g, '/');
  clean = clean.replace(/\/index\.html$/i, '') || '/';
  if (/\.html$/i.test(clean)) clean = clean.replace(/\.html$/i, '') || '/';
  if (/^\/tools(\/|$)/i.test(clean)) clean = clean.toLowerCase();
  if (clean.length > 1) clean = clean.replace(/\/+$/, '');
  if (clean !== raw && !(raw.endsWith('/') && clean === raw.replace(/\/+$/, '') && !/^\/(guides|tools)(\/|$)/i.test(clean))) {
    return res.redirect(301, clean + query);
  }
  next();
});

// ── Guide index pages ──
// These must come BEFORE the case-insensitive tool slug middleware below,
// so /guides isn't interpreted as a tool ID lookup.
// express.static with extensions:['html'] handles individual guide pages
// (/guides/{category}/{slug}) but does NOT auto-serve directory index files,
// so /guides, /guides/by-tool, and /guides/{category} need explicit routes.
//
// Each handler checks for the prerendered file and falls through to the
// React app's NotFound (404) when it's missing. This way, partial discovery
// rollouts don't return 5xx — categories without authored guides cleanly
// 404 until their index page is built.
function sendGuideIndexOr404(res, filePath) {
  if (fs.existsSync(filePath)) return res.sendFile(filePath);
  return res.status(404).sendFile(path.join(__dirname, '..', 'build', 'index.html'));
}

// ── Case-normalizing redirect for /guides paths ──
// GSC 2026-07-14 surfaced 13 phantom capitalized hub URLs (/guides/Apologies,
// /guides/Career, …) — nowhere in our build or source, but they fell through
// the lowercase-only routes below to the SPA shell and returned 200: thin
// duplicate pages Google kept crawling and rejecting. Guide categories and
// slugs are lowercase by construction, so any uppercase letter in a /guides
// path is safely 301'd to its lowercase form (mirrors the case-insensitive
// tool redirect, which deliberately skips /guides/*).
// NOTE: Express mounts are case-insensitive by default, so this also catches
// /Guides/... — req.baseUrl preserves the original casing of the mount prefix.
app.use('/guides', (req, res, next) => {
  const full = req.baseUrl + req.path;
  if (/[A-Z]/.test(full)) {
    res.set('Cache-Control', 'no-store');
    const target = full.toLowerCase().replace(/\/+$/, '') || '/guides';
    return res.redirect(301, target);
  }
  next();
});

// ── Trailing-slash redirect for /guides and /tools pages (2026-10-09) ──
// Express routes match with or without a trailing slash, so /guides/health/
// and /tools/money/ were served 200 as copies of /guides/health and
// /tools/money (GSC: duplicate URLs). The production slash redirect further
// down never sees them: these explicit routes answer first. One canonical
// form, no slash, as for tool pages.
['/guides', '/tools'].forEach(prefix => {
  app.use(prefix, (req, res, next) => {
    const isRead = req.method === 'GET' || req.method === 'HEAD';
    const slashed = req.path.length > 1 ? req.path.endsWith('/') : req.originalUrl.split('?')[0].endsWith('/');
    if (isRead && slashed) {
      const clean = (req.baseUrl + req.path).replace(/\/+$/, '') || prefix;
      return res.redirect(301, clean + req.url.slice(req.path.length));
    }
    next();
  });
});

// /tools (AllToolsPage.js, added 2026-09-22) is a client-rendered React page,
// not a standalone prerendered file like /guides or /about — it needs its own
// explicit handler for the same reason a tool rename needs one added to
// TOOL_IDS (see audit/REWRITE-INSTALL-KIT.md §7): the catch-all below only
// recognizes '/' and known tool ids, so an unlisted path like '/tools' falls
// through to its bottom branch and gets served with an HTTP 404 status —
// React Router still renders AllToolsPage client-side once the JS loads, but
// the wrong status code makes it a soft-404 to any crawler. Matches this
// param string too (Express path matching ignores the query string), so
// /tools?category=money hits this same handler.
app.get('/tools', (req, res) => {
  // Prerendered by scripts/prerender.js (2026-10-03) with this page's own head
  // and body; index.html is the HOMEPAGE variant, so it is only a fallback.
  const own = path.join(__dirname, '..', 'build', 'tools.html');
  res.sendFile(fs.existsSync(own) ? own : path.join(__dirname, '..', 'build', 'index.html'));
});

// /organizations (OrganizationsPage.js, added 2026-09-23) — same reasoning
// and same fix as /tools directly above: a client-rendered React route with
// no prerendered file needs an explicit handler, or the catch-all below
// serves it with a 404 status (soft-404 to crawlers) even though the SPA
// itself renders fine once the JS loads.
app.get('/organizations', (req, res) => {
  // Prerendered by scripts/prerender.js (2026-10-03) with this page's own head
  // and body; index.html is the HOMEPAGE variant, so it is only a fallback.
  const own = path.join(__dirname, '..', 'build', 'organizations.html');
  res.sendFile(fs.existsSync(own) ? own : path.join(__dirname, '..', 'build', 'index.html'));
});

// Per-category tool pages (/tools/{slug}, added 2026-09-22) — unlike /tools
// itself, these ARE real prerendered files (scripts/build-tools-category-
// pages.js writes build/tools/{slug}/index.html at build time, same shape as
// the guide hubs below), so this is a plain static serve, not the SPA-shell
// fallback the bare /tools route above uses. Listed explicitly rather than
// wildcarded — same reasoning as GUIDE_CATEGORIES below — so a category
// with no page yet (or a typo) 404s cleanly instead of serving nothing with
// a 200. Keep in sync with the `slug` field on every src/data/categoryMeta.js
// entry.
const TOOL_CATEGORIES = [
  'home-daily-life', 'travel-events', 'relationships', 'money', 'career',
  'health-wellness', 'conversations', 'learning',
  'ideas-diversions', 'decisions',
];
// Work & Meetings merged into Career and Business (owner, 2026-10-27).
app.get('/tools/work-meetings', (req, res) => res.redirect(301, '/tools/career'));
// Self & Reflection and Tasks dropped (owner, 2026-10-27); their tools moved to Home & Daily Life.
app.get('/tools/self-reflection', (req, res) => res.redirect(301, '/tools/home-daily-life'));
app.get('/tools/tasks', (req, res) => res.redirect(301, '/tools/home-daily-life'));
// Ideas & Imagination merged into Ideas & Diversions (owner, 2026-10-27).
app.get('/tools/ideas-imagination', (req, res) => res.redirect(301, '/tools/ideas-diversions'));
// Ideas & Diversions slug renamed from just-for-fun (owner, 2026-11-20).
app.get('/tools/just-for-fun', (req, res) => res.redirect(301, '/tools/ideas-diversions'));
TOOL_CATEGORIES.forEach(slug => {
  app.get(`/tools/${slug}`, (req, res) => {
    sendGuideIndexOr404(res, path.join(__dirname, '..', 'build', 'tools', slug, 'index.html'));
  });
});

app.get('/guides', (req, res) => {
  sendGuideIndexOr404(res, path.join(__dirname, '..', 'build', 'guides', 'index.html'));
});
app.get('/guides/by-tool', (req, res) => {
  sendGuideIndexOr404(res, path.join(__dirname, '..', 'build', 'guides', 'by-tool.html'));
});

// Per-category guide index pages
// Each /guides/{category} resolves to build/guides/{category}/index.html.
// Listed explicitly (rather than wildcard) so unknown categories fall through
// to a proper 404 instead of returning a misleading "OK" with empty content.
// Since 2026-10-24 these are the 14 tool categories (scripts/lib/guideCategories.js).
// Guides keep their folder URLs; only the hub pages moved. Old folder hubs
// whose slug is not a tool category's 301 to the hub that took their guides.
const { guideHubs, OLD_HUB_REDIRECTS } = require('../scripts/lib/guideCategories');
Object.entries(OLD_HUB_REDIRECTS).forEach(([from, to]) => {
  app.get(`/guides/${from}`, (req, res) => res.redirect(301, `/guides/${to}`));
});
const GUIDE_CATEGORIES = guideHubs().map(h => h.slug);
GUIDE_CATEGORIES.forEach(cat => {
  app.get(`/guides/${cat}`, (req, res) => {
    sendGuideIndexOr404(res, path.join(__dirname, '..', 'build', 'guides', cat, 'index.html'));
  });
});

app.use((req, res, next) => {
  // Only apply to non-API, non-static asset paths
  if (req.path.startsWith('/api') || req.path.includes('.')) return next();
  // Skip /guides/* — these are not tool IDs
  if (req.path === '/guides' || req.path.startsWith('/guides/')) return next();
  const slug = req.path.replace(/^\//, '').replace(/\/$/, '');
  if (!slug) return next();       // skip homepage
  // Normalize: lowercase + strip dashes for kebab-case matching.
  // /ego-killer → 'egokiller' lookup → matches 'EgoKiller'.
  // /Plant-Rescue (typo) → 'plantrescue' lookup → matches 'PlantRescue'.
  const canonical = toolIdMap[slug.toLowerCase().replace(/-/g, '')];
  if (canonical && canonical !== slug) {
    res.set('Cache-Control', 'no-store');
    return res.redirect(301, `/${canonical}`);
  }
  next();
});

// ── Startup diagnostics ──
console.log('📁 Current directory:', __dirname);
console.log('🔑 API Key loaded:', process.env.ANTHROPIC_API_KEY ? 'YES ✓' : 'NO ✗');
console.log('🌍 Environment:', IS_PRODUCTION ? 'PRODUCTION' : 'DEVELOPMENT');

// Log the resolved client IP for the first API POST after boot, so a wrong
// `trust proxy` hop count is caught (should be a real public client IP, not a
// Railway-internal 10.x / a single shared proxy address for everyone).
let loggedClientIp = false;
app.use('/api', (req, res, next) => {
  if (!loggedClientIp && req.method === 'POST') {
    loggedClientIp = true;
    console.log(`[trust-proxy] first client req.ip="${req.ip}" xff="${req.headers['x-forwarded-for'] || ''}" — verify this is a real client IP`);
  }
  next();
});

// (Health check moved to the very top — before the canonical redirect — so
// Railway's deploy probe can't be answered with a 301. See top of file.)

// ── Surge mode: a kind "busy" answer (lib/surge.js) ──
// A request that failed because the model API was overloaded answers 503
// { code: 'busy' } with a plain message instead of the route's generic 500;
// the browser waits and retries (src/hooks/useClaudeAPI.js).
const { busyMiddleware, surgeStatus } = require('./lib/surge');
app.use('/api', busyMiddleware);
app.get('/api/health/surge', (req, res) => res.json(surgeStatus()));
// Quality-audit freshness (lib/auditWatch.js): the date of the newest
// audit/QUALITY-AUDIT-*.md and whether it is older than the alert limit.
const { auditStatus, startAuditWatch } = require('./lib/auditWatch');
app.get('/api/health/audits', (req, res) => res.json(auditStatus()));
startAuditWatch();

// "The visitor" leaking into a reply becomes "you" (lib/voiceFix.js).
app.use('/api', require('./lib/voiceFix').voiceFixMiddleware);

// ── Mount all tool routes from /routes directory ──
const routes = require('./routes');
app.use('/api', routes);

// ── Dynamic endpoint listing (gated) ──
// Route enumeration is useful in dev but needlessly hands an attacker the full
// internal API map in production. Gate behind the metrics key there.
app.get('/api/endpoints', (req, res, next) => {
  if (IS_PRODUCTION) {
    const KEY = process.env.METRICS_KEY;
    if (!keyMatchesHdr(req.get('x-metrics-key'), KEY)) return res.status(404).end();
  }
  next();
}, (req, res) => {
  const routeList = [];
  app._router.stack.forEach(middleware => {
    if (middleware.route) {
      routeList.push({
        method: Object.keys(middleware.route.methods)[0].toUpperCase(),
        path: middleware.route.path,
      });
    } else if (middleware.name === 'router' && middleware.handle.stack) {
      middleware.handle.stack.forEach(handler => {
        if (handler.route) {
          routeList.push({
            method: Object.keys(handler.route.methods)[0].toUpperCase(),
            path: '/api' + handler.route.path,
          });
        }
      });
    }
  });
  res.json({ endpoints: routeList, count: routeList.length });
});

// ── Consolidated-guide redirects — RETIRED 2026-07-31 ──
// This middleware used to 301 every non-keep-list guide URL to a condensed
// summary anchored on the category hub. The pages themselves were always built
// and deployed (all 552 are on disk); only this interception stood between a
// reader and the guide. The result was that ~80% of the links on
// /guides/by-tool were labelled as guides but landed on a 3-line summary.
//
// Guides now follow the SAME policy as tools (see prerender.js): the page stays
// fully live for users, and non-keep-list guides carry
// <meta name="robots" content="noindex"> so the search footprint stays exactly
// as small as before. The hub summaries remain as an overview and link through
// to the full guide.
//
// Kept as dead code, disabled, so the rationale survives with the mechanism —
// re-enabling it would silently re-break the by-tool page.
const KEEP_LIST = (() => {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'guides', 'keep-list.json'), 'utf8'));
    const set = new Set();
    for (const [cat, slugs] of Object.entries(data.keep)) slugs.forEach(sl => set.add(`${cat}/${sl}`));
    return set;
  } catch (e) {
    console.error('keep-list.json missing/unreadable — consolidated-guide redirects disabled:', e.message);
    return null;
  }
})();
const CONSOLIDATED_GUIDE_REDIRECTS = false; // see the note above — do not re-enable
if (KEEP_LIST && CONSOLIDATED_GUIDE_REDIRECTS) {
  const GUIDE_ARTICLE = /^\/guides\/([a-z-]+)\/([a-z0-9-]+?)(\.html)?$/;
  app.use((req, res, next) => {
    const m = req.path.match(GUIDE_ARTICLE);
    if (!m) return next();
    const [, cat, slug] = m;
    if (!GUIDE_CATEGORIES.includes(cat)) return next();
    if (KEEP_LIST.has(`${cat}/${slug}`)) return next();
    return res.redirect(301, `/guides/${cat}#${slug}`);
  });
}

// ── security.txt (RFC 9116) ──
// express.static ignores dot-directories, so /.well-known needs an explicit
// route. The bare /security.txt alias is the RFC's legacy fallback location.
const SECURITY_TXT = path.join(__dirname, '..', 'public', '.well-known', 'security.txt');
app.get(['/.well-known/security.txt', '/security.txt'], (req, res) => {
  res.type('text/plain').sendFile(SECURITY_TXT);
});

// ── Serve static build assets ──
// Hoisted out of the IS_PRODUCTION block so /guides/{category}/{slug} works
// in dev too (so we can locally test the guide URLs we just enabled).
// extensions: ['html'] serves prerendered flat files at clean URLs:
//   /SpiralStopper → build/SpiralStopper.html
//   /guides/workplace/how-to-stop-email-anxiety → build/guides/workplace/how-to-stop-email-anxiety.html
app.use(express.static(path.join(__dirname, '..', 'build'), {
  redirect: false,
  extensions: ['html'],
  setHeaders: (res, filePath) => {
    if (filePath.includes(path.sep + 'guides' + path.sep) && filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=86400');
    }
  },
}));

// ── Shared-result preview card (/r/:id/card.png) ──
// The link carries the result (src/utils/shareEncode.js), so the card is
// drawn from the same payload: the first part the visitor ticked, under the
// tool's name. Same id, same picture, so it caches forever. Text the card's
// fonts can't draw (Arabic, CJK…) gets the tool's own card instead.
const { renderCard, canDraw, clip, clean, firstSentence } = require('./lib/shareCard');
const { TOOL_CATALOG } = require('./lib/toolCatalog');
const TOOL_OG_SLUGS = require('../src/data/tool-og-slugs.json');
function decodeSharePayload(id) {
  try {
    const json = Buffer.from(String(id).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const p = JSON.parse(json);
    const tool = p && TOOL_CATALOG.find(t => t.id === p.t);
    const part = Array.isArray(p.p) && p.p.find(x => Array.isArray(x) && typeof x[1] === 'string' && x[1].trim());
    return tool && part ? { tool, label: typeof part[0] === 'string' ? part[0] : '', text: part[1] } : null;
  } catch (_) { return null; }
}
const cardCache = new Map(); // shortcut: in-memory, lost on restart; fine while cards are cheap to redraw
app.get('/r/:id/card.png', rateLimit({ perMinute: 30, perDay: 1000 }, 'card:'), async (req, res) => {
  const s = req.params.id.length <= 9000 && decodeSharePayload(req.params.id);
  if (!s) return res.redirect(302, '/og/default.png?v=2');
  if (!canDraw(s.tool.title, s.label, s.text)) {
    const slug = TOOL_OG_SLUGS[s.tool.id];
    return res.redirect(302, slug ? `/og/${slug}.png` : '/og/default.png?v=2');
  }
  try {
    let png = cardCache.get(req.params.id);
    if (!png) {
      png = await renderCard({ kicker: s.tool.title, label: s.label, headline: s.text });
      if (cardCache.size >= 300) cardCache.delete(cardCache.keys().next().value);
      cardCache.set(req.params.id, png);
    }
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Robots-Tag': 'noindex' });
    res.send(png);
  } catch (err) {
    console.error('share card failed:', err.message);
    res.redirect(302, '/og/default.png?v=2');
  }
});

// ── Serve React build (production) ──
if (IS_PRODUCTION) {
  // ── Trailing slash redirect — must be before catch-all ──
  // Prerendered tool pages are now flat files (build/ToolName.html) rather than
  // directories (build/ToolName/index.html), so static servers have no slash
  // variant to serve. This middleware handles any slash URLs that Google or
  // external links may have cached, redirecting them to the canonical form.
  app.use((req, res, next) => {
    if (req.path !== '/' && req.path.endsWith('/')) {
      const slug = req.path.slice(1, -1); // strip leading / and trailing /
      const canonical = toolIdMap[slug.toLowerCase()];
      const cleanPath = canonical ? `/${canonical}` : req.path.slice(0, -1);
      const query = req.url.slice(req.path.length);
      return res.redirect(301, cleanPath + query);
    }
    next();
  });

  // Shared results (/r/:id, /verdict/:id) carry the result in the link and
  // render client-side. 200 so link previews work; noindex because each one
  // is a visitor's own result, not a page for search.
  // /r/:id swaps the page's preview tags for this result: its card, and
  // the tool and first part as title and description.
  let indexHtml = null;
  const esc = v => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  app.get(['/r/:id', '/verdict/:id'], (req, res) => {
    res.set('X-Robots-Tag', 'noindex');
    const s = req.path.startsWith('/r/') && req.params.id.length <= 9000 && decodeSharePayload(req.params.id);
    if (!s) return res.sendFile(path.join(__dirname, '..', 'build', 'index.html'));
    if (!indexHtml) indexHtml = fs.readFileSync(path.join(__dirname, '..', 'build', 'index.html'), 'utf8');
    // Title is the visitor's own opening sentence, as a person would title a
    // post; the product name is already on the card.
    const url = `https://deftbrain.com/r/${req.params.id}`;
    const text = clean(s.text);
    const lead = firstSentence(s.text, 110) || clean(s.label) || s.tool.title;
    const title = esc(lead);
    const rest = text.startsWith(lead.replace(/…$/, '')) ? text.slice(lead.replace(/…$/, '').length).trim() : text;
    const desc = esc(clip(rest, 200) || clean(s.label) || s.tool.title);
    const img = esc(`${url}/card.png`);
    const html = indexHtml
      .replace(/(<meta property="og:title" content=")[^"]*/, `$1${title}`)
      .replace(/(<meta name="twitter:title" content=")[^"]*/, `$1${title}`)
      .replace(/(<meta property="og:description" content=")[^"]*/, `$1${desc}`)
      .replace(/(<meta name="twitter:description" content=")[^"]*/, `$1${desc}`)
      .replace(/(<meta property="og:url" content=")[^"]*/, `$1${esc(url)}`)
      .replace(/(<meta property="og:image" content=")[^"]*/, `$1${img}`)
      .replace(/(<meta name="twitter:image" content=")[^"]*/, `$1${img}`);
    res.type('html').send(html);
  });

  // Co-branded partner pages (/for/<partner>, PartnerPage.js). Same file the
  // client reads, so a known partner answers 200 and anything else a real 404.
  // noindex either way: these repeat public tool pages for one audience.
  // /for/<consortium>/<member> too (backend/lib/partners.js).
  const { resolvePartner } = require('./lib/partners');
  // The partner's usage report and Admin pages (PartnerMetrics.js,
  // PartnerAdmin.js); numbers come from the API, never this HTML. Before the
  // member route, which would read "metrics" or "admin" as a member.
  app.get(['/for/:partner/metrics', '/for/:partner/:member/metrics', '/for/:partner/admin', '/for/:partner/admin/:item', '/for/:partner/:member/admin', '/for/:partner/:member/admin/:item'], (req, res) => {
    res.set('X-Robots-Tag', 'noindex');
    // /for/<p>/admin/metrics also matches /for/<p>/<member>/metrics with member "admin".
    const member = req.params.member === 'admin' ? undefined : req.params.member;
    const p = resolvePartner(member ? `${req.params.partner}/${member}` : req.params.partner);
    res.status(p && !p.retired ? 200 : 404).sendFile(path.join(__dirname, '..', 'build', 'index.html'));
  });
  app.get(['/for/:partner', '/for/:partner/:member'], (req, res) => {
    res.set('X-Robots-Tag', 'noindex');
    const p = resolvePartner(req.params.member ? `${req.params.partner}/${req.params.member}` : req.params.partner);
    // A partnership that ended keeps its address alive: printed handouts and
    // QR codes forward to the public catalog instead of dead-ending.
    if (p && p.retired) return res.redirect(301, '/tools');
    res.status(p ? 200 : 404).sendFile(path.join(__dirname, '..', 'build', 'index.html'));
  });

  // Partner Center (/partners, /partners/<page>; PartnerCenter.js). Pages come
  // from the same JSON the client reads. noindex: working materials for
  // partners; the indexable sales page is /organizations.
  const PARTNER_CENTER = require('../src/data/partnerCenter.json');
  // Partner usage report, by report code (PartnerReportPage.js); the report
  // comes from POST /api/partner-report, never from this HTML.
  app.get('/partners/report', (req, res) => {
    res.set('X-Robots-Tag', 'noindex');
    res.sendFile(path.join(__dirname, '..', 'build', 'index.html'));
  });
  // Retired 2026-12-03: the one-page examples, the launch kit and the tool
  // chooser are all in the example partner site now (PartnerAdmin.js).
  app.get(['/partners/examples', '/partners/launch-kit'], (req, res) => res.redirect(301, '/for/example-cu/admin'));
  app.get('/partners/choose-tools', (req, res) => res.redirect(301, '/for/example-cu/admin/partner-page'));
  app.get(['/partners', '/partners/:page'], (req, res) => {
    res.set('X-Robots-Tag', 'noindex');
    const known = !req.params.page || PARTNER_CENTER.pages.includes(req.params.page);
    res.status(known ? 200 : 404).sendFile(path.join(__dirname, '..', 'build', 'index.html'));
  });
  // Organization pricing, by access code (OrgPricingPage.js); the prices come
  // from POST /api/pricing-access, never from this HTML.
  app.get('/organizations/pricing', (req, res) => {
    res.set('X-Robots-Tag', 'noindex');
    res.sendFile(path.join(__dirname, '..', 'build', 'index.html'));
  });
  app.get('/partners/packages/:pkg', (req, res) => {
    res.set('X-Robots-Tag', 'noindex');
    const known = PARTNER_CENTER.packages.some(p => p.id === req.params.pkg);
    res.status(known ? 200 : 404).sendFile(path.join(__dirname, '..', 'build', 'index.html'));
  });

  app.get('*', (req, res) => {
    const slug = req.path.replace(/^\//, '');
    const canonical = slug ? toolIdMap[slug.toLowerCase()] : null;

    // If case doesn't match, redirect — never serve at the wrong URL
    if (canonical && canonical !== slug) {
      res.set('Cache-Control', 'no-store');
      return res.redirect(301, `/${canonical}`);
    }

    // Case already correct — serve prerendered flat file if it exists
    if (canonical) {
      const prerendered = path.join(__dirname, '..', 'build', `${canonical}.html`);
      if (fs.existsSync(prerendered)) return res.sendFile(prerendered);
    }

    // Homepage: serve React app with 200 OK
    if (req.path === '/') {
      return res.sendFile(path.join(__dirname, '..', 'build', 'index.html'));
    }

    // Anything else falling through here was not matched by static files,
    // explicit guide routes, retired-tool slugs, or known tool IDs — serve
    // the React app with HTTP 404 status. React Router's catch-all renders
    // <NotFound />. The 404 status prevents soft-404s in Google Search Console.
    res.status(404).sendFile(path.join(__dirname, '..', 'build', 'index.html'));
  });
}

// ── Global error handler ──
app.use((err, req, res, _next) => {
  // Oversized/malformed request bodies (from the tiered express.json limits)
  // are the client's fault — answer 413/400, not a scary 500.
  if (err.type === 'entity.too.large' || err.status === 413) {
    return res.status(413).json({ error: 'That upload is too large.' });
  }
  if (err.type === 'entity.parse.failed' || err.status === 400) {
    return res.status(400).json({ error: 'Invalid request body.' });
  }
  console.error('Server error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// ── Start ──
const server = app.listen(PORT, () => {
  console.log(`\n🚀 Server running on port ${PORT} — startup OK`);
  console.log(`📡 Hit /api/endpoints for a full route listing\n`);

  // Model liveness check at boot — a retired model becomes a LOUD log line here
  // (and /api/health/models flips to 503), instead of a user's silent 500.
  // Prod always; local dev only with CHECK_MODELS=1 (avoids token churn on
  // every nodemon restart). Non-blocking — never delays or fails startup.
  if (IS_PRODUCTION || process.env.CHECK_MODELS) {
    checkModels().then(s => {
      if (s.allOk) console.log(`[model-check] ✓ all ${s.results.length} models live: ${s.results.map(r => r.model).join(', ')}`);
      else console.error(`[model-check] ✗✗✗ RETIRED MODEL(S): ${s.retired.join(', ')} — fix backend/lib/models.js or set MODEL_* env vars NOW. ${JSON.stringify(s.results)}`);
    }).catch(e => console.error('[model-check] check failed:', e.message));
  }
});
// Keep-alive connections (Railway's proxy holds them) can make server.close()
// hang past Railway's SIGKILL deadline, so the "graceful" exit never lands and
// Railway reports a crash. Cap idle sockets short so close() resolves fast.
server.keepAliveTimeout = 5000;
server.headersTimeout = 6000;

// Graceful shutdown. Railway SIGTERMs the old container at each deploy cutover;
// we must exit 0 BEFORE Railway's SIGKILL, or it emails a false "Deploy
// Crashed!". server.close() stops new connections and exits once the answers
// already being written finish — a tool run takes 10-120s, and a 2.5s cutoff
// dropped every one in flight at each deploy. The backstop follows Railway's
// draining time (RAILWAY_DEPLOYMENT_DRAINING_SECONDS, set on the service) less
// 5s, so we still exit before the SIGKILL; unset, it stays at 2.5s.
const DRAIN_S = Number(process.env.RAILWAY_DEPLOYMENT_DRAINING_SECONDS) || 0;
const SHUTDOWN_GRACE_MS = DRAIN_S > 10 ? (DRAIN_S - 5) * 1000 : 2500;
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received — waiting up to ${SHUTDOWN_GRACE_MS / 1000}s for answers in progress, then exit 0`);
  server.close(() => process.exit(0));
  server.closeIdleConnections(); // idle keep-alive sockets would otherwise hold close() open
  setTimeout(() => { console.log('shutdown grace elapsed — forcing exit 0'); process.exit(0); }, SHUTDOWN_GRACE_MS).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));

// Make any REAL crash visible in Railway logs (with a stack) instead of a
// silent non-zero exit. An unhandled promise rejection would otherwise crash
// the process on Node 15+ (→ "Deploy Crashed"); log it and keep serving — one
// bad request must not take the server down.
process.on('unhandledRejection', (reason) => {
  console.error('⚠️  unhandledRejection (logged, server continues):', reason && reason.stack ? reason.stack : reason);
});
process.on('uncaughtException', (err) => {
  console.error('⚠️  uncaughtException:', err && err.stack ? err.stack : err);
  // Truly unknown state — exit non-zero so Railway restarts, but now the log
  // above names the cause. (Distinct from the clean SIGTERM exit 0 above.)
  process.exit(1);
});
