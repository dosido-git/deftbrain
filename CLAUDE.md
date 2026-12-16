# DeftBrain — Project Guide

DeftBrain (deftbrain.com) is a catalog of guided experiences that help people
understand a situation, prepare for it, and decide what to do. AI powers them;
it is not what they are. See `docs/foundation/` below before writing anything a
visitor will read.

Internally the code calls them **tools** (`src/tools/*.js`, `src/data/tools.js`).
That is a code-level name, not a user-facing one — see the vocabulary note in
`docs/foundation/charter.md`.

- **Frontend:** Create React App. Tool pages live in `src/tools/*.js`.
- **Backend:** Express / Node (CommonJS). Route handlers live in `backend/routes/*.js`. `backend/routes/index.js` auto-discovers and mounts every `.js` file in the directory (except itself) — adding a route file makes it live, no manual wiring.
- **Repo:** `dosido-git/deftbrain`.

See `audit/CONVENTIONS.md` for full patterns and worked examples. The rules below are the non-negotiables.

Installing an owner-supplied rewrite (zip or spec) has its own checklist:
`audit/REWRITE-INSTALL-KIT.md`. Read it first — a supplied rewrite is a draft,
not a patch, and the traps it lists (dynamic import by filename, a new input the
backend never reads, changed English staling twelve translations) do not all fail
a gate.

## First priorities: accuracy and speed (owner, 2026-10-27)

Every change is judged first on these two, together: speed without accuracy is
practically useless, and an accurate answer nobody waits for helps no one.
Before calling any tool work done, say what it does to each.

- **Accuracy:** research first, then write only from what was found — never
  write from memory and check afterwards. Strength (expected, common, varies,
  ask) comes from the source, not the tone. Fix by type in shared code
  (`audit/DEFECT-TYPES.md`), never per-tool prompt patches.
- **Speed:** no single call writes more than ~1,200 tokens; the first part is
  on screen in under 5s; checks run side by side; research is cached and
  verification never blocks more than a few seconds
  (`audit/CONVENTIONS.md`, "Speed defaults"; backend audit S10.1).
- **Trade-off:** when one must give, keep accuracy and recover speed by
  caching, pre-warming or showing progress — never by dropping a check.

## Foundation documents (read before design, copy, or product decisions)

Four documents in `docs/foundation/` define what DeftBrain is and how it should
feel. They are the reference for **what we build and how it reads to a person**.
Most of the rest of this file is about **how the code is written**, and the
Working style section at the bottom is about **how to report back** — three
separate questions. When a question is about wording,
layout, flow, what a tool asks for, or what a screen says — open the relevant
document below and follow it. Don't reason from the codebase's existing habits.

| Document | Answers |
| --- | --- |
| [`charter.md`](docs/foundation/charter.md) | Why DeftBrain exists; the promise; principles; vocabulary. **Highest authority.** |
| [`product-philosophy.md`](docs/foundation/product-philosophy.md) | What we build and why; what a finished experience must answer. |
| [`experience-guidelines.md`](docs/foundation/experience-guidelines.md) | How a screen should behave: hierarchy, density, mobile, calm. |
| [`conversation-guidelines.md`](docs/foundation/conversation-guidelines.md) | How we ask and answer: question design, voice, rhythm. |

**Precedence.** Charter → Product Philosophy → Experience / Conversation
Guidelines → `audit/CONVENTIONS.md` (PF-* rules) → existing code. The PF-* rules
exist to keep the build consistent; they do not settle questions of what the
experience should be. When a PF rule and a foundation document genuinely
conflict, say so and ask — don't silently pick one.

The three that come up most:

1. **People have problems, not prompts.** Never surface prompt-writing, models,
   tokens, or AI mechanics in the interface. Charter Appendix A lists the
   vocabulary we prefer and the vocabulary we avoid — use it when writing copy.
2. **DeftBrain doesn't presume there is one next step.** A report must answer:
   what matters most, why, what the possibilities/alternatives are, what to ask
   next, how confident to be. An output that stops at information is
   unfinished — but guidance is a wider field of view, not a verdict. Watch for
   directive phrasing ("what to do next," "the right answer," "here's what you
   should do") — see Charter Appendix A.
3. **Choose calm over clever.** One primary action per screen. Every question
   must earn its place and explain itself when the reason isn't obvious.

## Codebase rules (always follow)

1. **No `lucide-react`.** Never import from it. All icons are emoji rendered in `<span>` tags. When a config object needs an icon, use an emoji string (e.g. `icon: '📨'`), never a component reference.

2. **Shared ActionButtons.** Copy/print/share use components from `../components/ActionButtons`:
   - `CopyBtn` — labeled copy button (`content`, `label` props)
   - `PrintBtn`, `ShareBtn`, `ActionBar` — also available
   - `CopyIcon` does **not** exist; never use it.
   - Never create inline `copyToClipboard` functions, `copiedField` / `copiedIndex` state, or a local `CopyBtn`.

3. **Dark mode.** Every tool page uses `useTheme()` → `isDark` with a `c = {}` color-config object. Never hardcode light-only colors.

4. **Branding.** Copy-to-clipboard actions append `\n\n— Generated by DeftBrain · deftbrain.com`. Print templates include the branding div.

5. **Three-way sync.** A tool's frontend tab, backend route, and output renderer must stay in sync — change one, check the other two. Gate 8 (`scripts/three-way-sync-audit.js`) now enforces half of this: it fails on a call to an endpoint no route serves, and on a NEW field sent to a route that never reads it. The renderer half is still by eye.

## Verification gates (must pass before push)

A blocking pre-push hook runs these gates in sequence. Run them after any change and iterate until all pass:

1. `npm run check:syntax`
2. `audit` — runs with `--max-warnings=0`; **zero tolerance**, one stray warning blocks the push
3. `node scripts/scan-guard-keys.js` — AST-based guard-key mismatch detector
4. `scripts/diff-audit.py` — differential name-keyed audit (`PF-*` rules eslint doesn't cover), scoped to the tool/route files the push introduces vs the remote base; blocks only on NEW issues, not pre-existing ones
5. `node scripts/localization-audit.js` — localization gate (see below); runs over the `LOCALIZED_TOOLS` allowlist of fully-localized tools, protecting them from regression without blocking work on not-yet-localized tools
6. `node scripts/primer-audit.js` — preamble completeness (`edge` stays optional, reported as a TODO)
7. `node scripts/generate-sitemap.js --check` — sitemap lastmod state. Fails if the committed `src/data/sitemap-lastmod.json` no longer matches the committed content. **Fix: run `node scripts/generate-sitemap.js`, then commit `public/sitemap-app.xml` + `src/data/sitemap-lastmod.json` alongside your change.** The state file is only meaningful if it travels with the content it describes — Railway builds from git, so a stale state re-stamps every URL with the deploy date

Companion tooling: `scripts/fix-guard-keys.js` (codemod for guard-key fixes); `audit/audit_v2-3-2.py` (frontend warning audit); `audit/backend_audit_v1_7.py` (backend-route audit).

**Differential audit (regression check).** Some tools carry pre-existing baseline issues, so a raw audit count isn't meaningful on its own — what matters is whether *your* edit added any. Run `python3 scripts/diff-audit.py <file>...` to audit the working tree against the same file at git `HEAD` (override with `--base <ref>`) and report only NEW vs FIXED vs pre-existing issues (exit 1 if any new). It picks the right audit script by path and uses git as the pristine baseline — no manual copies to stage. This is what Gate 4 runs in the pre-push hook.

## Localization (4 layers)

Full localization of a tool means all four layers, not just one:

1. **Output language** — backend wraps prompts with `withLanguage(prompt, userLanguage)` so the model replies in the user's language.
2. **Locale/economic reasoning** — backend appends `withLocaleContext(userLocale, userCurrency, userRegion)` to the `system:` field; do **not** also hardcode `$`/"dollar" exemplars in prompt JSON schemas (they fight the directive).
3. **Value formatting** — frontend renders currency/number/date through `src/utils/formatLocale.js` (`formatCurrency`, `formatNumber`, `formatDate`, `currencySymbol`). Never hardcode a currency symbol in JSX.
4. **UI strings** — frontend wraps every user-facing string in `t('key')` from `../i18n/useTranslation`, with the key defined for **all** languages in `src/i18n/locales/index.js`.

**Generated per-language bundles.** The runtime does not import the per-tool
files any more — `scripts/build-locales.js` pivots them into one flat file per
language under `src/i18n/locales/generated/` (gitignored, rebuilt by `prebuild`
and `predev:frontend`), and only English ships in the main bundle. **After
editing any locale file mid-session, run `npm run build:locales`** or the new
keys render as their own names until the dev server restarts.

**Catalog structure:** base chrome keys live in the per-language objects; each fully-localized tool adds its own namespaced block (e.g. `const md = { en: {...}, es: {...}, ... }`) merged into `RESOURCES` via spread. **Reference implementation:** `src/tools/MarkupDetective.js` + its `mkd_*` block — copy that pattern for new tools. **The prefix must be unique across the whole catalog** — every tool's block spreads into one flat namespace per language, so two tools sharing a prefix means one silently renders the other's string for any key they both define. Gate 5 now fails on a collision. (The original reference, SubscriptionGuiltTrip, was retired/merged into SubSweep on 2026-07-06.) The `t()` interpolation syntax is `{{var}}`, e.g. `t('mkd_ph_price', { sym })`. Gate 5 (`scripts/localization-audit.js`) verifies a tool is fully localized; add a finished tool to its `LOCALIZED_TOOLS` allowlist.

**Verification (browser):** Gate 5 + the smoke test already cover key-existence, correct-script, and `{{var}}` integrity for all 13 languages, so the per-tool browser spot-check only needs **Spanish** (confirms the render pipeline — representative of every LTR language). Periodically (every few tools) also spot-check **Arabic** and **Mandarin** — the things no gate and no Spanish check can catch: RTL layout, font/glyph (tofu) rendering, and text expansion/clipping. The app-chrome tool title/description (`src/data/tools.js`) is English by design and is NOT in scope. **RTL (complete):** `src/hooks/useLocale.js` sets `<html dir/lang>` from the active language (`RTL_LANGUAGES` set → `ar` is the only catalog one today), and commit `1678250` (2026-07-21) codemodded all physical Tailwind direction classes to logical properties (`ms-`/`me-`/`ps-`/`pe-`/`start-`/`end-`/`text-start`, 131 files, 1,247 substitutions), so Arabic fully mirrors. Inline-style stragglers (`borderLeft`/`left` in SixDegreesOfMe + ToolFinderWizard) were converted to `borderInlineStart`/`insetInlineStart` on 2026-07-23. Deliberately physical: Recharts `margin` props (charts render LTR internally) and `src/components/DashBoard.js` (internal, English-only). Write new tool layouts with logical utilities only.

## Output defects: fix the type, not the instance

Before fixing any wrong answer a tool gives, file it under its type in
`audit/DEFECT-TYPES.md`. If that type has a shared fix in `backend/lib/`, wire
the tool to it; if not, build the shared fix there, not in the route. Then
check every tool exposed to that type. A prompt edit alone is not a fix for
any listed type.

## Known gotchas (do not relearn these the hard way)

- **`audit/audit_v2-3-2.py` is name-keyed.** Deleting `handleReset`, `loadExample`, or an *active* `sessionHistory` triggers regressions. To remove such members, **array-elide** rather than delete the named symbol.
- **Python file-I/O truncation.** `io.open(path, 'w').write(fn(s))` empties the file if `fn` raises mid-transform. Always compute the result fully **before** opening the file for write.
- **Orphaned state.** Deleting a handler without also deleting the state variables it consumed creates a second wave of lint warnings. Remove the consumed state in the same pass.
- **Changing a tool's icon leaves fallbacks behind.** Tool files render the icon as `{tool?.icon ?? '🔬'}` — often 3–6 times each, plus once in the copy-to-clipboard header. Editing `icon:` in `src/data/tools.js` changes nothing about those literals, and they take over the moment `tool` is undefined, so the old emoji silently returns. Nothing checks that the fallback matches the catalog. Hit three times in one session (DoctorVisitTranslator, DoctorVisitPrep, and the pirate flag in what is now Not So Fast!). After changing any `icon:`, grep the tool file for the old emoji and replace every hit.
- **Always check focus.** Anything that reveals or swaps content — results, a new mode/view, a tab — must move the window to the top of the new content and put focus there (`revealSection`, `{ frame: true }` for a whole-view swap, scheduled ~120ms after the swap). Links that open another mode usually sit low on the page, so without it the visitor lands at the bottom of the new view. Reported repeatedly by the owner (Bill Rescue's Log/Triage/Quick Check, 2026-10-25). Before calling a change done, click every control that changes what is shown and confirm.
  Arriving on a page is different: `src/components/RouteFocus.js` owns it site-wide
  (top + focus the h1 on a link, the #section on a hash link, the saved position
  and clicked link on Back/Forward/reload). Never add a page-level `scrollTo(0, 0)`
  or hash-scroll on mount; it fights Back. `revealSection` ignores calls in the
  first 1.5s after arrival with no click or key, so restored results don't yank
  the page down.
- **Rewriting the URL behind the router keeps `history.state`.** A raw `window.history.replaceState(...)` (stripping share params, writing a tab's `#hash`) must pass `window.history.state`, never `{}` or `null`: that object holds the router's entry key, and RouteFocus files the Back position under it. Wiping it, or changing the hash on a keyless first page, used to make Back miss the saved spot (Organizations → Community tab, 2026-12-16).
- **A crashed audit looks like a clean audit.** `audit_v2-3-2.py` reports findings by appending to a list; if it raises before finishing, it exits with no findings and `diff-audit.py` prints "no regressions". A `NameError` in a rule I added read as a pass. When editing the audit script, prove the rule still fires — run the same file under a name that should fail, not just one that should pass.

## Working style

### How to report back (accessibility requirement, not a preference)

Following along costs the reader real energy (ADHD). Do **not** narrate a
blow-by-blow of your steps. No play-by-play, no "now I'll…", no sentence
announcing a tool call, no recap of what you just did. Lead with the outcome;
put any detail below a short bold summary the reader can stop reading after.
Silence during the work is fine — a running commentary is not.

- **Answer/result first**, in ≤3 lines. Then optional detail, bulleted, that is
  safe to skip.
- Don't re-explain what the user already knows or restate the request.
- Tool calls and process are invisible unless something needs a decision or
  something broke. Report those, not the routine steps.
- When work spans many commits/files, a short final tally is enough — not a
  per-step log.

Re-read this if a reply starts running long. It lives here, in the tracked
guide, because `.claude/` is gitignored — a rule that only exists on one
machine is not a rule.

### Everything else

- Work in batches of **2–4 files** at a time.
- Always work on the **latest** version of a file; if unsure which that is, ask.
- When altering an existing file, **preserve all prior improvements** unless changing them is essential to the task.
- Prefer making reasonable decisions and showing working results over asking multiple clarifying questions.
