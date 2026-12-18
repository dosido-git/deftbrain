# DoctorVisitTranslator — notes

Created 2026-12-15; earlier history is in git and `memory`.

## 2026-12-14/15 — content-first page (commit `c6e635588`)

- Content-first page (owner trial for Search Console indexing): id in `CONTENT_FIRST_TOOLS` (`src/data/toolSchemes.js`), `exampleOutput.leadCount: 3` in `src/data/tools.js`. The page shows the description, the real example open (first three sections, the rest under "See the rest of this run") and the FAQ open. Summary of the whole change: `docs/content-first-pages-2026-12-15.md`.
- Example and FAQ checked; no changes needed.

## 2026-12-17 — lab reports explained, not recited (owner)

- Owner: on a CBC the answer "offers nothing except a restatement of the input". Cause was the prompt itself ("restating is most of the job", one-sentence fields, ≤4 tests) plus four boilerplate sections with nothing to say.
- New keys: `lab_findings` {big_picture, flagged[] with measures_and_why, how_far, common_explanations[{explanation, how_common}], how_your_other_results_fit, what_would_matter_more, questions_to_ask} and `lab_values` [{group, what_it_tells_you, values[{test, result, range, flag, measures}]}]. Enums `flag` and `how_common` pinned to English.
- Passes only when the input can hold labs (`maybeLabs`: PDF, lab-report type, or units/ranges in the notes). Then `lab_findings` replaces `test_results_explained` in pass 2, and `lab_values` is a 5th pass on SMART (extraction; a fifth of DEEP's cost on a ~15k-token PDF). Frontend hides the old Tests section when `lab_values` exists; the vs-last comparison reads `lab_values` (`testsOf`).
- `medication_safety`, `second_opinion_guidance`, `patient_advocacy`, `insurance_navigation` are null when the document gives them nothing; `finish` drops nulls.
- Checks: `lab_findings` is calibrated (T5) and its "commonly explains" claims go through `checkWorldFacts` (T1, new `kinds` option for medical claims; searches cached per question).
- Shared fix found on the way (T4): `checkConsistency` could not see uploads and "repaired" true PDF values. See DEFECT-TYPES T4.
- Live run on the owner's CBC PDF: ~31s with all checks, ~$1.60 (was ~$1.4 before; first run with the extra DEEP pass was $2.62). First part ~6.5s, unchanged.
- Known: the form's documentType defaults to "visit", and the consistency check can read that as a choice the answer ignored on a lab PDF.
- 2026-12-17 (later): every lab value also gets `why_it_matters` (owner). lab_values pass now ~3,000 tokens / ~17s on SMART, still done before pass 2 (~21s), so no added wait.

## 2026-12-18 — example can't pass for the visitor's own result (owner)

- Every tool's example (120): title "Example: what X gives you", intro and sample label say "example", a fixed line ("Everything in this box is an example. None of it comes from anything you entered."), "Example ·" on every section heading, "End of example" at the foot. Wording in `src/data/tools.js`; the fixed parts in `PublicProductDemo.js` and `scripts/prerender.js`.
- Removed the older inline copies of the example in Doctor Visit Prep and Lease Trap Detector (shown as well as the shared one) and the unused one in Fake Review Detective.
