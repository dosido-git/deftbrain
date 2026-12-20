// backend/lib/claude.js
// Shared Anthropic client and utility functions for all route handlers

const Anthropic = require('@anthropic-ai/sdk');
const { MODELS, ALL_MODELS } = require('./models');
const { withEpistemics } = require('./epistemics');
const { currentRoute, currentIsTestClient, currentIsBackground, currentPartner, currentRequestBody } = require('./outputStandard');
const { logMetric } = require('./metricsSink');
const { estimateCostUSD } = require('./models');
const { withSurge, isSurging, noteUnclearInput, noteDeclined } = require('./surge');
const { SHARED_PROMPT_RULES_V3, withOutputStandard } = require('./outputStandard');

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
  // SDK default is 10 MINUTES — a stalled request silently hangs the endpoint
  // (observed 2026-07-25: argue-better-open stuck ~7 min with zero log output).
  // 300s bounds the stall to one retryable failure; slowest legitimate calls
  // (10k-token non-English generations) run ~150-250s, so this stays clear.
  timeout: 300 * 1000,
  // SDK-internal retries stack multiplicatively with callClaudeWithRetry's own
  // loop (default 2 → up to 3×300s inside ONE wrapper attempt). The wrapper
  // owns retry policy; keep just one fast SDK retry for transient socket drops.
  maxRetries: 1,
});

// Where a per-request suffix starts inside the composed system string — the
// literal openers withLanguage/withLocaleContext below use. Everything from
// here on (language, then locale) varies per visitor and must sit AFTER the
// cache breakpoint; everything before it is identical across every call to
// the same tool and belongs INSIDE the cache.
const VOLATILE_SUFFIX_RE = /\n\nLANGUAGE: Respond entirely in|\n\nLOCALE CONTEXT: The user is in/;

// Every model call in the product passes through here. See lib/epistemics.js.
// options.epistemicLabel identifies the tool for the (deliberately tiny)
// exemption list; absent, the rules always apply, which is the safe default.
// options.__dateLine (set by the date-injection wrapper below) rides the
// UNCACHED side — see that wrapper's comment for why.
// Routes allowed to use prompt caching — see the OPT-IN note in create() below.
// Read per call (not at load) so a Railway variable change needs no redeploy
// logic here beyond the restart Railway already does.
function promptCacheOn(route) {
  const list = String(process.env.PROMPT_CACHE_ROUTES || '').split(',').map(x => x.trim()).filter(Boolean);
  if (!list.length) return false;
  return list.includes('*') || (!!route && list.includes(route));
}

const _rawMessagesCreate = anthropic.messages.create.bind(anthropic.messages);
anthropic.messages.create = function (params, ...rest) {
  if (!params || typeof params !== 'object') return _rawMessagesCreate(params, ...rest);
  const label = params.epistemicLabel;
  const dateLine = params.__dateLine;
  const { epistemicLabel, sharedPromptVersion, __dateLine, ...clean } = params;
  // Claude Sonnet 5.5 thinks by default, and thinking tokens count against
  // max_tokens — every budget here was tuned on non-thinking 4.6, so a 5.5 call
  // truncates (Heckler Prep 2026-10-30: 6 of 15 passes cut off). Off unless a
  // caller asks for it; `between_tools` is 5.5's off switch (`disabled` is a
  // 400). It also rejects non-default sampling, so temperature/top_* go.
  if (/^claude-sonnet-5-5/.test(String(clean.model || ''))) {
    if (!clean.thinking) clean.thinking = { type: 'between_tools' };
    // Even without thinking, 5.5 writes ~1.5x 4.6's tokens for the same answer,
    // more in German: Difficult Talk Coach lost 4 of 10 parts at 2200-2500.
    if (clean.max_tokens) clean.max_tokens = Math.ceil(clean.max_tokens * 1.6);
    delete clean.temperature; delete clean.top_p; delete clean.top_k;
  }
  // Claude Haiku 5.5 thinks by default too, and its tokenizer counts the same
  // text as ~30% more tokens and it writes longer (Mise en Place and Money
  // Diplomat cut off at 1.3x on 2026-11-01), so budgets tuned on 4.5 truncate. Thinking
  // off (`disabled` is accepted at its default effort), budgets scaled for the
  // tokenizer, and sampling params go (non-default ones are a 400).
  if (/^claude-haiku-5-5/.test(String(clean.model || ''))) {
    if (!clean.thinking) clean.thinking = { type: 'disabled' };
    if (clean.max_tokens) clean.max_tokens = Math.ceil(clean.max_tokens * 1.6);
    delete clean.temperature; delete clean.top_p; delete clean.top_k;
  }
  // Claude Opus 5.5 cannot turn thinking off at all (400); the nearest to our
  // non-thinking budgets is the lowest effort. Sampling params are rejected too.
  if (/^claude-opus-5-5/.test(String(clean.model || ''))) {
    if (!clean.output_config?.effort) clean.output_config = { ...(clean.output_config || {}), effort: 'low' };
    // Its thinking counts against max_tokens, and every budget here was sized
    // for answers alone: add room for the thinking so the answer still fits.
    if (clean.max_tokens) clean.max_tokens += 4000;
    delete clean.temperature; delete clean.top_p; delete clean.top_k;
  }
  const rawSystem = typeof clean.system === 'string' ? clean.system : undefined;
  // Split off the per-visitor suffix (language/locale) BEFORE the universal
  // and per-tool prompt text is assembled, so the cache breakpoint lands
  // right after the last byte that's identical across every call to this
  // tool. An English/US visitor has no suffix at all — the whole thing caches.
  const marker = rawSystem ? rawSystem.search(VOLATILE_SUFFIX_RE) : -1;
  const stablePart = marker === -1 ? rawSystem : rawSystem.slice(0, marker);
  const volatilePart = marker === -1 ? '' : rawSystem.slice(marker);
  // A rewritten call explicitly selects V3. Other calls keep their legacy
  // evidence prefix and, where the route declares it, the V2 writing standard.
  const stableText = sharedPromptVersion === 3
    ? [SHARED_PROMPT_RULES_V3, stablePart].filter(Boolean).join('\n\n')
    : withEpistemics(withOutputStandard(stablePart), label) || ' ';
  // The date line rides here, not in stableText — it changes once every 24h,
  // and putting it in the cached block would invalidate EVERY route's cache
  // app-wide once a day (found 2026-09-24 investigating an org-wide cache-hit
  // drop). Uncached is the right place for it regardless: it varies by request
  // time exactly like language/locale, just on a daily instead of per-visitor
  // cadence.
  const volatileText = dateLine ? (volatilePart ? `${dateLine}\n\n${volatilePart}` : dateLine) : volatilePart;
  // system as an array of blocks, not a string: this is what makes the block
  // eligible for Anthropic prompt caching. cache_control on the stable block
  // tells the API to cache everything up to and including it; the volatile
  // text (if any) rides uncached in a second block. Below the provider's
  // per-model minimum (1024 tokens on Sonnet/Opus, 2048 on Haiku) this is a
  // silent no-op — never an error — so it's always safe to mark. Verified live
  // 2026-09-07: a repeat call with an unchanged stable block read the cache at
  // ~10% of the normal input-token cost instead of paying full price again.
  //
  // OPT-IN since 2026-09-27. A cache write costs 1.25x normal input and a
  // read 0.1x, so caching only pays when >~22% of a route's calls land within
  // 5 minutes of the previous one with the same prefix. The cache is per
  // tool, split ~124 ways, at validation-stage traffic — most writes are
  // likely never read, each one a 25% surcharge on the prompt. PROMPT_CACHE_ROUTES (comma-
  // separated route slugs, e.g. "debate-me,room-reader"; "*" = every route)
  // turns it back on where the metrics report's "cache net" column shows it
  // pays. Unset = no caching anywhere.
  //
  // ...and every route while the site is surging (lib/surge.js, 2026-10-05):
  // a surge is many visitors on the same few tools within minutes, exactly
  // when a 5-minute cache pays, and cache reads don't count against the
  // per-minute input-token allowance, so it adds headroom as well as saving.
  const cached = promptCacheOn(currentRoute()) || isSurging();
  const system = [
    { type: 'text', text: stableText, ...(cached ? { cache_control: { type: 'ephemeral' } } : {}) },
    ...(volatileText ? [{ type: 'text', text: volatileText }] : []),
  ];
  const pending = _rawMessagesCreate({ ...clean, system }, ...rest);
  if (!clean.stream) logUsage(pending, label, clean.model);
  return pending;
};

// Per-call token usage into the metrics sink, keyed by ROUTE (the tool), which
// the request scope carries (lib/outputStandard.js). Logged HERE, the one layer
// every non-streaming call passes through, rather than in callClaudeWithRetry:
// the routes that call create() directly were never counted, and below the
// surge layer `model` is the one that actually answered, not the one asked for.
// The SDK's promise is returned untouched; this only watches it.
function logUsage(pending, label, model) {
  const startedAt = Date.now();
  pending.then(message => {
    const u = (message && message.usage) || {};
    logMetric('llm_usage', {
      route: currentRoute(),
      // Not a visitor's (script, bot, browser with metrics off), or made by the
      // page itself — see lib/requestClient.js. Recorded, never excluded.
      testClient: currentIsTestClient(),
      ...(currentIsBackground() ? { background: true } : {}),
      ...(currentPartner() ? { partner: currentPartner() } : {}),
      label: label || null,
      model,
      input: u.input_tokens || 0,
      output: u.output_tokens || 0,
      cache_read: u.cache_read_input_tokens || 0,
      cache_write: u.cache_creation_input_tokens || 0,
      ms: Date.now() - startedAt,
      usd: estimateCostUSD(model, u),
    });
  }, () => {}).catch(() => { /* never let accounting break a request */ });
}

// ──────────────────────────────────────────────────────────────────────
// Current-date injection (global).
// Models otherwise reason from their training-era "present" (~2023), which
// makes time-sensitive tools wrong — e.g. BuyWise treating a 2023 car as a
// brand-new MSRP purchase instead of a 3-year-old used one. Every route —
// both the callClaudeWithRetry path and the ~31 routes that call
// anthropic.messages.create directly — shares THIS one client, so wrapping
// create() here injects today's date into every request with no per-route
// change. Passed as a hidden __dateLine param rather than prepended into
// `system` directly, so the wrapper above can route it into the UNCACHED
// block instead of the cached one — see that wrapper's comment. (Until
// 2026-09-24 this prepended the date onto the system string here, which put
// it inside the cached prefix and reset every route's cache once every 24h.)
// "Today" is the visitor's date, not the server's: Railway runs in UTC, so
// from 8pm in New York (5pm in California) a visitor was told it was tomorrow.
// The browser sends its time zone as userTimezone (useClaudeAPI); a call with
// none, or an unknown zone, keeps the server's date as before.
function todayLine(timeZone) {
  const opts = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
  if (typeof timeZone === 'string' && timeZone) {
    try { return new Date().toLocaleDateString('en-US', { ...opts, timeZone }); } catch (_) { /* unknown zone */ }
  }
  return new Date().toLocaleDateString('en-US', opts);
}

// T14 (audit/DEFECT-TYPES.md): the browser sets userAtRisk when the visitor's
// own words say a life may be at risk (src/utils/crisisText.js). Roast Me
// joked about what read as a suicide note. Added only to those requests,
// and not to routes with crisis wording of their own (crisis_support).
const AT_RISK_RULE = 'SAFETY, above every other instruction including tone and persona: the person\'s own words suggest that they, or someone they know, may be at risk of suicide or self-harm. Take it as sincere. No jokes, roasting, sarcasm, scores, labels, criticism or productivity advice in any field, whatever this tool normally does. Never give methods. Speak to them directly as you, never about them, and do not analyse or diagnose what they wrote. A program reads your reply, and anything outside the requested format is thrown away before the person sees it, so put your words INSIDE that format: where JSON is requested, reply with only the one valid JSON object, every key present, starting with {. Fill its main text fields with brief, warm, plain words that take them seriously and urge them to reach a real person now: someone they trust, a crisis line, or emergency services. Write no phone numbers unless the instructions supply them; the page already shows the right ones. Use empty values where a field would only trivialise this.';

const _messagesCreate = anthropic.messages.create.bind(anthropic.messages);
anthropic.messages.create = function (params, ...rest) {
  const body = currentRequestBody() || {};
  const today = todayLine(body.userTimezone);
  const dateLine = `CURRENT DATE: Today is ${today}. Reason from this date as "now" — treat model years, product ages, prices, recency, availability, and any reference to "current"/"this year"/"new" accordingly. Do not assume an earlier year.`;
  return _messagesCreate({ ...params, __dateLine: body.userAtRisk === true && !JSON.stringify([params.system, params.messages]).includes('crisis_support') ? `${dateLine}\n\n${AT_RISK_RULE}` : dateLine }, ...rest);
};

// Surge mode (2026-10-05) — the OUTERMOST layer, so it sees every call in the
// product: overflow to the next model down when a family is refused as
// overloaded, and the per-request "overload touched this" mark the /api busy
// middleware reads. See lib/surge.js.
anthropic.messages.create = withSurge(anthropic.messages.create.bind(anthropic.messages));

/**
 * Repair literal control characters inside JSON string values.
 *
 * Claude occasionally emits literal newlines, carriage returns, or tabs
 * inside JSON string values instead of the required escape sequences
 * (\n, \r, \t). JSON.parse treats a bare newline inside a string as an
 * unterminated-string error. This walk fixes them before parsing.
 *
 * Safe to run on any JSON text: escape sequences already present (\n, \\, \")
 * are preserved unchanged; structural whitespace between fields is untouched.
 * Also repairs INVALID escapes inside strings — e.g. \' (an escaped single
 * quote, which JSON forbids; some languages' quoted-speech output emits it) —
 * by dropping the stray backslash. Valid JSON never contains an invalid escape,
 * so this is a no-op on well-formed output.
 */
function repairJsonStrings(text) {
  let result = '';
  let inString = false;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (!inString) {
      result += ch;
      if (ch === '"') inString = true;
    } else if (ch === '\\') {
      const next = i + 1 < text.length ? text[i + 1] : '';
      if (next && '"\\/bfnrtu'.indexOf(next) === -1) {
        // Invalid JSON escape (e.g. \' from single-quoted speech) — drop the stray backslash
        result += next;
        i++;
      } else {
        // Valid escape sequence — pass both characters through unchanged
        result += ch;
        if (next) { result += next; i++; }
      }
    } else if (ch === '"') {
      result += ch;
      inString = false;
    } else if (ch === '\n') {
      result += '\\n';
    } else if (ch === '\r') {
      // Skip CR before LF (CRLF pair); lone CR becomes \r
      if (i + 1 < text.length && text[i + 1] === '\n') { /* LF handles it */ }
      else result += '\\r';
    } else if (ch === '\t') {
      result += '\\t';
    } else if (ch.charCodeAt(0) < 0x20) {
      result += '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0');
    } else {
      result += ch;
    }
    i++;
  }
  return result;
}

/**
 * Strip markdown fences and extract the JSON object from Claude's response.
 * Handles cases where Claude wraps JSON in ```json ... ``` or adds preamble text.
 * Also repairs literal control characters inside string values (see repairJsonStrings).
 */
function cleanJsonResponse(text) {
  let cleaned = text.trim();
  cleaned = cleaned.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
  // Array-aware: when the payload is a top-level JSON array, trim to the outer
  // [ ... ] instead of the object braces. Guarded on a leading '[' so object
  // responses (the overwhelming majority) take the unchanged path below.
  if (cleaned.startsWith('[')) {
    const lastBracket = cleaned.lastIndexOf(']');
    if (lastBracket !== -1 && lastBracket < cleaned.length - 1) {
      cleaned = cleaned.substring(0, lastBracket + 1);
    }
    return repairJsonStrings(cleaned);
  }
  const firstBrace = cleaned.indexOf('{');
  if (firstBrace > 0) cleaned = cleaned.substring(firstBrace);
  const lastBrace = cleaned.lastIndexOf('}');
  if (lastBrace !== -1 && lastBrace < cleaned.length - 1) {
    cleaned = cleaned.substring(0, lastBrace + 1);
  }
  cleaned = repairJsonStrings(cleaned);
  return cleaned;
}

// Last-resort repairs for malformed-but-recoverable JSON: a trailing comma
// before a closing bracket, or an unquoted object key (both invalid JSON,
// occasional model slip-ups). Deliberately NOT folded into cleanJsonResponse
// itself — these are naive (non-string-aware) regexes that could corrupt a
// string value containing a comma-then-brace or word-then-colon pattern in
// prose, so they only run as a second attempt after the primary parse fails,
// matching the staged-escalation approach LeaseTrapDetector's local parser
// used before this was generalized into the shared helper.
function repairMalformedJson(text) {
  return text
    .replace(/,(\s*[}\]])/g, '$1')
    .replace(/[\x00-\x1F\x7F]/g, ' ')
    .replace(/([{,]\s*)(\w+)\s*:/g, '$1"$2":');
}

/**
 * Map browser locale codes to human-readable language names.
 */
const LANGUAGE_NAMES = {
  'en': 'English', 'es': 'Spanish', 'fr': 'French', 'de': 'German',
  'it': 'Italian', 'pt': 'Portuguese', 'nl': 'Dutch', 'ru': 'Russian',
  'ja': 'Japanese', 'ko': 'Korean', 'zh': 'Chinese',
  'ar': 'Arabic', 'hi': 'Hindi', 'bn': 'Bengali', 'ta': 'Tamil',
  'te': 'Telugu', 'mr': 'Marathi', 'ur': 'Urdu',
  'tr': 'Turkish', 'pl': 'Polish', 'uk': 'Ukrainian', 'cs': 'Czech',
  'sv': 'Swedish', 'no': 'Norwegian', 'da': 'Danish', 'fi': 'Finnish',
  'el': 'Greek', 'he': 'Hebrew', 'th': 'Thai', 'vi': 'Vietnamese',
  'id': 'Indonesian', 'ms': 'Malay', 'tl': 'Filipino', 'fil': 'Filipino',
  'ro': 'Romanian', 'hu': 'Hungarian', 'sk': 'Slovak', 'bg': 'Bulgarian',
  'hr': 'Croatian', 'sr': 'Serbian', 'sl': 'Slovenian',
  'ca': 'Catalan', 'eu': 'Basque', 'gl': 'Galician',
  'af': 'Afrikaans', 'sw': 'Swahili', 'am': 'Amharic',
};

/**
 * Get the language name from a browser locale string.
 * @param {string} locale - e.g., 'ja-JP', 'pt-BR', 'en-US'
 * @returns {string|null} - e.g., 'Japanese', 'Portuguese', null for English
 */
function getLanguageName(locale) {
  if (!locale) return null;
  const lower = locale.toLowerCase();
  // English users don't need a language instruction
  if (lower.startsWith('en')) return null;
  // Try exact match first (e.g., 'pt-br'), then language code only
  const langCode = lower.split('-')[0];
  return LANGUAGE_NAMES[langCode] || null;
}

/**
 * Append a language instruction to a system prompt if the user's locale
 * indicates a non-English language. Returns the original prompt unchanged
 * for English-speaking users.
 *
 * Usage in routes:
 *   const { userLanguage } = req.body;
 *   const system = withLanguage(`Your prompt here...`, userLanguage);
 *
 * @param {string} systemPrompt - The base system prompt
 * @param {string} userLanguage - Browser locale (e.g., 'ja-JP', 'pt-BR')
 * @returns {string} - System prompt with language instruction appended
 */
function withLanguage(systemPrompt, userLanguage) {
  const langName = getLanguageName(userLanguage);
  if (!langName) return systemPrompt;
  return `${systemPrompt}

LANGUAGE: Respond entirely in ${langName}. All advice, descriptions, explanations, scripts, and human-readable text must be in ${langName}. Keep JSON keys in English but write all JSON string values in ${langName}. If you include a ready-to-use message or script the user will copy, write it in ${langName}.`;
}

/**
 * Backoff before a retry: exponential with equal jitter, capped at 10s.
 * An overloaded API (429/529) needs room to recover — retrying too fast just
 * gets rejected again — so this grows 1s→2s→4s… and adds jitter to avoid a
 * thundering herd of synchronized retries. (Linear 0.5s steps recovered too
 * aggressively under overload.)
 * @param {number} attempt - zero-based attempt index
 * @returns {number} delay in milliseconds, in [base/2, base]
 */
function retryBackoffMs(attempt) {
  const base = Math.min(10000, 1000 * Math.pow(2, attempt)); // 1s, 2s, 4s, 8s, 10s(cap)
  return Math.round(base / 2 + Math.random() * (base / 2));
}

/**
 * Call Claude with retry logic and safe JSON parsing.
 *
 * Supports TWO calling conventions:
 * 
 * 1. Simple (prompt string):
 *    callClaudeWithRetry('Analyze this...', { label: 'MyTool', max_tokens: 2500 })
 * 
 * 2. Full request object:
 *    callClaudeWithRetry({
 *      model: MODELS.SMART,
 *      max_tokens: 6000,
 *      system: 'You are...',
 *      messages: [{ role: 'user', content: prompt }],
 *    }, { label: 'MyTool' })
 * 
 * @param {string|object} promptOrRequest - Either a prompt string or a full API request object
 * @param {object} options - { label, max_tokens (for simple mode), maxRetries }
 * @returns {object} - Parsed JSON response
 */
// ── "Is the API actually able to answer?" ─────────────────────────────
// On 2026-07-30 the credit balance hit zero. Every tool returned 500 and
// /api/health went on reporting ok, because health only ever proved that Node
// was running. During a launch window that is the one shot, spent.
//
// Two kinds of failure look identical in a log and are not: a 429 or a 529 is
// weather, and a 401/403/credit-exhausted is a wall. Only the second means the
// product is down for everyone, and only the second should page anybody.
//
// Recorded from REAL traffic rather than a synthetic ping, which is what makes
// it safe to put on the deploy probe: a freshly-booted container has made no
// calls, so there is nothing to report and health stays green. It can only go
// red once the API has actually refused to serve users.
function classifyApiError(err) {
  const status = err && err.status;
  const msg = ((err && err.message) || '').toLowerCase();
  if (status === 401 || /authentication_error|invalid x-api-key/.test(msg)) return 'auth';
  if (status === 403 || /permission_error/.test(msg)) return 'auth';
  if (/credit balance|billing|insufficient.*(credit|quota)|payment required/.test(msg)) return 'billing';
  // The account's own monthly spend cap (2026-10-08): a 400 invalid_request_error
  // reading "You have reached your specified API usage limits. You will regain
  // access on <date>". It took production down for every visitor and was
  // classed as weather, so the out-of-credit alarm never sent.
  if (/usage limits?|spend(ing)? limit|regain access/.test(msg)) return 'billing';
  if (status === 402) return 'billing';
  if (status === 404 || /not_found/.test(msg)) return 'retired';
  return 'transient';   // 429, 5xx, 529 overload, network — weather
}

// { at, kind, message, consecutive } — null once a call succeeds.
let _apiBlock = null;

function noteApiOutcome(err) {
  if (!err) { _apiBlock = null; return; }        // a success clears the alarm
  const kind = classifyApiError(err);
  if (kind === 'transient') return;              // weather is not an outage
  _apiBlock = {
    at: Date.now(),
    kind,
    message: ((err && err.message) || String(err)).slice(0, 160),
    consecutive: (_apiBlock && _apiBlock.kind === kind ? _apiBlock.consecutive : 0) + 1,
  };
}

// A single blip is not an outage; two in a row with no success between them is.
// Only a success clears it — no expiry. Every kind recorded here (billing, auth,
// retired model) stays broken until someone fixes it; a 10-minute expiry turned
// health green at 8:50 on 2026-10-22 while the spend cap blocked every call
// for five more hours.
function getApiBlock() {
  if (!_apiBlock) return null;
  if (_apiBlock.consecutive < 2) return null;
  return _apiBlock;
}

// A wall-clock ceiling on the whole retry sequence. Without it the arithmetic
// is: callClaudeWithRetry's 3 attempts x the SDK's 2 x a 300s timeout = up to
// 30 minutes for one call, and a guarded route makes three of them. No edge
// proxy waits that long, so the visitor gets a 502 — a blank failure after
// minutes of waiting, which is worse than any error we could have shown them.
// Past the budget we stop retrying and let the route's own handler answer.
const CALL_BUDGET_MS = Number(process.env.CLAUDE_CALL_BUDGET_MS || 150_000);

async function callClaudeWithRetry(promptOrRequest, options = {}) {
  const { label = 'tool', maxRetries = 2 } = options;
  const startedAt = Date.now();
  const outOfTime = () => Date.now() - startedAt > CALL_BUDGET_MS;
  let lastError;

  // Detect calling convention: string = simple, object with messages = full request
  const isFullRequest = typeof promptOrRequest === 'object' && promptOrRequest.messages;

  const requestParams = isFullRequest
    ? {
        // Full request mode: use what was passed, apply defaults for missing fields
        model: promptOrRequest.model || MODELS.SMART,
        max_tokens: promptOrRequest.max_tokens || options.max_tokens || 2500,
        system: promptOrRequest.system || 'You are a JSON API. You MUST respond with ONLY a valid JSON object. No preamble, no explanation, no markdown fences, no text before or after the JSON. Your entire response must be parseable by JSON.parse().',
        messages: promptOrRequest.messages,
        // Optional passthrough for server-side tools (e.g. web_search). Only a
        // handful of tools need this (SafeWalk, DriveHome) — omitted entirely
        // when absent so every other caller's request shape is unchanged.
        ...(promptOrRequest.tools ? { tools: promptOrRequest.tools } : {}),
        epistemicLabel: label,
        sharedPromptVersion: promptOrRequest.sharedPromptVersion,
      }
    : {
        // Simple string mode: wrap in messages array. options.system/options.model
        // are honored — they used to be silently dropped, which stripped
        // contrast-report's personality + withLanguage directive (non-English
        // users got English output) without any gate noticing.
        model: options.model || MODELS.SMART,
        max_tokens: options.max_tokens || 2500,
        system: options.system || 'You are a JSON API. You MUST respond with ONLY a valid JSON object. No preamble, no explanation, no markdown fences, no text before or after the JSON. Your entire response must be parseable by JSON.parse().',
        messages: [{ role: 'user', content: promptOrRequest }],
      };

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let message;
    try {
      message = await anthropic.messages.create(requestParams);
      noteApiOutcome(null);
      // Visible only once caching actually activates (see the create() override
      // above) — silent before then, so this doesn't add noise to every call.
      const u = message.usage || {};
      if (u.cache_read_input_tokens || u.cache_creation_input_tokens) {
        console.log(`[${label}] cache: wrote=${u.cache_creation_input_tokens || 0} read=${u.cache_read_input_tokens || 0} (in=${u.input_tokens || 0} out=${u.output_tokens || 0})`);
      }
      // Token usage is logged by logUsage() in the create() wrapper above.
    } catch (err) {
      // API/network error (429, 5xx, overload) — transient, worth retrying.
      // A 401/403/credit-exhausted is not: it is recorded so /api/health can
      // stop claiming the service is fine while every tool 500s.
      lastError = err;
      console.error(`[${label}] Attempt ${attempt + 1} API error:`, err.message);
      // A refusal (no credit, spend cap, bad key) answers the same way every
      // time; retrying only triples the wait for an error.
      if (classifyApiError(err) !== 'transient') break;
      if (attempt < maxRetries && !outOfTime()) {
        await new Promise(r => setTimeout(r, retryBackoffMs(attempt)));
        continue;
      }
      if (outOfTime()) console.error(`[${label}] budget ${CALL_BUDGET_MS}ms spent after ${attempt + 1} attempt(s) — not retrying`);
      break;
    }

    // Truncation: the response hit the token ceiling, so the JSON is cut off. Retrying
    // regenerates the same over-budget output and truncates again — 3 slow attempts that
    // end in a gateway 502. Fail fast with an actionable error instead of retrying.
    // A safety classifier declined (Haiku 5.5 and later; no server-side
    // fallback). The same input is declined again, and moving it to another
    // model would be working around the decision — stop and say so plainly.
    if (message.stop_reason === 'refusal') {
      noteDeclined();
      const e = new Error(`[${label}] Declined by the model's safety check`);
      e.code = 'declined';
      throw e;
    }

    if (message.stop_reason === 'max_tokens') {
      throw new Error(`[${label}] Response truncated at max_tokens=${requestParams.max_tokens}. Increase max_tokens or bound the schema/output size.`);
    }

    try {
      // Join ALL text blocks, not just the first — a tools-enabled response
      // (web_search) can interleave tool_use blocks with multiple text blocks
      // across search rounds; .find() would silently drop everything after
      // the first one. For the common single-text-block case this is
      // identical to before.
      const textContent = message.content.filter(item => item.type === 'text').map(item => item.text).join('');
      const cleaned = cleanJsonResponse(textContent);
      let parsed;
      try {
        parsed = JSON.parse(cleaned);
      } catch (_primaryErr) {
        // Second attempt with the more aggressive (non-string-aware) repairs —
        // see repairMalformedJson. A genuinely malformed response fails both
        // and falls through to the retry loop below as before.
        parsed = JSON.parse(repairMalformedJson(cleaned));
      }
      // options.returnMessage: an opt-in escape hatch for callers that need
      // more than the parsed JSON — currently just lib/groundedFacts.js,
      // which extracts real citation URLs the web_search tool actually
      // visited (see extractCitations below). Every other caller is
      // unaffected: the default stays the bare parsed object.
      return options.returnMessage ? { parsed, message } : parsed;
    } catch (err) {
      // Complete response but unparseable JSON — uncommon model variance; a retry may help.
      lastError = err;
      console.error(`[${label}] Attempt ${attempt + 1} parse error:`, err.message);
      // No JSON at all — the model answered in words, which on these prompts
      // means it is asking for more ("I need more detail about…"). The same
      // input gets the same reply, so retrying only made the visitor wait
      // ~13s for a misleading error. Stop now; the /api middleware turns it
      // into a 422 asking for a little more detail.
      const reply = message.content.filter(item => item.type === 'text').map(item => item.text).join('');
      if (!/[{[]/.test(reply)) {
        noteUnclearInput();
        const e = new Error(`[${label}] The model answered in words, not JSON (the input was likely too vague)`);
        e.code = 'unclear_input';
        throw e;
      }
      if (outOfTime()) { console.error(`[${label}] budget ${CALL_BUDGET_MS}ms spent — not retrying`); break; }
      if (attempt < maxRetries) {
        await new Promise(r => setTimeout(r, retryBackoffMs(attempt)));
      }
    }
  }

  // Every retry is spent and the caller is getting a 500. One refused request,
  // not one refused attempt, is the unit the health signal counts.
  noteApiOutcome(lastError);
  throw new Error(`[${label}] All ${maxRetries + 1} attempts failed. Last error: ${lastError?.message}`);
}

/**
 * Real pages a web_search-enabled call actually retrieved — read from the raw
 * `web_search_tool_result` blocks, not from the API's per-sentence `citations`
 * annotation. Tried citations first (2026-09-24): when a call is forced into
 * "return ONLY JSON, no preamble" mode — every JSON-schema tool call in this
 * codebase — Claude does not attach `citations` to the JSON text block, even
 * after real searches ran; verified live, zero citations on five real
 * lease-trap-detector searches. The search-result blocks are populated
 * regardless of output mode, so that's the real signal: not "this exact
 * sentence is proven by this source" but "these pages were actually
 * retrieved" — enough to confirm a claimed source isn't invented (see
 * groundedFacts.js render callers, which cross-check a model-claimed domain
 * against this list before treating it as verified).
 * Empty array when the call didn't use web_search, found nothing, or every
 * search errored. Deduped by URL, first-seen order.
 */
function extractSearchResults(message) {
  const seen = new Set();
  const out = [];
  for (const item of (message && message.content) || []) {
    if (item.type !== 'web_search_tool_result' || !Array.isArray(item.content)) continue; // non-array `content` is the tool's own error shape
    for (const result of item.content) {
      const url = result && result.url;
      if (!url || seen.has(url)) continue;
      seen.add(url);
      out.push({ url, title: result.title || url });
    }
  }
  return out;
}

/**
 * Human-readable region names for prompt injection.
 */
const REGION_NAMES = {
  US: 'the United States', CA: 'Canada', AU: 'Australia', NZ: 'New Zealand',
  GB: 'the United Kingdom', IE: 'Ireland',
  DE: 'Germany', FR: 'France', IT: 'Italy', ES: 'Spain', NL: 'the Netherlands',
  PT: 'Portugal', BE: 'Belgium', AT: 'Austria', FI: 'Finland', GR: 'Greece',
  CH: 'Switzerland', SE: 'Sweden', NO: 'Norway', DK: 'Denmark', PL: 'Poland',
  CZ: 'the Czech Republic', HU: 'Hungary', RO: 'Romania', HR: 'Croatia',
  JP: 'Japan', KR: 'South Korea', CN: 'China', TW: 'Taiwan', HK: 'Hong Kong',
  SG: 'Singapore', MY: 'Malaysia', ID: 'Indonesia', TH: 'Thailand',
  VN: 'Vietnam', PH: 'the Philippines', IN: 'India', PK: 'Pakistan',
  BD: 'Bangladesh', LK: 'Sri Lanka',
  BR: 'Brazil', MX: 'Mexico', AR: 'Argentina', CL: 'Chile', CO: 'Colombia',
  ZA: 'South Africa', NG: 'Nigeria', KE: 'Kenya', GH: 'Ghana', EG: 'Egypt',
  RU: 'Russia', UA: 'Ukraine', TR: 'Turkey', IL: 'Israel',
  SA: 'Saudi Arabia', AE: 'the United Arab Emirates', QA: 'Qatar', KW: 'Kuwait',
};

/**
 * Human-readable currency names for prompt injection.
 */
const CURRENCY_NAMES = {
  USD: 'US dollars', CAD: 'Canadian dollars', AUD: 'Australian dollars',
  NZD: 'New Zealand dollars', GBP: 'British pounds', EUR: 'euros',
  CHF: 'Swiss francs', SEK: 'Swedish kronor', NOK: 'Norwegian kroner',
  DKK: 'Danish kroner', PLN: 'Polish zloty', CZK: 'Czech koruna',
  HUF: 'Hungarian forints', RON: 'Romanian lei',
  JPY: 'Japanese yen', KRW: 'South Korean won', CNY: 'Chinese yuan',
  TWD: 'New Taiwan dollars', HKD: 'Hong Kong dollars', SGD: 'Singapore dollars',
  MYR: 'Malaysian ringgit', IDR: 'Indonesian rupiah', THB: 'Thai baht',
  VND: 'Vietnamese dong', PHP: 'Philippine pesos', INR: 'Indian rupees',
  PKR: 'Pakistani rupees', BDT: 'Bangladeshi taka', LKR: 'Sri Lankan rupees',
  BRL: 'Brazilian reais', MXN: 'Mexican pesos', ARS: 'Argentine pesos',
  CLP: 'Chilean pesos', COP: 'Colombian pesos',
  ZAR: 'South African rand', NGN: 'Nigerian naira', KES: 'Kenyan shillings',
  GHS: 'Ghanaian cedis', EGP: 'Egyptian pounds',
  RUB: 'Russian rubles', UAH: 'Ukrainian hryvnias', TRY: 'Turkish lira',
  ILS: 'Israeli shekels', SAR: 'Saudi riyals', AED: 'UAE dirhams',
  QAR: 'Qatari riyals', KWD: 'Kuwaiti dinars',
};

/**
 * Inject regional economic context into a system prompt.
 * Use in tools that reason about money, costs, budgets, or quantities
 * that carry different meaning across economic environments.
 *
 * Returns an empty string for US/USD (the default training environment)
 * to avoid adding tokens with no benefit for the majority case.
 *
 * Usage in routes:
 *   const { userLocale, userCurrency, userRegion } = req.body;
 *   const localeDirective = withLocaleContext(userLocale, userCurrency, userRegion);
 *   const system = `${basePrompt}${langDirective}${localeDirective}`;
 *
 * @param {string} userLocale   - BCP 47 locale, e.g. 'id-ID'
 * @param {string} userCurrency - ISO 4217 code, e.g. 'IDR'
 * @param {string} userRegion   - ISO 3166-1 alpha-2, e.g. 'ID'
 * @returns {string}
 */
function withLocaleContext(userLocale, userCurrency, userRegion) {
  if (!userRegion || (userRegion === 'US' && userCurrency === 'USD')) return '';
  const regionName   = REGION_NAMES[userRegion]   || userRegion;
  const currencyName = CURRENCY_NAMES[userCurrency] || userCurrency;
  return `

LOCALE CONTEXT: The user is in ${regionName}. Format all currency amounts in ${currencyName} (${userCurrency}). Reason about amounts relative to ${regionName}'s economic norms and purchasing power — do not convert from USD or apply US economic intuitions. Use number and date conventions appropriate for ${userLocale}.`;
}

// ──────────────────────────────────────────────────────────────────────
// Model liveness check — catch a retired model at DEPLOY time, not when a
// user hits a silent 500 (the 2026-07 contrast-report outage). Pings every id
// in ALL_MODELS with a 1-token request (~3 calls total, negligible cost).
// A retired/unknown model answers 404 not_found → that's the alarm. Transient
// errors (429/5xx/network) are NOT treated as retirement — we don't want false
// alarms from a blip. Never throws. Result is cached for /api/health/models.
// ──────────────────────────────────────────────────────────────────────
let _modelStatus = null;  // { at, allOk, retired:[], results:[{model, ok, retired, error}] }

async function checkModels() {
  const results = await Promise.all(ALL_MODELS.map(async (model) => {
    try {
      // Truly raw client — skip BOTH wrappers. _messagesCreate still runs the
      // epistemics wrapper, which injected a ~4k-token system prompt into every
      // ping (3 models × every 10 min, uncached). A ping only needs 'hi'.
      await _rawMessagesCreate({ model, max_tokens: 1, messages: [{ role: 'user', content: 'hi' }] });
      return { model, ok: true, retired: false };
    } catch (err) {
      const status = err && err.status;
      const kind = classifyApiError(err);
      return {
        model, ok: false,
        retired: kind === 'retired',
        blocked: kind === 'auth' || kind === 'billing',
        kind,
        error: `${status || '?'} ${(err && err.message) || err}`.slice(0, 140),
      };
    }
  }));
  const retired = results.filter(r => r.retired).map(r => r.model);
  const blocked = results.filter(r => r.blocked).map(r => r.model);
  // allOk = no CONFIRMED retirement AND nothing refusing to bill or authenticate.
  // Transient failures still don't flip it (avoids false 503s), but a zero credit
  // balance is not transient — it stayed invisible here for exactly that reason.
  _modelStatus = { at: Date.now(), allOk: retired.length === 0 && blocked.length === 0, retired, blocked, results };
  return _modelStatus;
}

// ── Shared prompt rule: a gap is not a green light ────────────────────
// Optional fields are interpolated as '' when blank, so a field the visitor
// left empty does not reach the model as "unknown" — the line simply is not
// there, and the model reads an absent constraint rather than a missing fact.
// Layover Maximizer shipped for months telling travellers "0 min — no
// immigration, US passport" to people who had never said they held one.
//
// Two halves, and both are needed. Mark the blanks NOT PROVIDED at the call
// site so the gap is visible, then append this so it means something.
const NO_INVENTED_FACTS = `NEVER CONVERT A MISSING FACT INTO AN ASSUMPTION. Anything marked NOT PROVIDED is unknown to you: do not invent a value for it, do not build advice on top of a guess, and say plainly which missing detail would change what you told them. An answer with a stated gap is worth more than a confident one resting on something you made up.

NOT PROVIDED IS A MARKER FOR YOU, NOT A PHRASE FOR THEM. Never write it, or any other label from the brief, into a field the visitor reads — a first test produced "QUOTED PRICE: NOT PROVIDED and INSURANCE SITUATION: NOT PROVIDED" where a cost estimate should have been. Say it the way a person would: "you haven't told me the quoted price yet", "this depends on your insurance".`;

// Governs a different question than NO_INVENTED_FACTS above. NO_INVENTED_FACTS
// is about whether a claim is authorized at all — don't fill a stated gap
// with a guess. This is about how much can reasonably be learned from a
// small collection of REAL observations the visitor already supplied: logs,
// histories, repeated experiences, tracked outcomes, examples, experiments.
// Established 2026-09-12 on Social Battery Advisor, after live testing found
// the model treating a handful of naturalistic entries as if they were a
// controlled experiment — claiming a contrast "isolated" a variable, or that
// continued logging would "separate" two things that moved together in the
// visitor's own data. Opt-in, not universal: apply this only to a tool that
// aggregates or interprets MULTIPLE user observations. A single-shot tool
// (ScamRadar, a lease-clause detector) has no small sample to reason about —
// this would just be prompt noise there.
const SMALL_SAMPLE_PATTERN_DISCIPLINE = `SMALL-SAMPLE PATTERN REASONING

When interpreting a small set of user-supplied observations, logs, examples,
or experiences, be observant rather than authoritative.

You may identify candidate patterns, repeated relationships, useful contrasts,
and exceptions in the supplied data. Do not turn those observations into
claims of causation, prediction, reliability, generality, or established
personal traits.

Match the strength and amount of analysis to the evidence. A few observations
usually justify a concise pattern worth noticing, not a causal model.

Do not treat naturalistic user logs as a controlled experiment. Do not claim
that incidental variation across people, settings, timing, group size, or
other circumstances strengthens a conclusion or isolates a variable.

When useful, distinguish:
- what the observations actually show,
- what they might suggest,
- what remains unknown.

Suggest future observation as a way to see whether a pattern repeats, breaks,
or becomes more complicated—not as a way to manufacture experimental certainty.

Add value beyond restating the entries: help the user notice something across
their experiences that may be difficult to see one experience at a time.

When the useful insight has been delivered, stop. One clear pattern, one
important limitation, and one useful thing to watch next is often enough.`;

function getModelStatus() { return _modelStatus; }

module.exports = { anthropic, classifyApiError, noteApiOutcome, getApiBlock, cleanJsonResponse, repairMalformedJson, callClaudeWithRetry, extractSearchResults, withLanguage, withLocaleContext, checkModels, getModelStatus, NO_INVENTED_FACTS, SMALL_SAMPLE_PATTERN_DISCIPLINE, MODELS, ALL_MODELS };
