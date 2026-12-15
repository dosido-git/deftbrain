## 2026-09-16 — SEO example-output panel: moved to the bottom + distinct styling

One of 3 tools (with LeaseTrapDetector, DoctorVisitPrep) in a static-output SEO
experiment (see `tools.js`'s `exampleOutput` field, `scripts/prerender.js`).
The "See what Fake Review Detective gives you" `<details>` panel sat right
after the input form, ahead of the URL-import section and the error/confidence
banners — interrupting the flow of actually using the tool. Moved to sit after
URL extraction (the last interactive element) and before Instant Stats
(results), and restyled off the app's card language to a dashed cyan border +
tinted fill, matching the treatment applied to the other two tools.

# FakeReviewDetective — architecture & lock notes (`fakereviewdetective-v1`)

Paste (or URL-extract) product reviews → per-review authenticity scoring, cross-review pattern
analysis + manipulation playbook, same-author fingerprinting, and cross-platform synthesis.
**Frontend:** `src/tools/FakeReviewDetective.js` (in `LOCALIZED_TOOLS`, `frd_` keys;
`computeAggregateStats` runs client-side). **Backend:** `backend/routes/fake-review-detective.js`
(1 endpoint, 5-action dispatch). **Golden:** `audit/fake-review-detective-golden-sample.json`
(2 cases). Verify: `npm run check:golden fake-review-detective` (~28s score, ~43s analyze).

## Shape
1 endpoint, `action` dispatch, all `claude-sonnet-4-6`:
- `score` (8000, `callClaudeWithRetry`) · `analyze` (**6000**, `callClaudeWithRetry`) ·
  `fingerprint` (2000) · `synthesize` (2000) — all 4 share a permissive union guard
  (`scores`|`quick_verdict`|`author_groups`|`unified_trust_score`).
- `extract` (1250) — returns **TEXT** (star-formatted reviews), so it correctly uses raw
  `anthropic.messages.create` + a local retry loop, NOT the JSON `callClaudeWithRetry`. **Accepted**
  (not the local-529 anti-pattern — it's a legit text endpoint).

## Audit fixes locked here (2026-07-12)
1. **🐛 `daysAgoRange` dead field.** Both `score` and `analyze` prompts built the timing-cluster
   line with `` `${cl.count} reviews ${cl.daysAgoRange}` `` — but `computeAggregateStats` emits
   clusters as `{daysAgoStart, daysAgoEnd, count, indices}` (no `daysAgoRange`). So the model was
   fed literally `"3 reviews undefined"` — silently degrading a core fake-detection signal (review
   timing bursts). **Fix:** build the range from `daysAgoStart`/`daysAgoEnd`
   (`start===end ? 'N days ago' : 'start-end days ago'`) in both prompts.
2. **🐛 Annotation leak on the headline.** `quick_verdict.label` was `"Approach with Caution —
   one sentence"` and renders **raw** as the trust-card headline. Also `playbook.tactics_detected[].name`,
   `source_rankings[].source_name`, `disagreements[].topic` (`— 3-6 words`, rendered as titles/badges).
   **Fix:** stripped `— one sentence` / `— 3-6 words` (kept the legit `— 1-2 sentences` prose hints).
3. **⚠️ `analyze` truncation risk.** Richest schema (7 objects + `playbook.tactics_detected[]`) at
   `max_tokens 4000`. **Fix:** cap `tactics_detected` to 3-5 + `max_tokens` 4000 → **6000**.
   Verified live: German analyze = 200, clean label, 4 tactics, ~5.9KB.

## DO NOT silently reverse
1. Timing-cluster range built from `daysAgoStart`/`daysAgoEnd` — **NOT** `cl.daysAgoRange` (doesn't exist).
2. NO annotation suffixes on `quick_verdict.label` / playbook `name` / `source_name` / `topic`.
3. `analyze` `max_tokens >= 6000` + `tactics_detected` cap 3-5; `score` `max_tokens 8000`.
4. `extract` stays raw-`create` + local retry (text output, not JSON) — do not "fix" to callClaudeWithRetry.

## 2026-12-14/15 — content-first page (commit `dbf8a6582`)

- Content-first page (owner trial for Search Console indexing): id in `CONTENT_FIRST_TOOLS` (`src/data/toolSchemes.js`), `exampleOutput.leadCount: 3` in `src/data/tools.js`. The page shows the description, the real example open (first three sections, the rest under "See the rest of this run") and the FAQ open. Summary of the whole change: `docs/content-first-pages-2026-12-15.md`.
- Generic-praise count judged from the review's shape (`isGenericPraise`), not two stock phrases (T2).
- Reviews numbered from 1 and shown on each card (`#n`); the model refers to reviews by that number; leading rating marker removed before scoring (`withoutRatingMarker`) (T15).
- Recommendation planned with `genuine_consensus` (PLAN); `capRecommendation`: a `buy` becomes `wait` when the genuine-only rating is below 3 (T3).
- Shared `outputGuard` repair no longer duplicates list items (`dropRepeatedItems`).
- Example replaced with a fresh run (2026-12-14); sections reordered (stats, review scores, recommendation first). FAQ: unsourced percentage removed; link import answer corrected.
- Known, not fixed: "Received yesterday" is read as the posting date (daysAgo=1).

DO NOT silently reverse:
- `capRecommendation` (buy needs genuine rating >= 3).
- Review numbers start at 1 and match the cards.
