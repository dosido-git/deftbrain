# TicketTackler — lock notes (ticket-tackler-v5, 2026-09-16: two-stage investigator/reviewer)

## 2026-09-16 (round 9) — ROUTINE DETAILS

Added after RESEARCH PRIORITY, before RIGHT-SIZE THE RESPONSE (reviewer
stage): don't turn an unverified routine detail (fine amount, deadline, or
other ordinary citation field) into a potential defect without evidence
suggesting a discrepancy. A verification limitation — "the fine wasn't
independently confirmed against the fee schedule" — gets reported honestly
but must not become a contest basis or the user's primary next step when
nothing actually points to it being wrong. Companion to RESEARCH PRIORITY:
that one stops secondary defenses from crowding out an unresolved threshold
fact; this one stops "I couldn't verify X" from manufacturing a defect out
of thin air when X was never actually in question.

Live-verified: `check:golden ticket-tackler` 5/5. Statically clean
(syntax, diff-audit).

## 2026-09-16 (round 8) — APPEAL PROVENANCE + RESEARCH PRIORITY

Two more owner-supplied reviewer-stage sections, added after EVIDENCE AND
CLAIM DISCIPLINE, before RIGHT-SIZE THE RESPONSE:

**APPEAL PROVENANCE** — a sharper, appeal-specific restatement of EVIDENCE
AND CLAIM DISCIPLINE: a factual claim may enter the appeal only if it's
from the citation, a VERIFIED investigator finding, or explicitly
attributed to the user — never an inference, theory, or unverified
explanation promoted into fact.

**RESEARCH PRIORITY** — when a threshold fact remains unresolved and could
determine the outcome, don't surface secondary defenses or ask the user to
gather evidence for them unless those would still matter once the
threshold fact resolves. Reviewer-only (not added to the investigator's
prompt): the investigator should keep gathering whatever it can regardless
of priority, since a secondary fact might resolve quickly and become
relevant either way — it's the REVIEWER's job to decide what to feature
in `what_may_matter`/`evidence_to_get` once all findings are in, which
matches the instruction's own wording ("ask the user to gather evidence" =
the `evidence_to_get` array, a reviewer output).

**Live-verified** (API access returned): `check:golden ticket-tackler`
first run was 4/5 — caught a real pre-existing bug in the round-7 rewrite,
not a round-8 regression: the investigator's `max_tokens: 2600` truncated
on the German quote-heavy case (`stop_reason: 'max_tokens'`, deterministic,
not a flake). Bumped to 4000 with a dated comment explaining why; re-run
5/5 clean.

Live qualitative check (LA red-light case, threshold camera-legitimacy
fact unresolved + a hearsay signal-timing theory added to the account):
- RESEARCH PRIORITY held — the hearsay theory was sequenced behind the
  threshold fact (pushed to BEFORE_FILING urgency, lowest, vs.
  BEFORE_DECIDING for the threshold), and the necessity defense was
  explicitly framed as "becomes the primary fallback... if the video does
  not clearly show yellow entry" rather than competing on equal footing.
- APPEAL PROVENANCE's spirit held even with no appeal drafted (correctly
  gated — verdict was NOT_ENOUGH_INFORMATION_YET): dont_say explicitly
  caught the hearsay claim — "Do not claim the signal timing 'is too
  short' based on what other drivers said online — that is not verified."
  Direct in-appeal-letter confirmation (a case with a real appeal_letter
  containing a similar temptation) is still open for a future check.
- Also genuinely strong on its own terms: real, specific, correctly-cited
  law (CVC 21453 stop-line-crossing rule, California MUTCD Table
  4D-102(CA) minimum yellow interval, CVC 21455.5 camera certification,
  the necessity defense correctly hedged as "recognized but narrow" with a
  cited source) — well beyond anything produced earlier this session on
  the same fact pattern.

Pushed as three commits: `9d2103bd` (two-stage rewrite), `c5b2f88b`
(APPEAL PROVENANCE + RESEARCH PRIORITY), and the max_tokens fix above.

## 2026-09-16 (round 7) — owner-supplied rewrite: back to two calls, deliberately

Installed from `TicketTackler-two-stage-redesign.zip` per
`audit/REWRITE-INSTALL-KIT.md`. Two files supplied: `TicketTackler.js`
(frontend) arrived **byte-identical** to what's committed — nothing to
install there, confirmed with `diff -q`. `ticket-tackler.js` (backend) is a
genuine rewrite: 691 → 323 lines.

**What changed:** the single ~350-line SYSTEM_PROMPT (accumulated across
rounds 1-6 tonight: CORE RULE, WEB RESEARCH, RESEARCH COMPLETENESS, SOURCE
ATTRIBUTION, PROVENANCE LABELS, CONTRADICTORY RESEARCH, DEADLINE CONFLICTS,
ASSESSING THE CASE, RIGHT-SIZE, LEGAL DEFENSES, EVIDENCE CLAIMS, CALIBRATED
LANGUAGE, STYLE...) is split into two calls:
1. **Investigator** — web_search tool, its own compact schema
   (`{decision_questions, findings, research_summary}`, internal only,
   never reaches the frontend), condensed versions of the research-
   discipline rules (source priority, don't stop at "check the portal" if
   it's searchable, report conflicts rather than resolve them, deadline
   conflicts, don't manufacture legal defenses).
2. **Reviewer** — no web_search, receives the investigator's findings as an
   embedded JSON dossier, condensed CORE RULE + 8-step DECISION PROCESS +
   EVIDENCE AND CLAIM DISCIPLINE + RIGHT-SIZE THE RESPONSE, produces the
   existing frontend-facing schema.

Why: round 4 (source-attribution `researched` enum + PROVENANCE LABELS)
did not hold up on its own first live retest despite unambiguous wording —
the real cause was research, judgment, and JSON formatting all competing
for attention in one long call. Splitting them removes that competition
structurally rather than patching it with yet more prompt text — same
"prefer architecture over patching" principle as several other rewrites
this session.

**Frontend-facing schema is 100% unchanged** — every field name, enum, and
description in the final JSON matches what was already there (including
the `researched` source value and the `EVIDENCE CLAIMS`/`DEADLINE
CONFLICTS` behavior, both folded into the reviewer's condensed rules).
`usePersistentState('ticket-tackler-results', ...)` key did NOT need a
version bump — no schema shape change reached the frontend.

**One deliberate, correct semantic change**: `recommendation` MUST now
equal `verdict` — previously (single-call design) it explicitly was NOT
required to match, because research could surface new facts mid-review in
one continuous pass. In the two-stage design all research completes in
stage 1 before the reviewer forms any verdict, so that divergence case no
longer exists; a mismatch is now a bug, not a legitimate update.

**Installed and statically verified** (syntax, eslint --max-warnings=0,
diff-audit, guard-key sweep — both `!parsed.assessment` and `!parsed.answer`
guards key valid top-level fields in their respective schemas,
three-way-sync, localization-audit, primer-audit, sitemap-state — all
clean). **NOT YET LIVE-VERIFIED**: the Anthropic API key hit its usage cap
mid-session tonight (resets 2026-10-01 per the account's own error), so
`check:golden ticket-tackler` cannot run against a live model right now.
Run it as the very first thing once API access returns — this is a real
architecture change and deserves a genuine live pass, not just static
checks, before being trusted. Golden sample `_meta` rewritten to document
the new architecture and correct now-stale "DO NOT reverse single-call"
guidance from the previous round.

## 2026-09-16 (round 6) — DEADLINE CONFLICTS + EVIDENCE CLAIMS

Two more owner-supplied sections, same "don't silently resolve a conflict /
don't over-infer from evidence" family as rounds 4-5.

**DEADLINE CONFLICTS** (after CONTRADICTORY RESEARCH, before ASSESSING THE
CASE) — a specific instance of the round-5 CONTRADICTORY RESEARCH principle:
when a citation's own stated deadline conflicts with a general deadline
found through research, treat the citation's deadline as the safer one to
act on unless research specifically confirms a different deadline applies
to *this* citation, and never label a general researched deadline VERIFIED
for the user's particular case.

**EVIDENCE CLAIMS + FINAL CLAIM CHECK** (after LEGAL DEFENSES, before STYLE)
— don't let evidence prove more than it actually shows. Named example:
proof of payment establishes a payment occurred, not that it covered the
right vehicle/zone/time or that the citation was erroneous — those need
independent confirmation before the stronger conclusion. FINAL CLAIM CHECK
adds a per-conclusion audit question ("what evidence establishes this exact
claim?") before answering, narrowing rather than filling gaps with
inference.

Live-verified both in one pass with two cases:
- SF street-cleaning citation (Tue/Fri restriction, citation states 7-day
  deadline; general CA protest window is 21 days) — response explicitly
  flagged the deadline conflict and said to "treat the citation's 7-day
  figure as the safer deadline until you can confirm whether the 21-day
  statutory window supersedes it," both in what_to_verify and how_to_file.
- Boston ParkBoston-app payment case (citation states 14-day deadline vs.
  general 21-day) — same deadline-conflict handling held. On EVIDENCE
  CLAIMS: every mention of the payment screenshot was conditioned ("if that
  screenshot shows a valid, active session for the correct zone and plate
  at that time") rather than treating "I have a payment confirmation" as
  itself proof the citation was wrong — needs_verification explicitly named
  the zone/plate/session-active details still required.

**Icon:** 🎫 (admission/concert ticket) → 🚦 (traffic light) — a concert ticket
was never the right image for a parking/camera citation tool. Changed
`icon:` in `src/data/tools.js` and grepped for the old emoji per the
"changing an icon leaves fallbacks behind" gotcha — found and fixed 3
hardcoded `tool?.icon ?? '🎫'` fallbacks in `src/tools/TicketTackler.js`
(tagline icon, and 2 in-progress spinner icons). Also ran
`python3 scripts/generate-og.py` to refresh the stale OG social-preview card
— it's incremental by tools.js mtime, so it regenerated all 122 tool PNGs;
78 came out byte-different from non-deterministic font rendering, so those
were reverted with `git checkout` and only `ticket-tackler.png` was kept.
Incidentally: this run also filled in 2 tools that had never had an OG image
generated (`someone-said-it-better.png`, `whats-that-mean.png`) and rebuilt
`public/og/slug-map.json`, which turned out to have been stale for a long
time — the committed version had exactly one entry (`ConflictCoach`) where
it should have had 122. Kept both as a legitimate incidental fix, not part of
the ask.

**Live example (Los Angeles red-light case) surfaced a real reasoning bug,
not a wording one:** the citation read "CITY OF LOS ANGELES — RED LIGHT PHOTO
ENFORCEMENT VIOLATION," but research found LA ended its red-light camera
program in 2011 with no reinstatement. The tool used that conflict to justify
STRONG_REASON_TO_CONTEST, while separately (correctly) flagging "who issued
this citation" as the single most important unresolved fact — two conclusions
that don't sit together: a threshold fact still open cannot simultaneously
support a strong verdict.

Added **CONTRADICTORY RESEARCH** (after PROVENANCE LABELS, before ASSESSING
THE CASE): when the citation's own claim conflicts with authoritative
research, treat the conflict itself as an unresolved material fact — flag it,
investigate, say what needs confirming, but do not treat the discrepancy
itself as a defense or a strong reason to contest. Explicitly routes this
case to NOT_ENOUGH_INFORMATION_YET (an enum value that already existed —
the model just wasn't reliably reaching for it here) rather than inventing a
new verdict state.

Added **LEGAL DEFENSES** (after CALIBRATED LANGUAGE, before STYLE): the same
LA case also called the driver's yellow-light/stopped-car account "a
possible defense in California traffic courts" — a specific legal
proposition asserted without real grounding. Never characterize something as
a recognized/legal defense, exception, exemption, or basis for dismissal
unless authoritative legal sources establish it; when unsupported, describe
only the underlying fact and stop there.

Live-verified on the exact LA case from the reported PDF: verdict is now
"Not enough information yet," reasoning explicitly says the citation's
legitimacy must be confirmed before anything else is evaluated, the
yellow-light account is described as a plain fact rather than a legal
doctrine, the appeal gate still correctly blocks drafting pending that
confirmation, and all three provenance labels (✓ VERIFIED / 📋 FROM THE
CITATION / 🗣️ YOUR ACCOUNT) render correctly and distinctly in the same
response — confirming rounds 4 and 5 compose correctly together.

Round 3's SOURCE ATTRIBUTION section (prompt-only) did NOT fix the mislabeling
in practice — live-tested immediately after shipping it (Chicago red-light
camera, "does this affect my license/insurance" case): three purely-researched
facts (no license points, fine-doubling rule, boot-eligibility threshold) all
still rendered "📋 FROM THE CITATION". Root cause was structural, not just weak
wording: the `what_may_matter[].source` JSON schema enum only had 3 values
(`citation | user_account | supporting_evidence`) — **there was no code value
for "learned through research"**, so the model had nowhere correct to put a
researched fact no matter how strongly the prompt said not to call it
"citation". Fixed by adding a 4th enum value, `researched`, wired to the
existing SOURCE ATTRIBUTION taxonomy's "✓ VERIFIED" icon. Frontend
`sourceMeta()` in `src/tools/TicketTackler.js` reuses `t('tt_status_verified')`
for its label — no new i18n key, since it's the same concept/word `statusMeta`
already uses for the `what_to_verify[].status` VERIFIED case.

Added **PROVENANCE LABELS — STRICT** (owner-supplied) right after SOURCE
ATTRIBUTION — an explicit audit step ("before producing the final answer,
audit every FROM THE CITATION label") plus a worked example matching the exact
live failure just observed (red-light-camera license-points fact → label
`researched`, not `citation`). Live-retested the identical case after the
schema fix + worked example: all three researched facts now correctly render
"✓ VERIFIED". **Lesson reinforced**: when a prompt-only fix for a labeling/
classification instruction doesn't hold up live, check whether the schema
even has a slot for the correct answer before assuming the wording just needs
to be stronger — this is the same "prefer a structural fix over prompt
patching" pattern as the groundAppealFacts→live-web_search retirement earlier
in this file.

Added **RIGHT-SIZE THE RESPONSE** (owner-supplied) after ASSESSING THE CASE —
for a clear-cut pay case (conduct acknowledged, no discrepancy, no defense
found), produce a short result: assessment + verified consequence + payment
info + one next step, skipping evidence-gathering/appeal/dont-say sections
that would otherwise populate "because the template has them." No schema or
frontend change needed — `what_may_matter`, `what_to_verify`, `evidence_to_get`
were already independently emptyable/omittable and every section in
`src/tools/TicketTackler.js` already gates render on `.length`/non-null.
Live-verified on the same Chicago case: response omitted evidence_to_get,
appeal_letter/before_appeal, and dont_say entirely — no template padding.

## 2026-09-15 (round 3) — owner correction: research completeness, source labeling, calibrated language

Three targeted additions to SYSTEM_PROMPT, all owner-supplied verbatim:

1. **RESEARCH COMPLETENESS** (inserted after VERIFY THE DECISION-CHANGING
   FACTS, before AFTER RESEARCH) — stops the model from reflexively assigning
   a publicly-researchable decisive fact to USER_MUST_CHECK when it could
   just search the authoritative source itself (e.g. "check the city's data
   portal" when that portal is searchable). USER_MUST_CHECK is now reserved
   for: source inaccessible, source insufficient, historical data for the
   date unavailable, or genuinely requires the user's own evidence.
2. **SOURCE ATTRIBUTION** (inserted after AFTER RESEARCH, before ASSESSING
   THE CASE) — the fix for a real failure mode: researched facts getting
   labeled as if printed on the citation. Five-way labeling convention
   (📋 FROM THE CITATION / 👤 USER'S ACCOUNT / 📎 USER'S EVIDENCE / ✓ VERIFIED
   / ? UNVERIFIED), with an explicit "never label researched information as
   FROM THE CITATION" rule.
3. **CALIBRATED LANGUAGE** (inserted after DON'T SAY THESE, before STYLE) —
   bans case-strength overclaiming words (almost certainly / clearly /
   definitely / obviously / unlikely to succeed) unless the evidence actually
   establishes the conclusion; conclusions stay conditional when a decisive
   fact is still unknown.

Live-verified (LA street-sweeping case, Black Friday holiday-suspension
policy): the model researched and resolved the holiday-suspension policy
itself (3 independent sources, all citing LADOT) rather than punting it to
the user, correctly narrowed USER_MUST_CHECK down to the one fact only the
user can supply (whether the posted sign says "Holidays Enforced"), and
labeled the researched policy fact "✓ Verified" — never "FROM THE CITATION" —
while the LAMC code number stayed correctly labeled "FROM THE CITATION."
Verdict flipped from a would-be-weak account to STRONG_REASON_TO_CONTEST on
real grounding. One incidental "almost certainly" appeared in a date-math
sentence (deadline has passed), not a case-strength claim — outside what the
rule targets, not treated as a regression.

No schema change — all three blocks are reasoning/labeling discipline for
existing fields (`what_may_matter[].source`, `what_to_verify[].status`), not
new JSON keys.

## 2026-09-16 (later same day) — two follow-up bugs from the web_search rewrite above

**Recent-history click did almost nothing.** `sessionHistory` entries only ever
stored `{id, preview, verdict, city, ticketType}` — clicking a numbered recent
item restored just the city and ticket type, silently dropping ticketText/
whatHappened/fineAmount/deadline and the prior result. Now stores the full
input (minus the uploaded photo — too large for localStorage across 6 saved
entries) plus the generated `results` object, and clicking an item restores
all of it, including the past analysis itself (no re-run, no new 40-100s wait)
— matching the "Recent = pick up where you left off" pattern already
established elsewhere (see TripRecon). Old-format entries saved before this
fix degrade gracefully (missing fields just restore empty).

**58s failure on a real submission.** Directly caused by the same-day
web_search rewrite above: the main call is now a non-streaming request that
legitimately runs 40-100s+ with ZERO response bytes sent until the very end —
exactly the shape `backend/routes/party-architect.js` already hit and
documented ("a live report of 'NetworkError' at 43s — succeeding on retry —
matches that failure mode exactly, not a code crash": a browser/proxy
idle-connection timeout around 55-60s, not a real server error). Applied the
identical fix already proven there: `res.flushHeaders()` + a 10s heartbeat
(`res.write(' ')`) before the long call, `res.end(JSON.stringify(...))`
instead of `res.json(...)` once headers are already committed to 200. No
frontend change needed — `useClaudeAPI.js`'s generic handling of a 200
response whose body is a bare `{error}` object was already added for
party-architect and covers this route too. Verified live (10s+ wait, real
200 response with heartbeat whitespace bytes present, `JSON.parse` unaffected)
and via `check:golden` (5/5, unaffected by the res.json→res.end change).

## 2026-09-16 — real web_search on the main call, and a bug fix: appeals were being written before the defense was established

Two owner-supplied prompt blocks (WEB RESEARCH, APPEAL GATE) plus an explicit
"add web search" ask. Prompted by a real observed bug: the model correctly
said in `assessment.reason` that it hadn't established whether the facts
constituted a recognized defense, then wrote a **complete appeal letter
anyway** — including an invented "administrative review" and an invented
alternative "hearing" the citation never mentioned. That's the exact failure
APPEAL GATE exists to close.

**Architecture change — not just a prompt addition.** Retired the separate
`groundAppealFacts()` pre-pass entirely (a `lib/groundedFacts.js`-based,
city+type-cached call that fed a canned "VERIFIED RULES" block — deadline/
filing/stages/grounds/fee/enforcement_hours — into an otherwise-ungrounded
main call). Replaced it with native `web_search` tool access directly on the
**main** call: `tools: [{ type: 'web_search_20250305', name: 'web_search' }]`,
`max_tokens` raised 4000→6000. This is not a new pattern for this codebase —
`backend/routes/safe-walk.js` already does exactly this (search + one JSON
schema, one call, model self-reports `source`/`source_url` as plain fields) —
but it IS a reversal of the reasoning I wrote into `groundAppealFacts()`'s own
comment during the v3 round, which cited `lib/groundedFacts.js`'s documented
history of avoiding search-in-a-long-generation because "a single
search+long generation held the connection open past the API limit." SafeWalk
proves that constraint isn't universal — it's specific to `groundedFacts.js`'s
own tuning (uncapped `max_uses`, large `max_tokens`, and a shared cache layer
that made a bounded await pointless once measured). Ticket Tackler's schema is
comparable in size to SafeWalk's; measured across three live calls this
session: 40s, 60s, 89s, all HTTP 200, none truncated. The real win: a fixed
6-topic query structurally cannot find "is this specific camera a park-zone
or school-zone camera" or "does this exact StVO sub-clause require the permit
to be readable through the windshield without aids" — both of which the live
per-citation search found this session (see golden cases below) and neither
of which a city+type cache could ever have served.

**No more cache — this is a deliberate, permanent tradeoff.** The old
pre-pass was cacheable (city+type) because it asked a generic question good
for 14 days. The new research is citation-specific (a specific address, a
specific described sign, a specific described interaction) and therefore
NOT cacheable the same way — every request researches fresh. This means
latency is now consistently 40-90s instead of near-instant-on-cache-hit, and
it means **golden-case output will never reproduce verbatim on re-run** —
real city pages, portals, and even underlying enforcement facts drift over
time. `check:golden` only asserts structural shape for exactly this reason;
this was always true in principle but is now the tool's normal operating
mode rather than an edge case.

**Schema change: `what_to_verify` went from an array of strings to an array
of objects** `{item, status, detail, source}`, where `status` is
`VERIFIED | NOT_VERIFIED | USER_MUST_CHECK` (new 3-way code enum) and `source`
is non-null only when `status` is `VERIFIED`. The frontend's section title
now switches dynamically — `❓ What to verify` when nothing has been verified
yet, `✓ What I verified` the moment any item reaches `VERIFIED` — computed
client-side from the array contents, no new boolean field needed. New
`statusMeta()` helper mirrors the existing `verdictMeta`/`sourceMeta`/
`urgencyMeta` pattern.

**APPEAL GATE — the actual bug fix.** `appeal_conditional_on` (v3's
"draft it anyway but mark what's unverified" field) is **gone**, replaced by
a strict either/or: `appeal_letter` (a clean, ready draft) XOR `before_appeal`
(a new nullable field explaining what fact/rule must be established first).
The old design let a letter exist in a hedge state; the new design forces the
model to a binary choice — write a defensible letter, or don't write one yet
and say why. Verified live, both branches, same session:
- **Gate opens**: the Seattle case found SMC 11.16.280 (posted-sign-hours
  control enforcement) — `appeal_letter` populated, `before_appeal: null`.
- **Gate blocks**: the Chicago case found real park-zone-camera facts that
  *undermined* the user's own theory, leaving one specific fact
  (McKinley Park's exact Sunday opening time) unresolved — `appeal_letter:
  null`, `before_appeal` names exactly that fact.
- **Both null together** is correct only for a genuinely hopeless case with
  no plausible story at all (fire-hydrant case) — not a "maybe, but weakly"
  middle state; that middle state is what `before_appeal` is for.

The prompt also explicitly bans inventing "the name of a review process,
hearing type, requested remedy, agency, filing channel, or procedural step"
— directly targeting the observed bug's invented "administrative review"/
"hearing" — and `appeal_letter`'s own schema description repeats the ban with
a fallback: generic neutral relief language ("respectfully request that this
citation be dismissed or reviewed") when the specific process isn't
established, rather than inventing one.

**Frontend**: `🧩 Before we write the appeal` section renders in the exact
slot the appeal letter would have occupied (mutually exclusive render, not a
banner on top of a letter as v3's `appeal_conditional_on` was). Caught by
`diff-audit.py` before shipping: ⏳ is a banned hardcoded-icon pattern
(reserved for animate-spin loading states) — swapped for 🧩.

**i18n**: 13 languages, scripted patch (5 new keys, 1 removed
`tt_appeal_conditional`) — verified no duplicate-key collisions across all 13
blocks this time (the ES/PT `tt_letter_copy` anchor collision from the v3
round was a lesson learned, checked for explicitly this round and found
clean).

**Golden sample fully re-captured live**, not adapted — given the new
per-citation research, adapting old fixture text would have been guessing at
what real search would find. All 4 main-endpoint cases are verbatim
responses from this session's own verification calls, including one case per
APPEAL GATE branch.

## 2026-09-15 (round 2) — owner-supplied full prompt replacement: 5-way verdict, structured pay/contest

Same day as the v2 rewrite below, the owner supplied two complete replacement
prompts (not incremental edits) and asked to swap them in wholesale — same
"replace, don't patch" pattern as v2, applied to itself one round later.

**Verdict taxonomy expanded 3→5.** `WORTH_CONTESTING/VERIFY_FIRST/PROBABLY_PAY` →
`STRONG_REASON_TO_CONTEST / MAY_BE_WORTH_CONTESTING / NOT_ENOUGH_INFORMATION_YET /
LITTLE_BASIS_TO_CONTEST / PAYING_MAY_BE_THE_PRACTICAL_CHOICE`. The extra two states
separate "there's a real issue but a fact could go either way" (MAY_BE_WORTH) from
"the decisive fact simply isn't known yet" (NOT_ENOUGH_INFO) from "the account itself
supports the citation" (LITTLE_BASIS) — three flavors of "not clearly worth it" that
v2 collapsed into one VERIFY_FIRST. Reused for `pay_or_contest.recommendation` too,
which the prompt explicitly says need NOT equal the top `assessment.verdict` — it's a
second pass after `what_may_matter`/`what_to_verify`/`evidence_to_get` are laid out,
so it can land somewhere more specific (verified live: Chicago camera case topped out
at NOT_ENOUGH_INFORMATION_YET, both fields — see golden case
`camera-chicago-verify-first`).

**`what_may_matter[]` gained a `source` field** (`citation | user_account |
supporting_evidence`) — an explicit tag on every claimed fact, matching the prompt's
EVIDENCE DISCIPLINE categories. Field renames: `issue`→`fact`, `supports_it`→
`why_it_matters`. `evidence_that_would_help` is now independently nullable ("if
applicable" in the prompt) — verified live on the fire-hydrant case (item 1: "Nothing
further — this is established" needs_verification, `evidence_that_would_help: null`).

**`evidence_to_get[].urgency` expanded 2→3 tiers**: `today/before_filing` →
`PRESERVE_NOW / BEFORE_DECIDING / BEFORE_FILING` — separates "may vanish, get it now"
from "needed to even decide" from "needed only once you've decided to file."

**`pay_or_contest` restructured from freeform to fields**: was `{recommendation,
reasoning}` (one paragraph); now `{recommendation, supports_contesting,
supports_paying, key_unresolved_fact, next_step}` — each of the first three
independently nullable, `next_step` never null. This is a real behavior change, not
just a rename: the old single `reasoning` string let the model blend "what supports
X" and "what supports Y" into one paragraph a reader had to parse apart; the new
shape forces the model to state each side (or admit one side has nothing) as its own
field, and the frontend renders them as separate labeled lines.

**New field `appeal_conditional_on`** (nullable): when `appeal_letter` depends on an
unverified fact, names it in one sentence; the frontend shows it as a `⚠️` banner
above the letter. Must be `null` whenever `appeal_letter` is `null`, and null when the
letter rests only on already-established facts — not populated defensively. Verified
live: the Seattle sign-hours case populated it ("Confirm the sign's exact posted
hours..."), the fire-hydrant case correctly left both `appeal_letter` and this field
`null`.

**`how_to_file.method_tips` is now independently nullable** — was always populated in
v2 (often with generic filler when nothing was actually verified). Caught a real
frontend bug during verification: the JSX rendered a bare `Tips:` label with nothing
after it when `method_tips` was `null` (the string version, `buildFullText`, already
guarded this correctly — the JSX render didn't). Fixed by wrapping the JSX line in
the same null-check.

**`groundedFacts` pre-pass broadened** from 4 topics (deadline/filing/stages/grounds)
to 6 (+ `fee`, + `enforcement_hours`) per the owner's second prompt ("search the web
... when the answer depends on jurisdiction-specific rules, enforcement hours,
deadlines, procedures, defenses, or fees"). Deliberately did NOT bolt live web_search
onto the main generation call itself — `lib/groundedFacts.js`'s own header comment
documents why that pattern was rejected codebase-wide ("a single search+long
generation held the connection open past the API limit") and why the pre-pass is
stale-while-revalidate instead of blocking (measured: search takes ~50s regardless of
`max_uses`, a bounded await just meant every cold request paid the wait AND got an
empty block). Kept the existing two-call architecture; widened what the pre-pass
asks for. The main system prompt gained a "VERIFY BEFORE ADVISING" section (the
owner's second prompt, inserted after DO NOT INVENT) plus a bridging note explaining
that a supplied `VERIFIED RULES` block counts as established fact, not "needs
verification," and should be cited by source domain when relied on.

**FINAL CHECK section dropped.** The owner's replacement prompts don't include one
(the v2 prompt's self-audit questions) — per "replace, don't patch," it's gone, not
merged back in.

**Frontend tone mapping**: 5 verdicts need 5 visual treatments, but this codebase's
`c` color-config convention only allows the canonical `success/warning/danger` triad
(`audit_v2-3-2.py`'s `BANNED_KEYS` explicitly bans `info` as a key name — a past tool
apparently invented it and the rule was written to stop the drift). Mapped: STRONG→
success, MAY_BE→reused the already-existing `pillActive` (cyan) + `accentTxt` rather
than inventing a banned `info` key, NOT_ENOUGH_INFO→warning, LITTLE_BASIS→new
`neutral`/`neutralTxt` keys (not banned), PAYING_PRACTICAL→danger (red for "the news
isn't in your favor" — same precedent as v1/v2's PROBABLY_PAY/JUST PAY).

**i18n**: 13 languages, scripted exact-line patch again. One genuine collision this
round (not caught until the localization-audit gate flagged it): Spanish and
Portuguese's `tt_letter_copy` values are byte-identical ("Copiar carta"), so a
plain-text anchor match inserted the new `tt_appeal_conditional` line at the wrong
(first/Spanish) location twice and left Portuguese with none — the classic
non-unique-anchor trap. Fixed by hand with line-number-scoped edits once the gate
named the exact missing key + language. Lesson: a per-language scripted i18n patch
needs anchors verified unique across the WHOLE file, not just assumed unique because
each language block is authored once — two Romance languages sharing a short,
common phrase is exactly the collision case script-based patching should expect.

**Golden sample rewritten** (not relabeled) to `ticket-tackler-v3`: all 4 main-endpoint
cases substantively updated for the new verdict tokens, the `source` field, 3-tier
urgency, structured `pay_or_contest`, and `appeal_conditional_on`. Two cases
(`main-en-seattle-sign-hours-conditional`, `weak-case-must-say-probably-pay-en`) are
verbatim live captures from this session's own verification, not hand-authored —
higher fidelity than the DE and Chicago cases, which were adapted from the v2 fixture.
Chicago case renamed `camera-chicago-verify-first` (was `-verify-first` already in
v2, verdict now specifically `NOT_ENOUGH_INFORMATION_YET` rather than the old
`VERIFY_FIRST`).

## 2026-09-15 (round 1) — owner rewrite: build the case the facts support, not the case the AI can imagine

Owner-authored spec covering description/tagline, input, the full LLM prompt, output
tone, and interface. Full replacement, not a patch — see `audit/REWRITE-INSTALL-KIT.md`
pattern (structural change over iterative prose patching); the previous session's
FocusSoundArchitect rewrite the same day established the same pattern for a different
tool.

**Copy.** Catalog `description`/`tagline`/`seoTitle`/`seoDescription`/`guide` in
`src/data/tools.js` replaced — dropped "complete appeal package" and the promise of
one before the tool has even seen the ticket. New tagline: "Got a ticket? See what kind
of case you actually have." Button label "Build my appeal" → "Review my ticket",
because the correct result may be don't appeal.

**Architecture — structural change, not just prompt text.** The old route ran TWO
**unconditional parallel calls**: a case-assessment call and an appeal-drafting call,
merged with `{...appeal, ...case}`. This meant a full appeal letter was drafted for
*every* ticket regardless of verdict — even a hopeless one — because the appeal call
had no visibility into the case call's verdict (a probe at the original 2026-07-26 lock
had already caught this producing a contradictory "worth attempting" appeal under a
JUST PAY banner). The new prompt makes drafting an appeal **conditional on the
assessment** ("draft an appeal only when there is at least one plausible supported
basis"), which those two calls structurally can't express — you can't condition on an
answer you don't have yet. Fix: collapsed to **one call**, `system` = the owner's full
rule doc (identity, evidence discipline, output philosophy), `user` message = ticket
context + one JSON schema covering everything. `MODELS.SMART`, `max_tokens` 4000
(single call, but the schema is smaller than the old case+appeal combined — no
numeric score, no strength enum, no decision-math cost fields). The `groundedFacts`
pre-pass (`ticket-appeal:{city}:{type}`, 14d cache) is unchanged — it's exactly the
"VERIFIED RULES" evidence category the new prompt names.

**Schema.** `{assessment: {verdict, reason}, what_may_matter[], what_to_verify[],
evidence_to_get[], appeal_letter, how_to_file{}, pay_or_contest: {recommendation,
reasoning}, dont_say}`. Verdict tokens renamed **FIGHT/BORDERLINE/JUST PAY →
WORTH_CONTESTING/VERIFY_FIRST/PROBABLY_PAY** (reused for `pay_or_contest.recommendation`
too, for consistent UI styling). Gone entirely: `case_assessment.fight_worthiness`
(the 1-10 numeric score — "implies predictive precision you do not have"),
`defense_angles[].strength` (strong/moderate/weak — same objection), `description`
(the old case-call summary field, folded into `assessment.reason`),
`decision_math.cost_of_paying`/`cost_of_fighting` (routinely invented "$10-20
reduction", "20-30 minutes", "roughly 15-30 minutes online" — exactly the manufactured
decision math the new PAY VS. CONTEST rule forbids; `pay_or_contest.reasoning` replaces
it with prose that weighs strength/evidence/amount-at-stake/procedural-burden using
**only** the user-supplied fine amount, no invented figures). `defense_angles` renamed
`what_may_matter`, each item gaining a `needs_verification` field (previously
implicit) alongside `issue`/`supports_it` (was `how_to_argue`)/`evidence_that_would_help`
(was `evidence_needed`). `evidence_checklist` renamed `evidence_to_get` — same shape,
`item`/`why`/`urgency` unchanged. New: `what_to_verify[]` — genuine uncertainties with
nowhere else to go before this (facts, rules, deadlines); this was the same missing-slot
problem the WhereDidTheTimeGo `whats_still_unclear` addition solved for that tool.

**Nullability is load-bearing, not incidental.** `what_may_matter` and `what_to_verify`
may legitimately be empty arrays — a hopeless case (see the fire-hydrant-style probe
below) returns `[]` for both, and that's correct, not a broken response. `appeal_letter`
is `null` when there's no supported basis to contest. `dont_say` must be `null` (never
an empty-array placeholder or invented filler) unless the user's own account actually
contains something that could hurt their case. Verified live: a knowingly-parked-in-
front-of-a-fire-hydrant account correctly returned empty `what_may_matter`/
`what_to_verify`, `appeal_letter: null`, and a `PROBABLY_PAY` verdict whose reasoning
explained why — no manufactured angle to fill the schema.

**Binaural-style temptation avoided.** Nothing here needed a FocusSoundArchitect-style
"remove capability X" decision — the removed fields (numeric score, strength enum,
decision math) were pure invented-precision, not a real feature anyone used them for.

**Interface.** Removed the pre-submit "Fighting a bigger bill? BillRescue" line and the
post-result BillRescue + ComplaintEscalationWriter cross-ref pair — both ends, like
FocusSoundArchitect's same-day rewrite. Added `TicketTackler` to
`audit/audit_v2-3-2.py`'s `NO_CROSSREF` set **and** its `_pre_exempt` tuple (both are
needed for a tool with zero links at either end — see the FocusSoundArchitect entry in
that file for why one alone isn't enough). Removed the now-unused `linkStyle` const and
two now-dead `c` keys (`meterBar`/`meterTrack` — the case-strength meter bar they
styled is gone with the numeric score). The verdict banner in the results view lost its
strength meter for the same reason.

**Localization.** All 13 languages patched in one script-based pass (exact-line
replace, verified every anchor existed before writing): 6 fields retexted per language
(tagline, submit, building-spinner, evidence_title, letter_title, disclaimer), the
8-line verdict+strength block renamed/retexted (13×), the 4-line decision-math block
collapsed to 1 line (13×), and the 3 cross-ref keys deleted (13×). Caught and fixed by
the i18n-convention-audit gate (not by translation review): Korean `tt_letter_title`
used the banned pronoun 당신 (dangsin) and Japanese used あなた (anata) — both
dropped, matching the existing convention already followed by every neighboring key in
those two languages ("~할 만함", "요確認" etc. never carry the pronoun either).

**Golden sample rewritten**, not just relabeled — the pre-rewrite fixture's
`decision_math` fields contained exactly the invented time/cost figures the new rule
forbids ("20-30 minutes", "$10-20 reduction"), so a field-rename-only migration would
have preserved the anti-pattern the rewrite exists to fix. Rewrote all 4 main-endpoint
cases' `output` substantively: verdict tokens mapped 1:1 (FIGHT→WORTH_CONTESTING,
JUST PAY→PROBABLY_PAY), `pay_or_contest.reasoning` rewritten to drop every invented
number, the weak case (`weak-case-must-say-probably-pay-en`) now correctly has
`appeal_letter: null` and empty `what_may_matter`/`what_to_verify` instead of a
"no-contest mercy plea" letter (that concept doesn't exist in the new prompt — it never
argues for leniency, only for or against contesting), and the Chicago camera case was
reclassified `VERIFY_FIRST` (renamed `camera-chicago-verify-first`) rather than kept as
a weak `JUST PAY` with one throwaway defense angle — the duplicate-paper-citation
question is a genuine unresolved fact, not a supported issue, so it now lives in
`what_to_verify` rather than a padded `what_may_matter` entry.

# TicketTackler — lock notes (ticket-tackler-v1, 2026-07-26)

Parking/camera-ticket appeal builder. Built 2026-07-25 (ad7682a), locked next
day after a 5-case edge probe + fixes. Route `backend/routes/ticket-tackler.js`,
frontend `src/tools/TicketTackler.js`, fully localized (13 langs, allowlisted).

## Architecture (current standards from day one)

- **Parallel split** (latency): case call (case_assessment + defense_angles +
  evidence_checklist, 3500) ∥ appeal call (appeal_letter + how_to_file +
  decision_math + dont_say, 3500). Disjoint keys, merged `{...appeal, ...case}`.
  Guard: `parsed.case_assessment` (top-level, always present). Measured: 39-62s
  cold (incl. grounding), followup 5-6s.
- **Grounded pre-pass** via lib/groundedFacts: cacheKey
  `ticket-appeal:{city}:{type}` (14d TTL). Hyper-local → low hit-rate expected;
  empty result degrades to the generic-channel rule, never invention.
- **Vision**: ticket photo as image content block in BOTH split calls.
- **Positioning guardrail** (DoNotPay FTC lesson): "helps you write your own
  appeal" — no outcome promises in prompts; disclaimer key in UI.

## Probe findings fixed before lock (2026-07-26)

1. **Cross-call verdict contradiction**: appeal call recommended "worth
   attempting" under a JUST PAY banner (it can't see the case call's verdict —
   structural, parallel split). Fix = bottom_line rule: no-defense account →
   recommend paying. Passing the verdict across calls would serialize the
   split; don't.
2. **Hypothetical defenses ranked strong** (stolen/leased-vehicle boilerplate
   the user never claimed) → angles must be grounded in the user's account.
3. **Unverified day-count** ("within 60 days") → day-counts only if VERIFIED
   or user-provided.
4. **Statute cited slightly wrong as certain** (§ 45 StVO variant) → cite
   sections only when certain, else describe the rule.

Verified impressive: grounding produced REAL small-city specifics (Pocatello
blue payment boxes, Schwäbisch Gmünd Ordnungsamt address+email — all
web-checked by the probe agent); honest JUST PAY (fight_worthiness 1) on the
clear-cut case, no sycophancy.

## Recurring bug classes to watch (from catalog memory)

- Enum translation (verdict/strength/urgency badges) — pinned English, guarded
  in golden meta.
- fight_worthiness consumed as `{n}/10` + meter width — bare integer pinned.
- German quote-heavy input — NO_QUOTE_RULE in both split prompts + followup.
- Invented-procedure risk in ungroundable cities — the generic-channel rule is
  the load-bearing defense; probe it in every quality wave.

## Verify

`npm run check:golden ticket-tackler` — 5 cases (small-city EN, quote-heavy DE,
weak-case JUST PAY, camera consistency, followup). Structure only — eyeball
wording after prompt edits.

## First look (2026-10-17) — time to first result ~70s → ~3s
- The research (Sonnet + web_search) takes ~50-60s whatever it is allowed (lib/groundedFacts.js), and the verdict waits on it plus the rule check. Nothing showed for ~66-77s.
- New `first_look` part (Haiku, 1200 tokens — 700 truncated German), started with the research: `turns_on` (what the outcome hinges on, as open questions) and `preserve_now` (0-3 items of evidence that could disappear). It knows only the citation and the account, never the rules. Measured live: first frame 3.2s (Seattle).
- Days since the citation date and a stated N-day window are computed in code and handed to it, so a closed window leads `turns_on` (the Seattle golden, dated 07/22/2026, is now past its 15-day window).
- Page: `turns_on` sits in the verdict's slot with a "checking the local rules" line until the verdict lands; "Save these now" stays. The evidence pass is told those items are already shown. The double-check note is hidden until there is a verdict.
- Rule check writes `why` only for conditions that are not met (the code never read the others). One sample: 615 output tokens / 8.9s vs 500-725 / 10-13s before — not established as a saving.
- Merging the rule check into the verdict call was NOT done: both calls are output-bound, so it would save only one call's start-up (~2s).
- Residual: on the camera case Haiku keeps listing a school calendar as something to save — a look-up, not perishable evidence — despite the rule.

## 2026-12-14/15 — content-first page (commit `c6e635588`)

- Content-first page (owner trial for Search Console indexing): id in `CONTENT_FIRST_TOOLS` (`src/data/toolSchemes.js`), `exampleOutput.leadCount: 3` in `src/data/tools.js`. The page shows the description, the real example open (first three sections, the rest under "See the rest of this run") and the FAQ open. Summary of the whole change: `docs/content-first-pages-2026-12-15.md`.
- Example and FAQ checked (deadline and weekday arithmetic correct); no changes needed.
