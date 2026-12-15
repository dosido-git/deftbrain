## 2026-09-16 — SEO example-output panel: distinct styling, no position change needed

One of 3 tools (with DoctorVisitPrep, FakeReviewDetective) in a static-output SEO
experiment (see `tools.js`'s `exampleOutput` field, `scripts/prerender.js`). The
"See what X gives you" `<details>` panel was already at the bottom of the
pre-results form here, but shared the same `c.card`/`c.border` styling as every
other card — indistinguishable from a real interactive step. Owner feedback:
needed clear visual separation, since it's public demo content, not part of the
tool's own flow. Restyled to a dashed cyan border + tinted fill
(`bg-cyan-950/20 border-cyan-800/50` dark / `bg-cyan-50/60 border-cyan-200`
light) instead of the app's card language — same treatment applied to
DoctorVisitPrep and FakeReviewDetective for consistency across the experiment.

# LeaseTrapDetector — architecture & lock notes (v1, 2026-07-01)

Lease analysis: flags illegal/exploitative clauses, hidden fees, missing protections; money + legal-adjacent. In `LOCALIZED_TOOLS`.

- **Model:** all 7 endpoints `claude-sonnet-4-6` + `withLocaleContext`. Main endpoint `max_tokens 7000`.
- **Endpoints:** `/api/lease-trap-detector` (main), `/followup`, `/compare`, `/draft-email`, `/amendment`, `/checklist`, `/renewal-traps`.
- **Golden:** `audit/lease-trap-detector-golden-sample.json` (trap-heavy Spanish + typical English — both guard truncation; the Spanish one also guards the non-English path). Verify: `npm run check:golden lease-trap-detector` (~2-3 min/case; harness timeout is 300s/case since the 2026-07-01 bump, observed 105-140s).

## DO NOT silently reverse
1. **Content array passed RAW** to `messages[].content` — never through `withLanguage()`. `withLanguage` string-interpolates, so wrapping the array (`[{document PDF}, {text}]`) produced `"[object Object],[object Object]…"` for every non-English user → the lease was silently dropped. The language directive already rides on `system:` via `withLanguage(systemPrompt,…)+withLocaleContext(…)`.
2. **REDUCED main schema — do not re-expand it.** The original ~12-section schema emitted ~7000+ tokens for ANY lease → truncation-500s (even at max_tokens 12000 on complex/Spanish leases) and 300-420s runtimes (gateway 502). The reduction (2026-07-01):
   - `red_flags` 12→8 fields (cut why_problematic / what_lease_says / what_law_says / landlord_likely_response — merged into concern/your_rights)
   - `yellow_flags` 7→5 (cut why_concerning, landlord_likely_response)
   - `security_deposit_analysis` 13→8 (cut interest_details, walkthrough_details, permitted/prohibited_deductions arrays; booleans kept for the 3-tile UI)
   - `missing_disclosures` array REMOVED — legally-required disclosures are folded into `missing_protections` items
   - `negotiation_strategy` 7→4 (cut compromise_positions, leverage_points, market_context)
   - `resources` 5→3 (cut contact, notes — model must not invent contact details anyway)
   - `unusual_fees` 7→5 (cut lease_reference, specific_law)
   - OUTPUT LIMITS caps: red ≤5, yellow ≤4, green ≤3, unenforceable ≤4, missing ≤5, fees ≤4, resources ≤3 + single-sentence rule.
   Deep detail on any clause lives in the **follow-up Q&A** endpoint — that's the intended path, not schema re-expansion. A max_tokens bump alone does NOT fix truncation here (tested: 8000 and 12000 both truncated pre-reduction); the caps are the fix.
3. **`stop_reason === 'max_tokens'` fast-fail** before parse (main + missing endpoints) — a truncated response must return the clear "too long" error, not a cryptic parse-500 after retries.
4. Enum values clean (no glued `(number)`/`(true/false)`): `is_legal`, `renewal_type`, `priority` — frontend switches on them.
5. Money fields locale-neutral ("amount in the user's local currency"), NOT "dollar amount" (fought `withLocaleContext`).
6. Legal citations hedged: cite statutes only when confident; label uncertain ones ("commonly cited as / verify locally"); never invent resource phone numbers/URLs.
7. **Time notice** (`ltd_time_notice`, 13 languages) under the analyze button — "usually takes 1–3 minutes." Analysis is genuinely ~2 min; keep expectations honest.

---

## v3 re-lock (2026-07-19, leasetrapdetector-v3) — web-search grounding pre-pass

Audit caught the tool stating California's PRE-AB-12 deposit cap (two months) as current
hard law. Fix: `groundTenantLawFacts()` — a small grounded pre-pass (web_search max_uses 3,
1500 tokens, ~7-20s) verifies deposit cap / return deadline / late fees / entry notice /
repair rights for the tenant's location; verified block is appended to the main prompt and
OVERRIDES training knowledge. Main call stays UNGROUNDED — a single search+7000-token call
held the connection open past the API limit ("Connection error" — do NOT re-merge them).
Best-effort: pre-pass failure degrades to the hedge rule, never blocks. stripCites on both
the pre-pass result and the main response. Verified live: the $6,400 SF deposit now flagged
"exceeds California's AB 12 one-month cap of $3,200, making it illegal" (~129s total).
Golden 7/7.

## 2026-12-14/15 — content-first page (commit `adcddab96`)

- Content-first page (owner trial for Search Console indexing): id in `CONTENT_FIRST_TOOLS` (`src/data/toolSchemes.js`), `exampleOutput.leadCount: 3` in `src/data/tools.js`. The page shows the description, the real example open (first three sections, the rest under "See the rest of this run") and the FAQ open. Summary of the whole change: `docs/content-first-pages-2026-12-15.md`.
- Old example listed the over-cap deposit as a green flag; not reproduced on the current tool.
- T1: `interest_required` came back false for San Francisco (Admin. Code Ch. 49 requires interest) from memory. Research now covers deposit interest and the pre-move-out inspection (cache `tenant-law:v3`). `unverifiedYesNo` keeps the two yes/no fields only when the research covers the topic and the model settles it (schema allows null); the page hides them otherwise.
- `checkCitations` replacement now reads "a state statute (section to verify)": keeps the space the match swallowed and any closing parenthesis it ate, capital at a field's start, two in a row merge into "state statutes (sections to verify)".
- Example replaced with a fresh run (2026-12-14), excerpted; intro now says excerpt.

DO NOT silently reverse:
- Interest/inspection booleans only when researched and settled; never a forced false.
- Citation placeholder keeps spacing and parentheses.
