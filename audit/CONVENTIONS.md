<!-- v1.8 · 2026-05-17 · S7 Backend Route Conventions added: route path rules,
     callClaudeWithRetry return value contract, max_tokens sizing, variable naming
     after Promise.all, language scan schema, and new-route checklist. -->
<!-- v1.7 · 2026-05-10 · added Clarification 11: Localization Context Object — four-field spec (userLanguage, userLocale, userCurrency, userRegion). Locks architecture for full localization across 13 supported languages. Defines frontend/backend/formatting responsibilities, withLocaleContext helper contract, and scope boundaries (RTL, PPP data injection, input parsing, plural rules all deferred). -->
<!-- v1.7 · 2026-05-11 · Clarification 9 extended: S1.5 (history panel + reset) added to Emergency Tools exception — DriveHome has no session history by design (privacy-sensitive, operationally irrelevant in crisis context). -->
<!-- v1.5 · 2026-05-02 · added PF-16 EXCEPTION block for multi-view tools (5 strict conditions, GentlePushGenerator reference case). Codifies Bruce-stated reset-button principle: one reset, horizontally aligned with title, aligned right, always present. -->
<!-- v1.4 · 2026-05-02 · session 2026-05-02 backlog burndown: added PF-15 EXEMPTION block for chat-style send and inline-quick-add inputs (Bucket 3 design call closure). Asterisk requirement now has two named carve-outs with strict shape conditions and reference cases (ApologyCalibrator practiceInput + note). -->
<!-- v1.3 · 2026-04-24 · removed vestigial CopyBtn-import requirement from PF-1 and PF-5; tools now import CopyBtn only when they actually use it -->
# DeftBrain Component Conventions
> **Read this file before writing or editing any tool component.**
> Copy snippets verbatim. Do not reconstruct from memory.

> **`TOOL-ANATOMY.md` is the structural map** — what every tool is made of, each
> component's placement + rendering params, in one table. Read it first for
> *where things go*. **This file is the rulebook** — the PF-*/S7-* rules, scan
> commands, and rationale behind each component. On a **structural** conflict
> (placement, which component exists), TOOL-ANATOMY wins; on a **rule detail**
> (exact scan, banned key), this file + the audit script win (see precedence
> at the bottom).

---
For deferred infrastructure and architecture decisions, see docs/deferred-decisions.md
---

## ⚡ MANDATORY PRE-WRITE PROTOCOL (new tools and significant edits)

Before writing the first line of any new tool component, or making structural changes to an existing one, complete ALL of the following steps in order. Do not skip or abbreviate.

1. **Read `TOOL-ANATOMY.md`** (the component map), then **this entire file** (the rules). Do not reconstruct patterns from memory.
2. **State the header pattern** you will use: persistent `<h2>` + tagline, inset `border-b`, inside padded wrapper.
3. **State the c block source**: copied verbatim from PF-2, not reconstructed.
4. **State the hook order**: useClaudeAPI → useTheme → c block → linkStyle → useState → usePersistentState/useRef (either order) → handlers → buildFullText → useRegisterActions → useEffect scroll → useEffect keyboard → render helpers → return (only the enforced invariants are binding: useState before usePersistentState; all state/refs before the first useEffect).
5. **Confirm cross-refs are present**: 1–3 links from `cross-reference-map.md`, emoji before name, `/PascalCase` hrefs, no `target="_blank"`. Zero cross-refs is a violation.
6. **Confirm the root div** is `<div className={\`space-y-4 \${c.text}\`}>` with no background color.

Only after all six steps are confirmed may writing begin.

> This protocol exists because patterns reconstructed from memory drift. The conventions file is the only authoritative source. Reading it takes 90 seconds. Not reading it costs hours of correction.

---

## ⚡ PRE-FLIGHT CORRECTIONS
Run these checks on every file before doing anything else. Each one has a deterministic fix — no judgment required. Resolving these first eliminates the majority of recurring audit violations.

---

### PF-1 · Imports

**Scan:**
```bash
grep -n "^import" ComponentName.js
```

**Required — must all be present:**
```js
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useClaudeAPI } from '../hooks/useClaudeAPI';
import { useTheme } from '../hooks/useTheme';
import { usePersistentState } from '../hooks/usePersistentState';
import { useRegisterActions } from '../components/ActionBarContext';
```

**Conditional — only when actually used (rare):**
```js
import { CopyBtn } from '../components/ActionButtons';
```
Every tool routes copy/share/print through `useRegisterActions` and should NOT import `CopyBtn` — an unused import is dead weight and triggers `no-unused-vars`.

**Must NOT be present:**
```bash
grep -n "lucide-react\|from 'lucide'\|ActionBar.*ActionButtons\|getToolById" ComponentName.js
# Must return zero results
```

---

### PF-2 · `c` Block, Aliases, and linkStyle

**Scan:**
```bash
grep -n "const linkStyle\|const c = {" ComponentName.js | head -3
# linkStyle line number must be GREATER than c block line number
```

**Copy this exact block:**
```js
const c = {
  card:          isDark ? 'bg-zinc-800' : 'bg-white',
  cardAlt:       isDark ? 'bg-zinc-700/50' : 'bg-slate-50',
  input:         isDark ? 'bg-zinc-900 border-zinc-600 text-zinc-100 placeholder-zinc-400 focus:border-cyan-500 focus:ring-cyan-500/20'
                        : 'bg-white border-gray-300 text-gray-900 placeholder-gray-400 focus:border-cyan-500 focus:ring-cyan-100',
  text:          isDark ? 'text-zinc-50' : 'text-gray-900',
  textSecondary: isDark ? 'text-zinc-300' : 'text-gray-600',
  textMuted:     isDark ? 'text-zinc-400' : 'text-gray-500',
  labelText:     isDark ? 'text-zinc-200' : 'text-gray-700',
  accentTxt:     isDark ? 'text-cyan-400' : 'text-cyan-600',
  btnPrimary:    isDark ? 'bg-cyan-600 hover:bg-cyan-500 text-white'
                        : 'bg-cyan-600 hover:bg-cyan-700 text-white',
  btnSecondary:  isDark ? 'bg-zinc-700 hover:bg-zinc-600 text-zinc-200'
                        : 'bg-gray-100 hover:bg-gray-200 text-gray-700',
  border:        isDark ? 'border-zinc-700' : 'border-gray-200',
  success:       isDark ? 'bg-emerald-900/20 border-emerald-700 text-emerald-200'
                        : 'bg-emerald-50 border-emerald-300 text-emerald-800',
  warning:       isDark ? 'bg-amber-900/20 border-amber-700 text-amber-200'
                        : 'bg-amber-50 border-amber-300 text-amber-800',
  danger:        isDark ? 'bg-red-900/20 border-red-700 text-red-200'
                        : 'bg-red-50 border-red-200 text-red-800',
  infoBox:       isDark ? 'bg-sky-900/20 border-sky-700 text-sky-200'
                        : 'bg-sky-50 border-sky-200 text-sky-800',
  successBox:    isDark ? 'bg-emerald-900/20 border-emerald-700' : 'bg-emerald-50 border-emerald-300',
  successTxt:    isDark ? 'text-emerald-300' : 'text-emerald-800',
  warningBox:    isDark ? 'bg-amber-900/20 border-amber-700' : 'bg-amber-50 border-amber-300',
  warningTxt:    isDark ? 'text-amber-300' : 'text-amber-800',
  pillActive:    isDark ? 'border-cyan-500 bg-cyan-900/30 text-cyan-200'
                        : 'border-cyan-600 bg-cyan-100 text-cyan-900',
  pillInactive:  isDark ? 'border-zinc-600 text-zinc-400 hover:border-zinc-500'
                        : 'border-gray-300 text-gray-500 hover:border-gray-400',
  required:      isDark ? 'text-amber-400' : 'text-amber-700',
};
// Always include these two alias lines immediately after the closing brace:
c.textMuteded = c.textMuted;
c.label = c.labelText;

const linkStyle = isDark
  ? 'text-cyan-400 hover:text-cyan-300 underline underline-offset-2'
  : 'text-cyan-700 hover:text-cyan-800 underline underline-offset-2';
```

**House primary: navy, replacing cyan (2026-09-27, in progress).** The home page's
navy is becoming the primary color on tool pages too, one tool at a time as each
gets the site-style treatment (Doctor Visit Prep first). A converted tool uses:

```js
  input:      isDark ? '… focus:border-[#7fb3e0] focus:ring-[#7fb3e0]/20' : '… focus:border-[#142a43] focus:ring-[#142a43]/15',
  btnPrimary: isDark ? 'bg-[#2f6fb0] hover:bg-[#3a7cc0] text-white' : 'bg-[#142a43] hover:bg-[#234568] text-white',
  // selected pill / choice (pillActive's role):
  chosen:     isDark ? 'border-[#7fb3e0] bg-[#1f2530] text-zinc-50' : 'border-[#142a43] bg-[#eef3f8] text-[#142a43]',
  // linkStyle: dark 'text-[#7fb3e0] hover:text-[#a9cdef]', light 'text-[#165b9a] hover:text-[#142a43]'
```

Same values as `src/components/HomeTheme.css`. Audit S1.1 accepts either this navy
pair or the cyan block above while the rollout runs; any other primary still fails.
Don't convert a tool piecemeal — button, selected state, focus and links go navy
together, or the page reads as two systems.

**Undefined key scan — run before and after every edit:**
```bash
grep -oP 'c\.[a-zA-Z]+' ComponentName.js | sed 's/c\.//' | sort -u > /tmp/c_used.txt
grep -oP '[a-zA-Z]+(?=:\s+isDark)' ComponentName.js | sort -u > /tmp/c_defined.txt
comm -23 /tmp/c_used.txt /tmp/c_defined.txt
# Must return zero lines
# NOTE: `c.label` and `c.textMuteded` are defined via `=` aliases, not `: isDark` —
# exempt them from this scan (the real gate handles aliases; see Clarification 1).
```

---

### PF-3 · Input Card

The header (`<h2>` + tagline) must live **inside** the primary input card — not in its own separate card before it. One card. Header at the top, inputs below the divider. This is a single unit.

**Scan:**
```bash
grep -n "c\.card.*rounded\|rounded.*c\.card" ComponentName.js | head -5
# Every result must contain: border ${c.border} rounded-xl shadow-sm
# Flag any with shadow-lg, missing border, or missing ${c.border}

# Detect header-only card (closing tag within ~3 lines of the header divider):
grep -n "border-b border-zinc-500" ComponentName.js
# Take that line number N. Check line N+3 to N+5 — if it contains </div> with nothing
# between it and the next card open, the header is isolated in its own card. FAIL.
# The line after the closing </div> of the header section must be an input element,
# not another <div className=... card.
```

**✅ Correct pattern — header and inputs in one card:**
```jsx
<div className={`${c.card} border ${c.border} rounded-xl shadow-sm p-5 space-y-4`}>
  <div className="pb-3 border-b border-zinc-500">
    <h2 className={`text-xl font-bold ${c.text}`}>
      <span className="me-2">{tool?.icon ?? '❓'}</span>{tool?.title ?? 'Fallback Title'}
    </h2>
    <p className={`text-sm ${c.textSecondary}`}>{tool?.tagline ?? 'Fallback tagline'}</p>
  </div>
  {/* inputs go here — inside the same card */}
  <div>
    <label ...>...</label>
    <input ... />
  </div>
  <button ...>Submit</button>
</div>
```

**❌ Wrong pattern — header-only card (discovered PronounceItRight / SensoryMinefieldMapper audit, v4.35):**
```jsx
{/* WRONG — header isolated in its own card */}
<div className={`${c.card} border ${c.border} rounded-xl shadow-sm p-5`}>
  <div className="pb-3 border-b border-zinc-500">
    <h2>...</h2>
    <p>...</p>
  </div>
</div>  {/* ← card closes with no inputs inside */}

{/* inputs in a completely separate card below */}
<div className={`${c.card} border rounded-xl p-5`}>
  <input ... />
</div>
```

This passes the gradient-blocking scan (because `<h2>` IS inside a `c.card`) but produces two cards where one belongs, creates visual redundancy, and separates the tool's identity from its action.

**Critical values:**
| Class | Rule |
|-------|------|
| `border ${c.border}` | Always present — card edge against gradient |
| `shadow-sm` | Never `shadow-lg` |
| `border-b border-zinc-500` | Always hardcoded — `${c.border}` is near-invisible in light mode |
| `{tool?.icon}` before `{tool?.title}` | Icon always left of title — never after, never hardcoded |
| `c.textSecondary` on tagline | Not `c.textMuted` |
| Inputs inside the same card | Never in a separate card below the header card |
| Header is the **first** thing inside the card | No input elements, pickers, tabs, or navigation may appear before the header — they must all follow the `border-b` divider |
| `border-b border-zinc-500` is on an **inner div**, not the outer card div | The outer card has `px-5` padding; the `border-b` div sits inside it — so the divider line is inset from the card edges, not edge-to-edge |

> ⚠️ **BUG PATTERN — Input controls rendered before the header (discovered PronounceItRight audit, v4.35)**
> A category picker strip was placed as its own element *before* the input card, making it the first visible UI inside the gradient frame — above the tool title. The fix is to move all input controls inside the card, below the `border-b border-zinc-500` divider. Nothing should precede the header inside the gradient frame.

**❌ Wrong pattern — border-b placed on the outer padded div (edge-to-edge divider):**
```jsx
{/* WRONG — border runs wall-to-wall, visually heavy */}
<div className="flex items-start justify-between px-5 pt-5 pb-3 border-b border-zinc-500">
  <h2>...</h2>
</div>
```

**✅ Correct pattern — border-b on an inner div, inside the padded container (inset divider):**
```jsx
{/* CORRECT — padding wraps both the header content and the border */}
<div className="px-5 pt-5">
  <div className="flex items-start justify-between pb-3 border-b border-zinc-500">
    <h2>...</h2>
  </div>
</div>
```

> ⚠️ **BUG PATTERN — Edge-to-edge header divider (discovered DriveHome / SafeWalk, March 2026)**
> Placing `border-b border-zinc-500` on the same div that carries `px-5` padding causes the border to run from card edge to card edge — visually heavy and inconsistent with all other tools. The `border-b` must always be on a child div, inside the padded wrapper, so the line is naturally inset.

> ⚠️ **EXCEPTION — Replace-mode tools (inputs disappear on results)**
>
> Some tools replace their entire input form with the results view — the inputs
> are conditionally rendered with `{!results && renderInput()}` and disappear
> entirely when results load. This creates a problem: if the header lives inside
> the input card, it vanishes when results appear, breaking the persistent-header
> requirement from the compliance prompt.
>
> **The two legitimate patterns are therefore:**
>
> | Pattern | When to use |
> |---------|-------------|
> | **Header + inputs unified in one card** (standard) | Inputs remain visible alongside results, OR tool uses tabs. This is the default — always prefer it. |
> | **Input-state card + results-state card** (replace-mode exception) | Inputs are fully replaced by results (`{!results && renderInput()}`). Header lives inside the input card during input phase; a separate persistent header card (with reset button) appears during the results phase. |
>
> **Replace-mode implementation:**
>
> ```jsx
> // Input phase — header inside the unified input card (MarkupDetective style):
> const renderInput = () => (
>   <div className={`${c.card} border ${c.border} rounded-xl shadow-sm p-5 space-y-4`}>
>     <div className="pb-3 border-b border-zinc-500">
>       <h2 className={`text-xl font-bold ${c.text}`}>
>         <span className="me-2">{tool?.icon ?? '❓'}</span>{tool?.title ?? 'Fallback'}
>       </h2>
>       <p className={`text-sm ${c.textSecondary}`}>{tool?.tagline ?? 'Fallback tagline'}</p>
>     </div>
>     {/* inputs below */}
>   </div>
> );
>
> // Results phase — persistent standalone header card with reset button.
> // IMPORTANT: use a ternary (not &&) to avoid breaking the audit script's
> // S5.5 cross-ref region detection:
> return (
>   <div className={`space-y-4 ${c.text}`}>
>     {!results && renderInput()}
>     {results ? (
>       <div className={`${c.card} border ${c.border} rounded-xl shadow-sm p-5`}>
>         <div className="pb-3 border-b border-zinc-500">
>           <div className="flex items-start justify-between">
>             <div>
>               <h2 className={`text-xl font-bold ${c.text}`}>
>                 <span className="me-2">{tool?.icon ?? '❓'}</span>{tool?.title ?? 'Fallback'}
>               </h2>
>               <p className={`text-sm ${c.textSecondary}`}>{tool?.tagline ?? 'Fallback tagline'}</p>
>             </div>
>             <button onClick={handleReset} className={`${c.btnSecondary} px-3 py-1.5 rounded-lg text-xs font-bold`}>
>               ↺ Start Over
>             </button>
>           </div>
>         </div>
>       </div>
>     ) : null}
>     {results && renderResults()}
>   </div>
> );
> ```
>
> **Critical detail — use ternary, not `&&`, for the results-phase header card.**
> `{results && (` triggers the audit script's inline-JSX split at that point,
> causing cross-refs inside `renderResults()` to land in the wrong region and
> produce a false S5.5 failure. `{results ? (...) : null}` avoids the match.
>
> *Added Session 100, April 2026. Reference tool: Bookmark.js.*

---

### PF-4 · Header Violations

There are two distinct header violations — both involve `c.card` near `<h2>`, but they are different problems with different fixes:

| Violation | Pattern | Effect | Fix |
|-----------|---------|--------|-----|
| **Gradient blocker** (v4.34) | `<h2>` in its own `c.card` with no inputs, placed as the first element | White card sits over the ToolPageWrapper gradient, category color invisible | Remove the card — make header bare `<h2>` + `<p>` |
| **Header-only card** (v4.35) | `<h2>` in a `c.card` that closes immediately before a separate input card | Two cards instead of one, identity separated from action | Fold header into the top of the input card with `border-b border-zinc-500` divider |

The PF-4 scan previously only caught the first violation. Both must now be checked:

```bash
# Violation 1 — Hardcoded text in h1/h2:
grep -n '<h[12][^>]*>[^{<]' ComponentName.js
# Must return zero results

# Violation 2 — Header card closes before inputs (header-only card):
# Find the border-b border-zinc-500 divider line:
grep -n "border-b border-zinc-500" ComponentName.js
# Read 4-6 lines after that line number in the file.
# If the pattern is: </div> → </div> → {/* inputs or next card */}
# with no input elements between the divider's parent close and the next sibling,
# the header is isolated. FAIL — fold inputs into the same card.

# Violation 3 — First c.card is a header-only card (gradient blocker):
grep -n "c\.card" ComponentName.js | head -3
# Read those lines. The first c.card must contain inputs, not just a header.
```

---

### PF-5 · ActionBar and Copy/Share/Print Buttons

The global ActionBar — rendered automatically by `ToolPageWrapper` via `useRegisterActions` — is the **only** sanctioned copy, share, and print mechanism in any tool. No inline buttons of any kind may duplicate these actions.

**Scan — all must return zero results:**
```bash
grep -n "<ActionBar" ComponentName.js
# Must return zero — inline ActionBar is forbidden

grep -n "CopyBtn\|PrintBtn\|ShareBtn" ComponentName.js | grep -v "^import"
# Must return zero — inline copy/share/print buttons are forbidden

grep -n "copyToClipboard\|navigator\.clipboard\|copiedField\|copiedIndex\|setCopied" ComponentName.js
# Must return zero — local clipboard logic is forbidden
```

**Fix:** Replace any inline `<ActionBar>`, `<CopyBtn>`, `<PrintBtn>`, or `<ShareBtn>` in JSX with `useRegisterActions(buildFullText(), tool?.title || 'Tool Name')` placed AFTER `buildFullText` is declared. Tools that previously imported `CopyBtn` solely to satisfy an audit check should remove the import entirely — `CopyBtn` is only imported by tools that actually render it inline (the ContextCollapse exception).

**Why this rule exists:** Inline copy buttons duplicate the global action bar, producing redundant UI (e.g. two Copy buttons visible at once). They also fragment the copy content — each inline button copies only a subset of results, while `useRegisterActions` copies everything via `buildFullText`. When users see inline buttons, they lose trust in the global bar and both become confusing.
---

### PF-6 · Keyboard Handler

```bash
# Blocked tags — only SELECT allowed:
grep -n "tag === 'INPUT'\|tag === 'TEXTAREA'" ComponentName.js
# Must return zero results

# Stale closure check — direct function calls are violations:
grep -n "document.addEventListener.*keydown" ComponentName.js -A5 | grep -v "Ref\|current\|handler"
# Handler must call handleXxxRef.current?.() not handleXxx() directly

# canSubmit check — handler must not bypass disabled logic:
grep -n "disabled={" ComponentName.js | grep -v "loading" | head -5
# Any disabled condition beyond just loading must be mirrored as a canSubmitRef

# COVERAGE CHECK 1 — multi-view tools must wire every submit-capable view:
grep -c "setActiveTab\|setView\|activeTab ===\|view ===" ComponentName.js
# If result > 2, this is a multi-view tool. Then run:
grep -n "viewRef\|tabRef\|modeRef" ComponentName.js
# Must return at least one result — zero on a multi-view tool = FAIL (keyboard broken on secondary views)
grep -n "viewRef\.current\|tabRef\.current\|modeRef\.current" ComponentName.js | grep -v "useRef\|\.current ="
# Must appear inside the keyboard handler body, not just as assignment

# COVERAGE CHECK 2 — count async submit handlers vs wired refs:
grep -c "const handle[A-Z][a-zA-Z]* = async\|async function handle[A-Z]" ComponentName.js
# Note the count (N). Then verify N matching handleXxxRef.current?.() calls exist:
grep -n "Ref\.current?.()" ComponentName.js
# Count must equal number of distinct submit handlers exposed by the tool.
# Fewer refs than handlers = some submit action unreachable by keyboard.

# COVERAGE CHECK 3 — every submit view has its own canRef:
grep -n "canSubmitRef\|can[A-Z][a-zA-Z]*Ref" ComponentName.js
# Must have one canRef per submit-capable view.
# Each canRef must mirror that view's button's disabled condition — read and verify.
```

**Correct pattern — single mode:**
```js
const handleSubmitRef = useRef(null);
const canSubmitRef = useRef(false);

// Assigned every render, always fresh:
handleSubmitRef.current = handleSubmit;
canSubmitRef.current = !!primaryInput.trim(); // mirror the button's disabled condition exactly

useEffect(() => {
  const handler = (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'SELECT') return;
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !loading && canSubmitRef.current)
      handleSubmitRef.current?.();
  };
  document.addEventListener('keydown', handler);
  return () => document.removeEventListener('keydown', handler);
// eslint-disable-next-line react-hooks/exhaustive-deps
}, [loading]);
```

**For multi-mode tools**, also track mode and per-mode validity:
```js
const modeRef = useRef(null);
modeRef.current = mode;
// canSubmitRef mirrors the disabled condition for whichever mode is active:
canSubmitRef.current = !!currentRole.trim() && (mode !== 'map' || !!targetRole.trim());

// Inside handler, route by mode:
if (modeRef.current === 'explore') handleExploreRef.current?.();
else handleAnalyzeRef.current?.();
```

> ⚠️ **BUG PATTERN — keyboard handler bypasses disabled logic**
> The submit button has `disabled={!canSubmit || loading}` but the keyboard handler only checks `!loading`. The handler fires, the function hits validation, throws an error or silently does nothing — keyboard appears broken. Always track the full disabled condition in `canSubmitRef` and check it in the handler.

---

### PF-7 · Scroll useEffect

```bash
grep -n "setTimeout" ComponentName.js | grep -v "clearTimeout"
# Any hit is a violation — every setTimeout needs clearTimeout in the return

# COVERAGE CHECK — every below-fold result needs a scroll useEffect:
grep -n "const \[.*[Rr]esult\b\|const \[results\b" ComponentName.js | grep "usePersistentState\|useState" | grep -v "Loading\|Ref"
# Note the count (N) of distinct result variables.
grep -n "scrollIntoView" ComponentName.js | wc -l
# If scroll count < result count, flag each un-scrolled result for review.
# Not every result requires scroll (e.g. results that replace the form above the fold),
# but any result that appears below existing content with no scroll = likely UX bug.
```

**Correct pattern:**
```js
const resultsRef = useRef(null);

useEffect(() => {
  if (!results || !resultsRef.current) return;
  const t = setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200);
  return () => clearTimeout(t);
// eslint-disable-next-line react-hooks/exhaustive-deps
}, [results]);
```

*Reference case: BatchFlow (scroll-to-results plus four additional scroll useEffects — one per controls-bar panel: share, progress, saveTemplate, weekly — each attached to its own `useRef` and watching its own toggle state, solving the "click does nothing visible" bug when panels render below the fold).*

**Anti-jump guidance:** The scroll anchor should live at the seam between the input card and the results area — standard placement. When that placement is adopted, any conditional content between the submit button and the anchor (pre-result cross-refs, error reservations, session-state panels) becomes visible scroll-travel distance when scroll fires. This creates a jarring "jump" effect as the user watches unrelated content whiz past. **Mitigation: hide pre-result cross-refs during loading states** by wrapping them in `{!loading && !compareLoading && (...)}`. Pre-result prompts like "Need X first? Try [Tool]" are semantically irrelevant once the user has committed to submit; hiding them collapses the vertical gap and makes the scroll-to-skeleton motion feel adjacent to the click. Same principle applies to any other pre-result-only content that sits between submit and the scroll anchor. Reference case: NameAudit (pre-result NameStorm cross-ref wrapped in `{!loading && !compareLoading && ...}` to eliminate ~130px of scroll-travel past it).

---

### PF-8 · useRegisterActions

```bash
# TDZ check — useRegisterActions must come AFTER buildFullText:
grep -n "useRegisterActions\|const buildFullText\|const buildText\|const buildCopy" ComponentName.js
# useRegisterActions line number must be GREATER than build function line number

# COVERAGE CHECK — buildFullText must include every result variable:
grep -n "const \[.*[Rr]esult\b\|const \[results\b" ComponentName.js | grep "usePersistentState\|useState" | grep -v "Loading\|Ref"
# Note each result variable name. Then verify each one appears inside the build function body:
grep -n "buildFullText\|buildText\|buildCopy\|buildFull" ComponentName.js
# Read the build function (use view tool) — any result variable absent from it
# means that content is never included in copy/export. That is a silent data loss.
```

**Correct pattern:**
```js
const buildFullText = useCallback(() => {
  if (!results) return '';
  const lines = ['Tool Name', ''];
  // ...
  lines.push(BRAND);
  return lines.join('\n');
}, [results]);

useRegisterActions(buildFullText(), tool?.title || 'Tool Name'); // AFTER buildFullText
```

---

### PF-9 · Cross-References

Cross-references are **mandatory**. Every tool must link to at least one related tool. Absence of cross-refs is a violation, not a pass. Cross-refs may appear on multiple pages/branches of a multi-page tool — each page's cross-ref group is counted independently.

```bash
# MANDATORY — must have at least 1:
grep -c 'href="/' ComponentName.js
# Zero = VIOLATION

# Per-cluster cap — max 3 links within ~5 lines of each other (one footer/sidebar/paragraph):
awk '/href="\//{c++; if (NR-p<=5) g++; else g=1; p=NR; if (g>3) print "Cluster of "g" at line "NR}' ComponentName.js
# Any output = VIOLATION — spread clusters across pages or remove extras

# No target=_blank:
grep -n 'target=' ComponentName.js
# Must return zero results

# Correct href format (/PascalCase, no /?tool=):
grep -n 'href=' ComponentName.js
# Each must be /ToolName format

# Emoji before name:
grep -n 'href="/' ComponentName.js
# Each link text must start with an emoji
```

**Cap clarified (v4.38, Session 101, April 2026):** The cap is **3 per cluster**, not 3 per tool. A "cluster" = cross-ref links appearing within ~5 source lines of each other — typically a single footer, sidebar, or inline paragraph. Separate pages/branches of the same tool each get their own cluster budget. Preferred: 1–2 links per cluster. The audit script (`audit_v2-3-2.py` S5.5) enforces this by grouping adjacent hrefs into clusters and flagging any cluster with >3.

**Placement rules:**
- **Pre-result:** one inline sentence at the **foot of the tool**, wrapped in `{!results && (...)}`. Never above the form.
- **Post-result:** a related-tools block at the **end** of the results section, after the outcome and its next steps
- Multi-page tools: at least one cross-ref per primary page/branch
- Use `cross-reference-map.md` to find the correct tools for each cluster

> **A cross-ref must never interrupt the flow to the primary action.** (Owner
> decision, 2026-08-11.) Cross-refs are still mandatory — the argument is about
> where they sit, not whether they exist. A link above the form asks the visitor
> to consider leaving before they have done the thing they came for, which is
> the opposite of "one primary action per screen" (Experience Guidelines #4) and
> of "every paragraph should earn its place" (#7).
>
> This reverses the older "below the submit button, inside the input card"
> guidance, which produced exactly that interruption in 13 of 126 tools.
> DateNight is the reference implementation: the DecisionCoach line sits after
> the History / Rut check / Date jar row, still gated on `!results`, so it is
> visible only before a plan exists and only once everything else is done with.
>
> S5.5 counts a link inside an explicit `{!results && …}` guard as a pre-result
> cross-ref wherever it appears in the file, so the correct placement passes.
> **Sweep, 2026-08-11.** All 13 offenders turned out to already carry a
> cross-ref BELOW the submit button, so the one above it was a duplicate
> rather than the only link. Six had a properly `!results`-guarded ref at the
> foot and simply had the duplicate deleted: CultureBriefing, GriefGuide,
> IdeaAutopsy, MentalHealthNavigator, SleepArchitect, SocialBatteryAdvisor.
> Seven have no guarded foot ref, so theirs must be MOVED, not deleted, or
> they lose pre-result coverage entirely — still outstanding: BuyWise,
> DriveHome, GentlePushGenerator, LaundroMat, RecipeChaosSolver, SafeWalk,
> SubscriptionTamer.

**Correct pattern:**
```jsx
<div className={`${c.cardAlt} border ${c.border} rounded-xl p-4`}>
  <p className={`text-[10px] font-bold ${c.textMuted} uppercase mb-2`}>🔗 Related tools</p>
  <div className="flex flex-wrap gap-3">
    <a href="/ToolNameA" className={`text-xs ${linkStyle}`}>🔨 Tool Name A</a>
    <a href="/ToolNameB" className={`text-xs ${linkStyle}`}>📋 Tool Name B</a>
  </div>
</div>
```

*Reference case: ArgumentSimulator (pre-result `/BeliefStressTest` in the input card, conditional `/RoastMe` shown only when intensity is unhinged, post-result cluster of `/PlotTwist` + `/WrongAnswersOnly`). Three clusters, each at or under the max-3 limit, each thematically tight.*

---

### PF-10 · Hook Ordering

```bash
FIRST_EFFECT=$(grep -n "useEffect" ComponentName.js | head -1 | cut -d: -f1)
LAST_STATE=$(grep -n "useState\|usePersistentState" ComponentName.js | tail -1 | cut -d: -f1)
echo "Last state: $LAST_STATE | First effect: $FIRST_EFFECT"
# LAST_STATE must be less than FIRST_EFFECT
```

**Required order inside component:**
1. `useClaudeAPI()` + `useTheme()`
2. `const c = { ... }` + aliases + `linkStyle`
3. All `useState` declarations
4. `useRef` and `usePersistentState` (either order — the reference declares persistent state before refs; the gate only requires useState-before-usePersistentState and all state/refs before the first useEffect)
6. Handler functions
7. `const buildFullText = ...`
8. `useRegisterActions(...)`
9. Scroll `useEffect`
10. Keyboard `useEffect`
11. Render helpers / return

---

### PF-11 · Root Div

```bash
grep -n "min-h-screen" ComponentName.js
# Must return zero results — ToolPageWrapper provides all background/frame styling
```

**Correct root:**
```jsx
return (
  <div className={`space-y-4 ${c.text}`}>
    {/* content */}
  </div>
);
```

---

### PF-12 · Common Typos

```bash
grep -n "textSecondaryondary\|btnSecondaryondary" ComponentName.js
# Must return zero — fix: → textSecondary / btnSecondary

grep -n ";;" ComponentName.js
# Must return zero — fix: remove extra semicolon
```

---

### PF-13 · BRAND Constant

```bash
grep -n "const BRAND" ComponentName.js
# Must show: const BRAND = '\n\n— Generated by DeftBrain · deftbrain.com'

grep -n "BRAND" ComponentName.js | grep -v "const BRAND"
# Must return at least one result — BRAND must be used, not just defined

grep -n "Generated by DeftBrain" ComponentName.js | grep -v "BRAND\|const "
# Must return zero — no hardcoded branding strings
```

---

### PF-14 · Submit Button

```bash
grep -n "w-full.*btnPrimary\|btnPrimary.*w-full" ComponentName.js
# Must return at least one result

grep -n "⏳" ComponentName.js
# Must return zero — use tool?.icon with animate-spin instead
```

**Correct pattern:**
```jsx
<button
  onClick={handleSubmit}
  disabled={!canSubmit || loading}
  className={`w-full ${c.btnPrimary} disabled:opacity-40 font-bold py-3 rounded-lg flex items-center justify-center gap-2 min-h-[48px]`}
>
  {loading
    ? <><span className="inline-block animate-spin">{tool?.icon ?? '⚙️'}</span> Working...</>
    : <><span className="me-1">{tool?.icon ?? '❓'}</span> Submit Label</>}
</button>
```

**Multi-mode exception:** In tools with multiple functional modes (tabs, views, or sub-tools) where each mode has its own submit button with a distinct semantic purpose, each mode's **idle-state** icon may use a topical emoji matching that mode's action (e.g., ⚖️ Calibrate, 🔁 Fix, 🔎 Detect, 💬 Decode). The **loading-state** icon must still spin `tool?.icon` in every mode — that consistency is what tells users "this is still the same tool, just working." The shared `<Spinner />` helper is the canonical way to enforce this:

```jsx
const Spinner = () => <span className="animate-spin inline-block me-2">{tool?.icon ?? '⚙️'}</span>;
// …
<button onClick={handleFix} disabled={…} className={`... ${c.btnPrimary}`}>
  {loading ? <><Spinner />Fixing...</> : <><span className="me-2">🔁</span> Diagnose & Fix</>}
</button>
```

Single-mode tools retain the strict rule: `tool?.icon` in both branches.

*Reference case: ApologyCalibrator (13 modes, each with topical submit icon, shared `Spinner` helper using `tool?.icon` for loading).*

**Per-item exception — a ROW of buttons sharing one loading flag.** When several
buttons are rendered from a `.map()` and all disable on the same flag, plain
`disabled:opacity-40` is actively wrong: every sibling dims identically, so the
button the user actually pressed is indistinguishable from the ones they didn't,
and the click reads as "nothing happened." Use
[`src/components/PendingAction.js`](../src/components/PendingAction.js) — never
hand-roll this:

```jsx
import { PendingBtn, usePendingKey } from '../components/PendingAction';
const [pending, runPending] = usePendingKey();
// …
{items.map(item => (
  <PendingBtn key={item.id} itemKey={item.id} pending={pending}
    icon={pending === item.id ? (tool?.icon ?? '⚙️') : '🔍'}
    onClick={() => runPending(item.id, () => handleThing(item))}
    disabled={loading} className={`text-xs ${c.btnSecondary}`}>
    {t('deep_dive')}
  </PendingBtn>
))}
```

The pressed button keeps full opacity, gains `ring-2 ring-current`, and spins the
tool icon; its siblings dim as usual. `pendingClass()` is the only ternary PF-13
accepts in place of a literal `disabled:opacity-40` (audit v2.8) — arbitrary
`${loading ? a : b}` remains banned. If the answer lands far below the button
(e.g. in a results list), also render a pulsing skeleton card where it will
appear, so the wait is visible at both ends.

**Do NOT** emit both `disabled:opacity-40` and `disabled:opacity-100` expecting
the latter to win — same specificity, and Tailwind's emitted order decides it the
other way. Emit exactly one, which is what `pendingClass()` does.

*Reference case: BuyWise "Want to Know More?" pills (2026-07-30). The same shape
was found in six other tools by AST scan; all now use this component.*

---

### PF-15 · Required Field Asterisks

Asterisks on required fields are **mandatory**. Every required input must have a visible `*` rendered using `c.required` (amber). A tool with any unasterisked required field is a compliance failure. Muted or red asterisks are also failures.

**Scan:**
```bash
# Confirm c.required is defined in the c block:
grep -n "required:" ComponentName.js | head -3
# Must show: required: isDark ? 'text-amber-400' : 'text-amber-700'

# Confirm c.required is used:
grep -n "c\.required" ComponentName.js
# Must return at least one result

# Scan for asterisks NOT using c.required:
grep -n '"\*"\|'"'"'\*'"'" ComponentName.js | grep -v "c\.required"
# Must return zero results — all asterisks must go through c.required

# Check labels on required fields have an asterisk:
grep -n "<label" ComponentName.js | grep -v "\*" | head -20
# Review each — any label for a required input without an asterisk is a FAIL
```

**Correct pattern:**
```jsx
<label className={`block text-sm font-medium ${c.labelText} mb-1`}>
  Describe the behavior <span className={c.required}>*</span>
</label>
<textarea ... />
```

**Rules:**
| Rule | Detail |
|------|--------|
| Asterisk is mandatory | Every required field must have one — no exceptions (see exemption below) |
| Color | `c.required` only — `text-amber-400` dark / `text-amber-700` light |
| Never `c.textMuted` | Muted asterisks are invisible and therefore useless |
| Never `text-red-500` | Red belongs to the error/danger semantic — not form marking |
| Placement | Inside the `<label>`, after the label text, in a `<span className={c.required}>*</span>` |
| Optional fields | No asterisk — silence means optional |

> ⚠️ **EXEMPTION — Chat-style send and inline quick-add inputs**
>
> Inputs that participate in a chat-shape interaction or inline quick-add list are exempt from the asterisk requirement, even when their submit/add button is disabled-on-empty. Real chat UIs (Slack, Messenger, Apple Messages) don't asterisk message inputs — the disabled send button alone communicates "needs text first," and an asterisk on a chat input feels like a form-validation artifact in the wrong context.
>
> **Two qualifying shapes:**
>
> 1. **Chat-style send.** A single text field paired with a send button (often arrow-glyph or paper-plane), where each submission becomes a message in a conversation thread above. The input clears on send and is reusable for the next message.
> 2. **Inline quick-add list.** A small text field paired with an add button, where each submission appends to a visible list (notes, tags, items). The input clears on add and is reusable for the next item.
>
> **Both must satisfy:**
> - The input is visually lightweight (no header label above it, or only an inline placeholder/icon)
> - The submission is *additive* — it appends to a thread/list, not a primary form submit
> - The button itself communicates state (disabled when empty, active when typed)
>
> **Anything that doesn't match these shapes is NOT exempt.** A primary form field with a "Submit" or "Analyze" button is always asterisked, no matter how short its label or how single it is on the page.
>
> *Reference cases: ApologyCalibrator `practiceInput` (Practice mode chat-style send) and `note` (Repairs mode inline follow-up quick-add). Both decided exempt during the Bucket 3 design call, Session 2026-05-02.*

**⚠️ Audit false-negative — dot-nested required fields:** `audit_v2-3-2.py`'s PF-15 extractor matches `!variable.trim()` in the submit button's `disabled={...}` expression. It does **not** correctly handle dot-nested paths like `!form.whatHappened.trim()` or `!fixForm.theirReaction.trim()` — it captures only `form`/`fixForm` as the variable name, then fails to find an input with `value={form}` (because the actual binding is `value={form.whatHappened}`), and silently skips the check. Tools that collect all user input into a single form object (common pattern for multi-field tools) will pass the audit despite missing every asterisk.

During audit, manually verify required-field asterisks by listing every submit button's `disabled={}` expression and tracing each negated variable back to its input label. If the asterisk isn't on the label, add it.

*Reference case: ApologyCalibrator (13 modes, 11 required fields bound to nested form state — `calForm.whatHappened`, `detectForm.draft`, `culForm.culture`, etc. — all passed structural audit, all were missing asterisks until manually corrected).*

---

### PF-16 · Reset Button — One, Top-Right, Always

Every tool has exactly **one** reset control. It lives in the top-right corner of the input card header, on the same row as the `<h2>` title. No other reset, "New", "Clear", or "Start Over" button may appear anywhere else in the tool.

**Scan:**
```bash
grep -n "handleReset\|onClick.*reset\|Start Over\|startOver" ComponentName.js | grep -i "button\|btn"
# Must return exactly 1 result (multi-view tools legitimately show N — see PF-16 EXCEPTION below)
# More than 1 = duplicate reset buttons — FAIL
# Zero = no reset button — FAIL
```

**✅ Correct pattern:**
```jsx
<div className="mb-4 pb-3 border-b border-zinc-500">
  <div className="flex items-center justify-between">
    <div>
      <h2 className={`text-xl font-bold ${c.text} flex items-center gap-2`}>
        <span className="me-2">{tool?.icon ?? '❓'}</span>{tool?.title ?? 'Fallback'}
      </h2>
      <p className={`text-sm ${c.textSecondary}`}>{tool?.tagline ?? 'Fallback tagline'}</p>
    </div>
    {(results || input.trim()) ? (
      <button onClick={handleReset} className={`${c.btnSecondary} px-3 py-1.5 rounded-lg text-xs`}>
        ↺ Start Over
      </button>
    ) : null}
  </div>
</div>
```

**❌ Wrong — reset in the submit row:**
```jsx
<div className="flex gap-3">
  <button onClick={handleAnalyze} className={`flex-1 ${c.btnPrimary}...`}>Analyze</button>
  <button onClick={handleReset} className={`${c.btnSecondary}...`}>New</button>  {/* ← WRONG */}
</div>
```

**❌ Wrong — reset inside the results block:**
```jsx
{results && (
  <div>
    ...
    <button onClick={handleReset}>Start Over</button>  {/* ← WRONG */}
  </div>
)}
```

**Critical values:**

| Rule | Requirement |
|------|-------------|
| **Count** | Exactly 1 reset button per tool |
| **Position** | Top-right of header `flex justify-between` row |
| **Visibility** | Hidden on fresh load; shown when `results` set or primary input has content |
| **Style** | Always `c.btnSecondary` — never `c.btnPrimary` |
| **Label** | Any clear label: "↺ Start Over", "New", "Clear", "Reset" |
| **Never in submit row** | The `flex gap-3` row at the bottom of inputs is for submit only |
| **Never in results block** | No reset inside `{results && (...)}` |

*Added v4.37, Session 100, April 2026.*

*Reference case: AwkwardSilenceFiller (conditional visibility guard checks multiple input sources before showing the button — `(results || panicResult || customContext.trim() || scenario || landmines.trim()) ? <button .../> : null` — so the button only appears once the user has started interacting, not on the blank initial state).*

---

### PF-16 EXCEPTION · Multi-view tools

Some tools render fundamentally different UIs depending on a `view` state machine — e.g. `view === 'setup'` vs `view === 'practice'` vs `view === 'reflection'` vs `view === 'review'`. Each view is a self-contained screen with its own header. The runtime user sees **exactly one view at a time**, and that view has **exactly one reset button** in its header.

In source code, this manifests as N `<button onClick={handleReset}>` declarations — one per view branch — all calling the same canonical `handleReset()`. They are mutually exclusive at runtime; the duplication is structural, not behavioral.

**This is the only sanctioned exception to the "exactly 1 reset button" count rule.**

**Conditions for the exception (all five must hold):**

1. The tool has a top-level `view` (or equivalent) state variable controlling which screen renders.
2. The `view` branches are mutually exclusive — only one renders at a time, typically a chain of `view === 'X' && (...)` or a switch.
3. **All** reset buttons call the same single `handleReset()` (or equivalent) function — no branching reset logic.
4. **All** reset buttons sit in their respective view's header position — top-right, horizontally aligned with the `<h2>` title, on the same row.
5. **All** reset buttons use `c.btnSecondary` and a consistent label (e.g. `↩ Start Over`).

If any of those five conditions fails, the exception does not apply — fix it as a normal PF-16 violation.

**Reference case:** `GentlePushGenerator` — 13 view branches (`setup`, `pick`, `acknowledge`, `attempted`, `reflection`, `countdown`, `ladder`, `review`, plus several practice modes), each with its own `↩ Start Over` button in its header. All 13 call the same `handleReset()`. The audit script's PF-16 count check fires a false positive on these tools — manual inspection required to confirm the exception applies.

**Audit-script note:** The script counts `onClick={handleReset}` source occurrences, not runtime occurrences. It cannot distinguish multi-view tools from genuine duplicates. Tools flagged with `>1 reset buttons detected` must be manually inspected against the five conditions above.

*Bruce-stated principle (Session 2026-05-02): "Normally there should only be one reset button and that should be horizontally aligned with the tool title, aligned right. There should always be a reset button in this location only."*

---

### PF-17 · Try Example Button

A "Try Example" button pre-fills the form with a realistic, high-quality input that demonstrates what the tool can do. It lowers first-use friction and sets the quality bar for what good input looks like.

**When to include:**
- Multi-field tools where filling everything in feels daunting
- Tools with non-obvious input formats (e.g. "stopped at Season 3, Episode 4")
- Tools whose output quality depends heavily on rich, specific input
- Tools where a first-time user might not know how to start

**When to skip:**
- Single-input tools where the placeholder already does the job
- Random or generative tools with no meaningful input
- Tools with highly personal inputs where a generic example feels hollow

**Scan:**
```bash
grep -n "loadExample\|Try example\|EXAMPLES\b" ComponentName.js
# If the tool qualifies (see criteria above), one of these must be present
```

**Pattern — single mode:**
```js
// Module-level constant, above the component:
const EXAMPLE = {
  topic: 'Should cities ban cars from downtown cores?',
  position: 'Yes — the benefits outweigh the disruption',
};

// Inside component, after other handlers:
const loadExample = useCallback(() => {
  setTopic(EXAMPLE.topic);
  setPosition(EXAMPLE.position);
}, []);
```

**Pattern — multi-mode tool (keyed by active mode):**
```js
// Module-level constant, above the component:
const EXAMPLES = {
  show:   { title: 'Succession', stoppedAt: 'Season 2, Episode 7' },
  book:   { title: 'Project Hail Mary', stoppedAt: 'Chapter 15' },
  game:   { title: 'Elden Ring', stoppedAt: 'Just beat Rennala' },
  sports: { title: 'Boston Celtics', stoppedAt: 'December 2024' },
};

// Inside component, after other handlers:
const loadExample = useCallback(() => {
  const ex = EXAMPLES[mode];
  if (ex) { setTitle(ex.title); setStoppedAt(ex.stoppedAt); }
}, [mode]);
```

**Button placement — THE standard, no exceptions, no variants (2026-07-21):**

A single header-color pill, in the header card, on its own line **directly under
the tagline `<p>`**. This is what 124/124 tools do (MarkupDetective reference).
Not "alongside the submit button" (the old April spec — obsolete), not centered
in the body, not a multi-example chip panel. One button, one place.

```jsx
// Header card — icon+title <h2>, then tagline <p>, then the pill:
<p className={`text-sm ${c.textSecondary}`}>{tool?.tagline ?? t('xx_tagline')}</p>
<button onClick={loadExample} disabled={loading}
  style={{ backgroundColor: (tool?.headerColor ?? '#888888') + '80' }}
  className={`mt-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border disabled:opacity-40 ${isDark ? 'text-white border-white/40' : 'text-gray-800 border-transparent'}`}>
  {t('try_example')}
</button>
```

If a tool has several distinct example inputs, `loadExample` still takes **no
argument** — it loads `EXAMPLES[0]` (or the current mode's example). Do not
render a picker of multiple example chips.

**Rules:**

| Rule | Detail |
|------|--------|
| Placement | Header card, own line, **immediately after the tagline `<p>`** — nowhere else |
| Style | The `headerColor + '80'` pill above, verbatim — never `c.btnPrimary`/`c.btnSecondary` |
| Label | `t('try_example')` — the shared catalog key, no emoji, no variation |
| Signature | `loadExample` takes **no args**; multi-example tools default to `EXAMPLES[0]` / the active mode |
| Module-level constant | `EXAMPLE` or `EXAMPLES` defined above the component, never inline |
| Realistic content | The example must produce genuinely useful output — not a toy demo |
| `useCallback` | wrap in `useCallback` with mode/variant in dep array if multi-mode |

*Added v4.38 (Try Example), Session 101, April 2026. Placement standardized to
the header pill (no variants) 2026-07-21 — the old "alongside submit" spec never
matched practice; DVP/DVT/GhostWriter/MHP/TheGap/TheAlibi/TipOfTongue normalized.*

---

## Additional gated rules (enforced by `audit_v2-3-2.py`, no long-form section here)

These fail a push but don't need their own prose — the one-liner + the audit
script's check is the spec. `python3 scripts/diff-audit.py <file>` reports them.

| Rule | Fails when |
|---|---|
| PF-12b | a state var is named `history` (or other built-in shadow) — breaks React Router |
| PF-17b | Try Example isn't the standard header pill / uses a multi-example chip picker (see PF-17) |
| PF-18a–d | an ActionButton import, React hook, `BRAND`, `CROSS_REFS`, or `linkStyle` is declared but never used |
| PF-18e | an `<a>` has an empty/fragment-only href (use a `<button>` styled as a link) |
| PF-19 | a growable input list doesn't auto-focus the newly added field |
| PF-20 | `setError()` is called but `error` is never rendered, or `error.message` is rendered raw |
| PF-21 | chained `results.x.y` access in JSX without optional chaining |
| PF-22 | an inline `<CopyBtn>` in JSX (use the shared ActionButtons) — one named exemption, see below |
| PF-24 | `useTheme()` destructured as `{ theme }` instead of `{ isDark }` |
| PF-25 | a history cap > 6 without a documented exception comment |
| PF-26 | `useRegisterActions` passed a function reference instead of the built result |
| PF-27 / PF-28 | the reset / Try-Example button exists only inside a render helper, never in the main return |

---

## CATEGORY COLOR MAP
> Reference data for `headerColor` in `tools.js`, panel tint hex values, and the gold AI-insight panel.
> Folded in from the former `CATEGORY-COLOR-MAP-2.md` (v4.38 consolidation).

### Overview

Each of DeftBrain's 17 tool categories belongs to one of 6 color families.
Category color appears in three places:

1. **Tool card header** — solid dark background on the dashboard card
2. **Results panel tint (L3)** — light tint for notable findings (max 2–3 per page)
3. **Results panel tint (L4)** — strong tint for the single most important panel (max 1 per page)

White and sand remain the default for all other panels (L1 and L2).
Gold is reserved for DeftBrain AI insights on any tool, regardless of category.

---

### Panel Hierarchy — applies to every tool

| Level | Background | Border | Usage | Limit |
|-------|-----------|--------|-------|-------|
| L1 | `#ffffff` | `#e8e1d5` | Default — supporting info | No limit |
| L2 | `#f3efe8` sand | `#e8e1d5` | Content groups, section breaks | No limit |
| L3 | Category light tint | Category light border | Notable findings | Max 2–3 per page |
| L4 | Category strong tint | Category strong border | Top insight — most important panel | Max 1 per page |
| ★ Gold | `#fdf4e8` | `#e8c98a` | DeftBrain AI insight — any tool | Max 1 per page |

---

### The 6 Color Families

#### 1. Navy — Work, Career, Productivity, Learning
Categories: The Grind · The Office · Do It! · Go Deep!

| Level | Hex | Usage |
|-------|-----|-------|
| L3 light tint | `#eef2f7` | Notable panel background |
| L3 border | `#c0cfe0` | Notable panel border |
| L4 strong tint | `#d4dde8` | Top insight background |
| L4 border | `#a8b9ce` | Top insight border |
| L4 text | `#1e2a3a` | Text on L4 background |
| Header dark | `#1e2a3a` | The Grind, Go Deep! |
| Header mid | `#2c4a6e` | The Office |
| Header light | `#4a6a8a` | Do It! |

---

#### 2. Forest — Body, Hobbies, Travel
Categories: Body · Pursuits · Out & About

| Level | Hex | Usage |
|-------|-----|-------|
| L3 light tint | `#edf4e8` | Notable panel background |
| L3 border | `#aacca0` | Notable panel border |
| L4 strong tint | `#ccdfc4` | Top insight background |
| L4 border | `#88b078` | Top insight border |
| L4 text | `#2a3820` | Text on L4 background |
| Header dark | `#2a3820` | Body |
| Header mid | `#3d5c2a` | Pursuits |
| Header light | `#567a3a` | Out & About |

---

#### 3. Teal — Focus, Mental, Speculation
Categories: Energy · Brain Games · What If?

| Level | Hex | Usage |
|-------|-----|-------|
| L3 light tint | `#e4f2f0` | Notable panel background |
| L3 border | `#8cc8c0` | Notable panel border |
| L4 strong tint | `#b8dcd8` | Top insight background |
| L4 border | `#5aaa9e` | Top insight border |
| L4 text | `#1e3030` | Text on L4 background |
| Header dark | `#1e3030` | What If? |
| Header mid | `#2a5248` | Energy |
| Header light | `#3a6e60` | Brain Games |

---

#### 4. Crimson — People, Emotion, Identity
Categories: Humans · Discourse · Me · Read the Room

| Level | Hex | Usage |
|-------|-----|-------|
| L3 light tint | `#f5eaea` | Notable panel background |
| L3 border | `#d4a0a0` | Notable panel border |
| L4 strong tint | `#e0b8b8` | Top insight background |
| L4 border | `#b87070` | Top insight border |
| L4 text | `#4a1e1e` | Text on L4 background |
| Header dark | `#4a1e1e` | Read the Room |
| Header mid | `#7a2e2e` | Humans · Me |
| Header light | `#9a4040` | Discourse |

---

#### 5. Amber — Creativity, Spontaneity
Categories: Veer · Detour

| Level | Hex | Usage |
|-------|-----|-------|
| L3 light tint | `#fdf4e8` | Notable panel background |
| L3 border | `#e8c98a` | Notable panel border |
| L4 strong tint | `#f5e0c0` | Top insight background |
| L4 border | `#d9a04e` | Top insight border |
| L4 text | `#63391e` | Text on L4 background |
| Header dark | `#7a4010` | Detour |
| Header mid | `#93541f` | Veer |
| Header light | `#b06d22` | (hover/accent use) |

---

#### 6. Deep Green — Money
Categories: Loot

| Level | Hex | Usage |
|-------|-----|-------|
| L3 light tint | `#e8f0e4` | Notable panel background |
| L3 border | `#98c090` | Notable panel border |
| L4 strong tint | `#c0d8b8` | Top insight background |
| L4 border | `#6aa060` | Top insight border |
| L4 text | `#1e3020` | Text on L4 background |
| Header dark | `#1e3020` | Loot (primary) |
| Header mid | `#2a4a2e` | Loot (alt) |
| Header light | `#3a6040` | (hover/accent use) |

---

### Gold AI Insight Panel — all tools

Reserved for DeftBrain's own top-level AI interpretation.
Appears on any tool regardless of category.

| Level | Background | Border | Label color | Text color |
|-------|-----------|--------|-------------|------------|
| L3 insight | `#fdf4e8` | `#e8c98a` | `#c8872e` | `#5a544a` |
| L4 top insight | `#f5e0c0` | `#d9a04e` | `#93541f` | `#3d3935` |

---

### Implementation — c block keys

Add these 6 keys to the standard c block for each tool,
using the hex values for that tool's category family:

```js
const c = {
  // ... standard keys ...

  // Panel tints — use values from tool's category family above
  panelTint:         isDark ? 'bg-[DARK_EQUIV]/30'  : 'bg-[L3_HEX]',
  panelTintBorder:   isDark ? 'border-[HEADER_MID]' : 'border-[L3_BORDER]',
  panelStrong:       isDark ? 'bg-[DARK_EQUIV]/60'  : 'bg-[L4_HEX]',
  panelStrongBorder: isDark ? 'border-[HEADER_LIGHT]': 'border-[L4_BORDER]',

  // Gold AI insight — identical across all tools
  panelInsight:       isDark ? 'bg-[#93541f]/25' : 'bg-[#fdf4e8]',
  panelInsightBorder: isDark ? 'border-[#c8872e]' : 'border-[#e8c98a]',
};
```

Example for a Navy tool (The Office):
```js
panelTint:         isDark ? 'bg-[#2c4a6e]/30' : 'bg-[#eef2f7]',
panelTintBorder:   isDark ? 'border-[#4a6a8a]' : 'border-[#c0cfe0]',
panelStrong:       isDark ? 'bg-[#2c4a6e]/60' : 'bg-[#d4dde8]',
panelStrongBorder: isDark ? 'border-[#6e8aaa]' : 'border-[#a8b9ce]',
```

Usage in JSX:
```jsx
{/* Standard panel — L1 */}
<div className={`${c.card} border ${c.border} rounded-lg p-4`}>

{/* Notable finding — L3 */}
<div className={`${c.panelTint} border ${c.panelTintBorder} rounded-lg p-4`}>

{/* Top insight — L4, one per page */}
<div className={`${c.panelStrong} border ${c.panelStrongBorder} rounded-lg p-4`}>

{/* DeftBrain AI insight — gold, any tool, one per page */}
<div className={`${c.panelInsight} border ${c.panelInsightBorder} rounded-lg p-4`}>
```

---

### Rules

1. Every tool belongs to exactly one category and uses that category's tints
2. L3 panels: max 2–3 per results page
3. L4 panels: max 1 per results page
4. Gold AI insight: max 1 per results page — always the DeftBrain interpretation
5. Category tints appear only on results panels — never on input/form areas
6. Dark mode uses opacity variants of the header color (`/30` for L3, `/60` for L4)
7. Amber tints and Gold AI insight tints are similar by design — Amber tools
   (Veer, Detour) use L4 strong tint `#f5e0c0`; Gold AI insight uses L3 `#fdf4e8`
   (lighter). One per page rule prevents them appearing together.
8. Never use category tints for semantic meaning (success/warning/error/info) —
   those always use the standard semantic colors regardless of category

---

## JUDGMENT-REQUIRED ITEMS
These cannot be auto-corrected — they require reading context:

- `headerColor` in `tools.js` uses the **dark** category hex, not the L4 pale tint (see Category Color Map section above)
- Cross-ref tool IDs actually exist in `tools.js`
- `useRegisterActions` content is meaningful (not empty string)
- History `preview` field truncates the right input
- Reset function clears all relevant state
- Mode-switching clears stale results
- All API result fields accessed with `?.`
- No references to psychological/medical diagnoses in metadata or UI copy

---
## CONVENTIONS Addendum — Session 101 Clarifications

### For merge into `CONVENTIONS.md`
### Supersedes conflicting text in `tool-audit-checklist-v4_39.md` §1.1

This addendum captures rule clarifications that emerged during audits where existing documentation was ambiguous or contradictory. Merge these edits into `CONVENTIONS.md` at next doc update. Every rule here is also enforced by `audit_v2-3-2.py` (v4.41+) unless otherwise noted.

---

## Clarification 1 · `label` is NOT a banned c-block key — it is a **required alias**

**Status:** Resolves conflict between `tool-audit-checklist-v4_39.md` §1.1 and `CONVENTIONS.md` PF-2.

The checklist lists `label` among banned c-block keys. This is **stale text**. The canonical rule per CONVENTIONS.md PF-2 is:

```javascript
// Always include these two alias lines immediately after the closing brace:
c.textMuteded = c.textMuted;
c.label = c.labelText;
```

Both aliases are **required**. They exist because historical Python refactor scripts generated code with those names, and removing them would cascade-break dozens of tools. The audit script's `BANNED_KEYS` constant does not and must not include `label`.

**Action:** When next editing `tool-audit-checklist-v4_39.md`, delete `label` from the §1.1 banned-key list.

---

## Clarification 2 · Banned color families — expanded list

**Status:** Tightens existing §1.1 / PF-2 banned-color rule.

The authoritative list of **banned** Tailwind color families:

| Banned | Notes |
|--------|-------|
| `blue` | All prefixes: `bg-`, `text-`, `border-`, etc. |
| `purple` | ″ |
| `violet` | ″ |
| `indigo` | ″ |
| `teal` | ″ |
| `stone` | ″ |
| `yellow` | ″ (use `amber` instead) |
| `rose` | **Newly documented** — use `amber` for required-field asterisks, `red` for danger/error |
| `pink` | **Newly documented** |

**Approved** families: `zinc`, `slate`, `cyan`, `emerald`, `amber`, `red`, `sky`, `green`, `gray`.

**`required` color specifically:** per PF-15, `c.required` must always use `text-amber-400` (dark) / `text-amber-700` (light). Not `rose`. Not `red`. Not `textMuted`.

**Enforcement:** `audit_v2-3-2.py` (v4.40+) catches all banned families including `rose`/`pink`/`border-*` variants. v4.39 and earlier missed these.

---

## Clarification 3 · Lookup objects must use `colorKey` indirection (BrainRoulette pattern)

**Status:** Reinforces existing checklist §1.1 rule.

Lookup objects like `SEVERITY_CONFIG`, `VERDICT_COLORS`, `STATUS_MAP` may **never** store raw Tailwind color strings in a `color` property. This bypasses the `c` theme object entirely.

```javascript
// ❌ WRONG — raw strings
const VERDICT = {
  mostly_false: { color: 'text-red-500' },                    // direct string
  mostly_true:  { color: (d) => d ? 'text-green-400' : 'text-green-600' }  // dark-aware fn
};

// ✅ CORRECT — colorKey indirection
const VERDICT = {
  mostly_false: { colorKey: 'verdictFalse' },
  mostly_true:  { colorKey: 'verdictTrue' },
};
// In c block:
verdictFalse: isDark ? 'bg-red-900/20 border-red-700/50 text-red-200' : 'bg-red-50 border-red-300 text-red-800',
verdictTrue:  isDark ? 'bg-green-900/20 border-green-700/50 text-green-200' : 'bg-green-50 border-green-300 text-green-800',
// In JSX:
className={`rounded-xl border p-5 ${c[VERDICT[key]?.colorKey] || c.text}`}
```

**Rationale:** Raw color strings in lookups aren't theme-aware, can't be audited, and bypass the single-source-of-truth c block. BrainRoulette and BeliefStressTest both hit this pattern during audits.

**Enforcement:** `audit_v2-3-2.py` (v4.40+) `S1.1j`.

---

## Clarification 4 · PF-16 reset conditional must use ternary, not `&&`

**Status:** Resolves a subtle interaction between PF-16 and S5.5 audit logic. CONVENTIONS.md's replace-mode section mentions this; lifting it to a universal rule.

Any JSX conditional whose expression contains the word `results` and uses the `&&` operator will trigger `audit_v2-3-2.py`'s S5.5 cross-ref region-split logic. This is true even when the conditional is unrelated to the results block:

```jsx
// ❌ BREAKS S5.5 region detection
{(results || belief.trim()) && (
  <button onClick={handleReset}>↺ Start Over</button>
)}

// ✅ SAFE
{(results || belief.trim()) ? (
  <button onClick={handleReset}>↺ Start Over</button>
) : null}
```

**Why it matters:** S5.5 classifies cross-references as pre-submit or post-submit based on the first `{results && (` it finds. A reset-button conditional that matches this pattern splits the region at the wrong point, causing legitimate pre-submit cross-refs to be misclassified as post-submit.

**Rule:** Whenever a JSX conditional includes `results` or `result` in its expression, use ternary (`? ... : null`) not `&&`. This applies to:
- PF-16 header reset button conditionals
- Any `{(results || x) && ...}` pattern in headers, sidebars, or shared UI
- Any `{(!results || x) && ...}` pattern in the same positions

The only place `&&` is safe with `results` is the canonical results block itself: `{results && (<div>...results UI...</div>)}`.

**Enforcement:** Not directly enforced by v4.41, but symptoms (S5.5 misclassification) surface quickly if ignored. A targeted check could be added in v4.42.

---

## Clarification 5 · Icon and title fallbacks must match `tools.js`

**Status:** Formalizes a previously-implicit expectation.

The component's fallback values for `tool?.icon ?? '...'` and `tool?.title ?? '...'` must match what `tools.js` declares for that tool. Mismatches are silent drift — the component ships with `🧪` as a fallback even after the tool's canonical icon is changed to `🔬` in `tools.js`, and nothing in the build or test pipeline flags the discrepancy.

```javascript
// tools.js
{ id: "BeliefStressTest", icon: "🔬", title: "Belief Stress Test", ... }

// Component — MUST match:
<span className="me-2">{tool?.icon ?? '🔬'}</span>{tool?.title ?? 'Belief Stress Test'}
```

**Enforcement:** `audit_v2-3-2.py` (v4.40+) `S0f` — compares every `tool?.icon ??` and `tool?.title ??` fallback in the component against `tools.js` metadata for that tool's id.

---

## Clarification 6 · History preview length ≈ 40 characters

**Status:** Tightens existing checklist §1.5.

The `preview` field of a history entry should be sliced to **~40 characters** (acceptable range: 30–60). A 6-char preview (found in BeliefStressTest pre-audit) is too short to be meaningful; a 100-char preview is too long to fit in the history panel.

```javascript
const newEntry = {
  id: Date.now(),
  timestamp: new Date().toISOString(),
  preview: belief.trim().slice(0, 40),   // ← 40 is the sweet spot
  result: data,
};
```

**Enforcement:** `audit_v2-3-2.py` (v4.41+) flags preview slices outside 20–80 characters.

---

## Clarification 7 · Global keyboard handler guards on SELECT only

**Status:** Formalizes a pattern already in PF-style tools; tightens S2.1.

The global `keydown` listener for ⌘/Ctrl+Enter submit must **not** block when the user is typing in an input or textarea. Over-broad guards defeat the purpose of the shortcut:

```javascript
// ❌ WRONG — shortcut doesn't work while user is typing in the primary input
const handler = (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && canSubmitRef.current) {
    e.preventDefault();
    handleSubmitRef.current?.();
  }
};

// ✅ CORRECT — only SELECT dropdowns swallow Enter
const handler = (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'SELECT') return;
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && canSubmitRef.current) {
    e.preventDefault();
    handleSubmitRef.current?.();
  }
};
```

**Rationale:** The whole point of ⌘/Ctrl+Enter is that it works everywhere including while typing. Input/textarea guards make it redundant with the local `onKeyDown={...}` handlers that already fire there.

**Enforcement:** `audit_v2-3-2.py` (v4.41+) flags `tag === 'INPUT'` or `tag === 'TEXTAREA'` inside a keyboard handler.

---

## Clarification 8 · Python-replace corruption typos are a detectable class

**Status:** New diagnostic category.

When a historical find/replace script ran twice by accident, it produced self-doubling class names that resolve silently to `undefined` in Tailwind:

| Corrupted name | Correct name |
|----------------|--------------|
| `btnPrimaryPrimary` | `btnPrimary` |
| `btnPrimarySecondaryondary` | `btnSecondary` |
| `btnSecondaryondary` | `btnSecondary` |
| `textSecondaryondary` | `textSecondary` |
| `textMutedMuted` | `textMuted` |
| `borderBorder` | `border` |
| `cardCard` | `card` |

These break tool styling silently. BeliefStressTest pre-audit had 5 instances across 3 typo classes.

**Enforcement:** `audit_v2-3-2.py` (v4.41+) PF-12 — flags any of the known typo patterns.

---

## Clarification 9 · Emergency Tools — sanctioned exceptions to UI conventions

**Status:** New sanctioned-exception category.

Tools designed for high-stress, urgent, or panic-mode UX may break specific UI-semantic conventions when the design intent demands it. The exception is bounded — it covers visual semantic choices, not code quality (correctness rules around hooks, imports, structure still apply).

**Tools currently in the category** (5):

- `SafeWalk` — fullscreen panic UI, fakeCall, emergency contact alerts
- `DriveHome` — in-car safety, emergency contacts
- `SpiralStopper` — anxiety-spiral interruption
- `CrisisPrioritizer` — name says it
- `FinalWish` — end-of-life document prep

**Conventions they may break:**

| Rule | Normal expectation | Emergency-tool freedom |
|------|--------------------|------------------------|
| `S1.1: btnPrimary not cyan` | `btnPrimary` must be cyan | Emerald (= "go / safe") and red (= "panic") permitted when semantics demand |
| `S1.1: banned c key dangerBg/dangerText` | Use combined `c.danger` key | Split keys permitted for fine-grained mix-and-match (panic UI red-on-different-bg pairings) |
| `S1.2: root div sets background color` | `ToolPageWrapper` provides the frame | Full-screen takeover backgrounds permitted (panic mode) |
| `S1.4e: custom window.open print bypass` | Use `ActionBar`/`PrintBtn` only | Bespoke print designs permitted for emergency contact cards, etc. |
| `S1.5: history panel + reset function` | All tools persist session history | Emergency tools omit history — recording crisis sessions is privacy-sensitive and operationally irrelevant after the fact |

**Bar for adding a new tool to the category:** ≥50 emergency-language signals (panic, crisis, fakeCall, emergency, distress, anxiety, spiral) in the file. Tools that are anxiety-*prevention* rather than crisis-*response* — e.g. NerveCheck (8 signals), BillRescue (5 signals) — do not qualify and follow the standard convention.

**S1.5 history exemption (implemented 2026-08-18).** `audit_v2-3-2.py` now
carries `_NO_HISTORY_TOOLS`, an explicit set of tools that keep no session
history. The three S1.5 history checks skip those and only those. It is opt-in
by name so that dropping history stays a decision someone makes and defends,
not a check that quietly stops applying. First entry: **RentersDepositSaver** —
its history was a list of the addresses a person had inspected, which is little
use to them and not a record worth keeping by default.

**Audit-script todo:** Read `tools.js` for an `emergencyTool: true` flag and exempt the listed rules. Until then, the listed violations are tracked as known FPs in `audit-backlog.md`.

**Reference case:** SafeWalk uses emerald `btnPrimary` (semantic = "go / safe" for emergency-prevention assessment), split `dangerBg`/`dangerText` (red text on neutral bg in some contexts), fullscreen panic background, and a custom print template for emergency contact cards. All four trigger audit flags; all four are intentional.

---

## Clarification 10 · Tools using `web_search` require frontend `stripCitesDeep`

**Status:** New rule, forward-applicable.

When a tool's backend route uses Anthropic's `web_search` tool, response strings can contain citation markup — `...` (with the `antml:` namespace prefix per Anthropic's spec) and sometimes `<cite index="...">...</cite>` (without the prefix). Both forms must be stripped, both layers (backend AND frontend) must strip — defense-in-depth so a regression in either layer doesn't surface to the user.

**Backend regex** (in the route file's `stripCites` helper):

```js
val.replace(/<\/?(antml:)?cite\b[^>]*>/g, '')
```

This catches all four forms in one pass:

| Form | Caught |
|------|--------|
| `<cite index="...">` (no namespace, open) | ✓ |
| `</cite>` (no namespace, close) | ✓ |
| `` (namespaced, open) | ✓ |
| `` (namespaced, close) | ✓ |

**Frontend pattern** (apply recursively to the API response before storing in state):

```js
const CITE_TAG_RE = /<\/?(antml:)?cite\b[^>]*>/g;
const stripCitesDeep = (v) => {
  if (typeof v === 'string') return v.replace(CITE_TAG_RE, '');
  if (Array.isArray(v)) return v.map(stripCitesDeep);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v)) out[k] = stripCitesDeep(v[k]);
    return out;
  }
  return v;
};

// In the API call handler:
setResults(stripCitesDeep(res));
```

**Reference case:** SafeWalk — Session 2026-05-06 surfaced a leak (`<cite index="25-7,20-17">` reaching the user) when the backend regex caught only the non-namespaced form. Both layers patched in the same session; backend regex broadened to the form above, frontend `stripCitesDeep` added at module top.

**Audit-script todo:** S7 backend audit should detect routes that use `web_search_20250305` and verify a `stripCites` helper exists with a regex that accepts both namespace forms. Frontend audit should detect tools whose response field is rendered without going through a `stripCitesDeep` (or equivalent) call when the backend uses `web_search`.

---

## Clarification 11 · Localization Context Object — four-field spec (locked)

**Status:** Architecture locked. Implementation in progress across sessions.

True localization means Claude reasons *within* the user's economic and cultural environment — not just translating output. A user in Indonesia reasoning about 5,000,000 IDR/month and one in Switzerland reasoning about 8,000 CHF/month are in completely different economic realities. Formatting a USD answer in local symbols is not localization.

---

### The four fields

Every request from frontend to backend must carry all four fields. They travel together, always.

```js
{
  userLanguage: 'id',       // BCP 47 language tag — drives translation (already implemented)
  userLocale:   'id-ID',    // BCP 47 locale — drives Intl formatting (numbers, dates, currency display)
  userCurrency: 'IDR',      // ISO 4217 currency code — drives currency identity and prompt context
  userRegion:   'ID',       // ISO 3166-1 alpha-2 country — drives economic/cultural/legal context
}
```

**Relationship between fields:**
- `userLanguage` ≠ `userLocale` — a French speaker in Canada (`fr-CA`) formats numbers differently than one in France (`fr-FR`), and both differ from `fr-CH`
- `userLocale` ⊃ `userRegion` — locale encodes region, but region is extracted separately for prompt clarity
- `userCurrency` is derived from `userRegion` by default but can be overridden (e.g. a German user who tracks expenses in USD)

---

### Frontend responsibility

`useClaudeAPI` sends all four fields on every POST. If a field is unknown, send a sensible default rather than omitting it — absence causes backend handlers to fall back incorrectly.

```js
// In useClaudeAPI (or the shared locale hook that feeds it):
const localeContext = {
  userLanguage: userLanguage || 'en',
  userLocale:   userLocale   || 'en-US',
  userCurrency: userCurrency || 'USD',
  userRegion:   userRegion   || 'US',
};
// Merged into every API call body alongside tool-specific data
```

User preference for locale/currency is persisted in the same store as other user preferences. Default is derived from `navigator.language` + a region→currency mapping table on first visit.

---

### Backend responsibility

Every route destructures all four fields from `req.body`. The `withLanguage` helper already handles `userLanguage`. A new `withLocaleContext` helper handles the other three.

```js
// In route handler:
const { ..., userLanguage, userLocale, userCurrency, userRegion } = req.body;

// Existing (unchanged):
const langDirective = withLanguage('', userLanguage);

// New — inject into system prompt for tools that reason about money, quantities, or regional norms:
const localeDirective = withLocaleContext(userLocale, userCurrency, userRegion);
```

**`withLocaleContext` output** (injected into system prompt):
```
The user is in [region full name]. Format all currency amounts in [currency name] ([ISO code]).
Reason about amounts relative to [region] economic norms, not USD equivalents.
Use [locale] conventions for numbers and dates in your response.
```

PPP/economic context is conveyed by naming the region and trusting Claude's trained knowledge. Explicit PPP data injection is deferred (see deferred-decisions.md).

---

### Formatting responsibility (frontend)

All numeric output from Claude that reaches the UI must be formatted using `Intl.NumberFormat` and `Intl.DateTimeFormat` with the user's locale. A shared utility handles this:

```js
// src/utils/formatLocale.js
export const formatCurrency = (amount, userLocale, userCurrency) =>
  new Intl.NumberFormat(userLocale, { style: 'currency', currency: userCurrency }).format(amount);

export const formatNumber = (n, userLocale) =>
  new Intl.NumberFormat(userLocale).format(n);

export const formatDate = (d, userLocale) =>
  new Intl.DateTimeFormat(userLocale).format(d);
```

These are used in JSX wherever Claude returns a structured numeric or date value rendered directly. They do **not** retroactively reformat Claude's prose — only structured fields extracted from the response.

---

### Scope: 13 supported languages

The localization context applies to all 13 supported languages (English + 12 non-English). The `userRegion` → `userCurrency` default mapping covers all 13. Tools that are currency-aware inject `withLocaleContext`; tools that are purely text-based inject only `withLanguage` (as today).

---

### What this is NOT

- Not a currency conversion system — Claude reasons in the user's currency natively; no exchange rate API involved at this layer (deferred)
- Not RTL layout — separate pass; tracked in deferred-decisions.md
- Not locale-aware input parsing — `1.234,56` vs `1,234.56` is deferred; tracked in deferred-decisions.md
- Not per-locale plural rules — tracked separately in audit-backlog.md

---

---

## S7 — Backend Route Conventions

### S7.8  Route registration (auto-discovery)

`routes/index.js` auto-discovers all `.js` files and mounts them flat:

```js
router.use('/', routeModule);  // Every file → mounted at /api/
```

**The filename is irrelevant to routing.** The path string in `router.post()` IS the full `/api/…` path.

```js
// ✅ Correct — full tool-name path
router.post('/culture-briefing', rateLimit(), handler);
router.post('/name-audit/compare', rateLimit(), handler);

// ❌ Wrong — registers at /api/stream or /api/, not /api/culture-briefing
router.post('/stream', rateLimit(), handler);
router.post('/', rateLimit(), handler);
```

**Guideline (not gated at the path level)** — give the route a descriptive path; auto-discovery mounts any `.js` in routes/. The backend audit checks import/return/guard conventions (S7.1–S7.7, S7.12–S7.13), not the path string.

---

### S7.9  `callClaudeWithRetry` — return value

The wrapper calls `cleanJsonResponse` and `JSON.parse` internally and **returns a parsed JS object**. Never call either again on the result.

```js
// ✅ Correct
const parsed = await callClaudeWithRetry({
  model: 'claude-sonnet-4-6',
  max_tokens: 2000,
  system: withLanguage(SYSTEM_PROMPT, userLanguage),
  messages: [{ role: 'user', content: prompt }],
}, { label: 'tool-name' });

if (!parsed.requiredField) {
  return res.status(500).json({ error: 'Friendly error message.' });
}
res.json(parsed);

// ❌ Wrong — TypeError: text.trim is not a function
const result = await callClaudeWithRetry({ ... });
const raw = cleanJsonResponse(result);   // ← result is already a parsed object
const parsed = JSON.parse(raw);          // ← double-parsing
```

**Guideline** — `callClaudeWithRetry` already returns parsed JSON; don't re-parse. (The gated check is S7.4a: where you DO call `JSON.parse` on raw model text, wrap it in `cleanJsonResponse` first.)

---

### S7.10  `max_tokens` sizing

Set `max_tokens` to ~**125% of expected output**, not the API ceiling.

Overshooting causes verbose responses that hit the limit mid-JSON → parse failure → 3 retries → ~3× latency penalty (e.g. 30 seconds becomes 90 seconds).

| Output type          | Typical output | Recommended max_tokens |
|----------------------|---------------|------------------------|
| Simple JSON (5-8 fields) | 500-800 tokens | 1000-1200 |
| Medium JSON (10-15 fields) | 1000-1500 tokens | 1500-2000 |
| Rich JSON (15+ fields) | 1500-2500 tokens | 2500-3000 |
| Streaming / prose | variable | ≤ 4000 |

**Rule of thumb for JSON output size:**
- Count fields in the schema × average field length
- Language scans: flag issues only (caution/problem) — don't scan all languages and return neutral entries

**Guideline (not gated)** — size `max_tokens` to the schema; the backend audit checks presence/parity, not the value. Bound big schemas rather than inflating tokens.

---

### S7.12  `callClaudeWithRetry` calling convention  *(gated)*

Two call shapes. Full-request: `callClaudeWithRetry({ model, max_tokens, messages }, { label })`. Simple-string: `callClaudeWithRetry(promptString, { label, system, model })` — the string form honors `options.system`/`options.model`. The audit flags a bare string passed without the options object, and mismatched shapes.

### S7.13  Response-guard field must be a top-level, always-present schema key  *(gated)*

The `if (!parsed.X)` guard after the call must key on a field that is (a) **top-level** in the JSON schema and (b) **always present** (never nullable/conditional). Guarding on a nested (`parsed.verdict.label`) or optional field returns 500 on every call. The audit cross-checks the guard field against the route's schema keys. This is the single highest-frequency backend outage class ("500-every-use").

### S7.D  Variable naming after `Promise.all`

When running Claude in parallel with other tasks (e.g. domain checks), the result variable name changes:

```js
// ✅ Correct — use aiAnalysis, not parsed
const [aiAnalysis, domainResults] = await Promise.all([
  callClaudeWithRetry({ ... }, { label: 'tool' }),
  checkDomains(name),
]);
const result = { ...aiAnalysis, domains: domainResults };
if (!result.overall_grade) { ... }  // ✅ use result, not parsed

// ❌ Wrong — parsed is not in scope
if (!parsed.overall_grade) { ... }  // ReferenceError at runtime
```

---

### S7.E  Language scan schemas

When prompting Claude to check a name/word across languages:

```jsonc
// ✅ Return only flagged languages
"global_language_flags": [
  { "language": "Turkish", "issue": "...", "severity": "caution | problem" }
]
// Note: omit neutral/positive findings entirely. Most names have 0-3 flags.

// ❌ Scans all languages — wastes ~800-1200 characters per response
"global_language_scan": [
  { "language": "Spanish", "finding": "No issues", "severity": "neutral" },
  { "language": "French",  "finding": "No issues", "severity": "neutral" },
  // ...15 more neutral entries
]
```

---

### S7.F  New route checklist

Before submitting a new backend route file:

- [ ] `router.post('/full-tool-name', rateLimit(), ...)` — full path, not `/` or `/stream`
- [ ] `callClaudeWithRetry({ model, max_tokens, system, messages }, { label: 'tool-name' })`
- [ ] No `cleanJsonResponse()` or `JSON.parse()` after `callClaudeWithRetry`
- [ ] `max_tokens` ≤ 3500 (or justified with schema token count)
- [ ] Variable names consistent — if using `Promise.all`, don't reference `parsed` when the variable is `aiAnalysis`
- [ ] `withLanguage(SYSTEM_PROMPT, userLanguage)` on every API call
- [ ] `console.error('tool-name error:', err)` in every catch block (enables debugging)
- [ ] Friendly error strings in `res.status(500).json()` — never `err.message`
- [ ] `module.exports = router` at the end

---

## Source-of-truth precedence (formalized)

When documentation conflicts:

1. **`audit_v2-3-2.py` / `backend_audit_v1_7.py` source** — the machine truth for anything gated (`BANNED_KEYS`, `BANNED_COLORS`, `REQUIRED_KEYS`, PF-*/S7-* checks). Whatever the script enforces is the working rule.
2. **`TOOL-ANATOMY.md`** — authoritative for tool *structure*: which components exist and where they go.
3. **`CONVENTIONS.md`** (this file) — authoritative for rule *detail*, scan commands, and rationale.
4. **`tool-audit-checklist-v4_39.md`** — legacy manual checklist; portions are stale — defer to 1–3.

On conflict: the audit script's constant arrays are the ultimate tiebreaker for anything enforced; TOOL-ANATOMY for placement; this file for the "why".

---

## audit_v2-3-2.py version history (recent)

| Version | Added |
|---------|-------|
| v4.38 | S5.5 per-cluster rule (max 3 hrefs per 5-line window, replacing max-3-per-tool) |
| v4.39 | S1.4g (inline `<PrintBtn>`), S1.4h (whole-output `<CopyBtn>` helpers) |
| v4.40 | S0f (icon/title fallback vs tools.js), S1.1i (undefined c keys), S1.1j (raw Tailwind in lookups), expanded BANNED_COLORS with rose+pink+border variants |
| v4.41 | PF-12 (Python-replace typos), PF-16 (reset button placement + count + style), S2.1 (INPUT/TEXTAREA guard), S1.5 (preview slice length) |

---

*Addendum prepared 2026-04-18, merged into CONVENTIONS.md (v1.1, 2026-04-24). The script formerly named `audit_v2-3.py` is now `audit_v2-3-2.py`.*


## RTL / logical properties (2026-07-21)

All direction-dependent Tailwind utilities use LOGICAL variants so Arabic mirrors automatically: `ms-`/`me-` (not `ml-`/`mr-`), `ps-`/`pe-`, `text-start`/`text-end`, `start-`/`end-` (positioning), `border-s`/`border-e`, `rounded-s/e/ss/se/es/ee`. Inline styles use `marginInlineStart` etc. In LTR these are pixel-identical to the physical classes. Never introduce new `ml-`/`mr-`/`pl-`/`pr-`/`text-left`/`text-right`/`left-N`/`right-N` classes in tool UI.


## Header, example pill and submit shortcut (2026-08-12) — ROLLOUT PENDING

Three header/control conventions agreed on LayoverMaximizer + DateNight. Both
tools now match; **the other ~123 tools do not yet.** Apply when next touching a
tool rather than as one sweep.

### PF-30 · No in-card title — icon, then tagline

`ToolPageWrapper` already renders the tool's name as the page `<h1>`. An `<h2>`
inside the card repeating it makes the visitor read the same words twice before
reaching an input, and spends the page's first `<h2>` on zero new information.

Delete the `<h2>`. The icon moves onto the tagline, which is the line that
actually says something:

```jsx
<p className={`text-base ${c.textSecondary}`}>
  <span className="me-2 text-lg">{tool?.icon ?? '✈️'}</span>{tool?.tagline ?? t('xxx_tagline')}
</p>
```

**Top padding is part of the spec.** The card holding the header opens with
`px-5 pt-2.5` (10px), not `p-5` (20px). Twenty reads as a blank line above the
tagline — the owner spotted it immediately when comparing three tools side by
side. Sixty-four cards were renormalised on 2026-08-14.

**One line of grey text.** The tagline is the only muted line in the header.
Batch Flow briefly carried a second sentence under it; two lines of the same
grey read as two taglines whatever they say, and it was removed (owner,
2026-08-15). If an idea is worth stating before the form, it belongs in the
`description` the wrapper renders above the card — not as a second subtitle.

**Applied catalog-wide on 2026-08-14** — 126 tools now render this header and
the PF-17c pill. Three tools are deliberate exceptions: BrainDumpBuddy's second
header sits in a flex row with a status chip and has no tagline beside it, so
its title is the only label there; ComplaintEscalationWriter's `tool?.title` is
a `useRegisterActions` argument, not a heading.

`text-base`, not `text-sm` (owner, 2026-08-14). With the `<h2>` gone the tagline
is the card's opening line, and 14px read as a caption for a title that is no
longer there. The icon stays one step above it — `text-lg` against `text-base`,
the same relationship it had against `text-sm`.

The tagline STAYS — it is not a duplicate. The wrapper renders `description`;
this renders `tagline`. Different strings. Keep the `tool?.icon ?? '<emoji>'`
fallback matching `tools.js` (Clarification 5).

### PF-17c · Try Example pill — the larger spec

The old `px-2.5 py-0.5 text-xs` pill was below a comfortable tap target and the
dark-mode variant put white text on the tool's pale `headerColor` (measured
1.41:1). One spec, both themes, dark ink:

```jsx
<button onClick={loadExample} disabled={loading}
  style={{ backgroundColor: (tool?.headerColor ?? '#888888') + '80' }}
  className="mt-2 px-4 py-2 rounded-full text-sm font-semibold border border-black/25 text-zinc-900 shadow-sm hover:brightness-105 hover:shadow transition disabled:opacity-40 whitespace-nowrap">
  ✨ {t('xxx_try_example')}
</button>
```

Ink in **both** themes — the pill sits on `headerColor`, not on the page
background, and `headerColor` is pale on 119 of 125 tools. The `+ '80'` alpha
stays (PF-17b).

### PF-31 · ⌘↵ on the primary submit button

Tools with a Cmd/Ctrl+Enter handler must show it on the control, the way the
catalog search shows ⌘K — not as a line of prose underneath.

```jsx
<button onClick={submit} disabled={...} title={t('xxx_cmd_enter')}
  className={`relative w-full ...`}>
  {...label...}
  {!loading && (
    <kbd aria-hidden="true"
      className="hidden sm:flex items-center absolute end-3 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded border border-white/30 bg-white/15 text-[10px] font-bold tracking-wide">
      ⌘↵
    </kbd>
  )}
</button>
```

`relative` on the button, `end-3` not `right-3` so it mirrors in Arabic,
`hidden sm:flex` because a phone has no Command key, and `title` carries the
same hint for anyone who cannot see the chip.

**PF-31 applies only to tools that already have the handler.** A chip for a
shortcut that does nothing is worse than no chip. Check before adding it:

```bash
grep -n "metaKey" ComponentName.js
# No match = do NOT add the chip. Add the handler first, then the chip.
```

The handler pattern (guards on `canSubmitRef` so it cannot fire on an empty or
mid-flight form, and on `viewRef` in multi-view tools so ⌘↵ on the Lounges tab
does not submit the Plan form):

```js
const canSubmitRef = useRef(false);
canSubmitRef.current = !!airport.trim();
useEffect(() => {
  const handler = (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !loading
        && viewRef.current === 'plan' && canSubmitRef.current) handleRef.current?.();
  };
  document.addEventListener('keydown', handler);
  return () => document.removeEventListener('keydown', handler);
}, []);
```

See also Clarification 7 — a global keydown handler must not swallow keys while
a SELECT has focus.

### PF-32 · Saved / Recent / History — directly beneath the submit button

Every tool that keeps a list of the visitor's own past work — `Recent`,
`History`, `Saved`, a journal, a jar — puts the entry point to it in **one
place: immediately below the primary submit button.** Learn it once, find it in
every tool.

```jsx
  </button>

  {(savedItems.length > 0 || history.length > 0) && (
    <div className="flex flex-wrap gap-1.5">
      {savedItems.length > 0 && (
        <button onClick={() => setView('saved')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${c.pillInactive} min-h-[32px]`}>
          {t('xxx_nav_saved_count', { n: savedItems.length })}
        </button>
      )}
      {history.length > 0 && (
        <button onClick={() => setView('history')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${c.pillInactive} min-h-[32px]`}>
          {t('xxx_nav_recent_count', { n: history.length })}
        </button>
      )}
    </div>
  )}
```

**Render only when non-empty.** A first-time visitor has no history, and a
control that opens an empty screen is not discoverability, it is furniture. The
predictable thing is the *location*, not the presence of the control — the first
time the pill appears, it appears where it always will.

**One home only.** If the tool also has an after-results "More help" or
secondary-tools block, Saved and Recent do **not** appear there as well. Two
homes for one control is one more than a visitor can learn.

**Counts belong in the label** (`Recent (2)`), so the visitor knows whether
there is anything behind it before spending a tap.

**Exception — an owner instruction beats the default.** A default is what to do
absent a specific instruction; it does not override one that exists.

- **DateNight** places its history, rut check and date jar at the end of the
  tool, at the owner's explicit request.
- **AlternatePath** (2026-08-14) takes the single-ask branch below: one
  what-if is the whole form, so Recent stays at the foot of the tool — but as a
  collapsed `<details>` with its count in the label, not an always-open list of
  six buttons under an invitation to imagine something. Collapsed-with-count is
  the shape to reach for when a tool has no view system to navigate to.
- **ApologyCalibrator** (2026-08-13) keeps Repairs and Audit out of the input
  experience entirely — they sit in the after-results block with their counts.
  The reasoning generalises and is worth weighing on the next tool: on a form
  whose whole job is one description, a saved-work pill beside the primary
  action reads as a competing workflow. Where a tool's form is a single ask,
  prefer the after-results block; where it is a multi-field form the visitor
  works through, PF-32's placement under the submit button still holds.

### "Give <tool> the header treatment" — the defined phrase

When the owner asks for the header treatment, it means these four, together:

1. **PF-30** — delete the in-card `<h2>`; icon moves onto the tagline.
2. **PF-17c** — Try an example on the larger spec, dark ink in both themes.
3. **PF-31** — `⌘↵` chip on the primary submit button (add the Cmd/Ctrl+Enter
   handler first if the tool has none).
4. **PF-33** — the cross-reference line moves below the submit button.

Reference implementations: DateNight, LayoverMaximizer, BillRescue.

### PF-33 · Cross-references sit below the submit button, never above the form

A pointer to another tool is an offer, and an offer belongs after the ask. Above
the inputs it reads as a suggestion to leave before the visitor has done
anything — Bill Rescue opened with "Drowning in subscriptions too?" directly
above its first question.

```jsx
  {view === 'main' && renderForm()}
  {view === 'main' && !results && (
    <p className={`text-xs text-center ${c.textMuted} mt-3`}>
      {t('xxx_xref_pre')}{' '}
      <a href="/OtherTool" className={linkStyle}>⚔️ {t('xxx_xref_name')}</a>{' '}
      {t('xxx_xref_post')}
    </p>
  )}
```

Gated on `!results`, so it disappears once there is an answer to read — at that
point the end-of-results cross-refs take over. This supersedes nothing in the
earlier guidance about links at the foot of the tool; it pins down *where* the
foot is, which is after the primary action and not before it.

**Scan:**
```bash
# Any cross-ref <a href="/Tool"> that appears BEFORE the submit button in source
# order is misplaced. Compare line numbers:
grep -n 'href="/[A-Z]' ComponentName.js
grep -n 'onClick={\(analyze\|generate\|submit\|run\)' ComponentName.js
```

---

### PF-34 · Disclosure triangles come from `<Caret>`, never written inline

Every collapse/expand arrow in the product renders through
`src/components/Caret.js`. Do not type `▼`, `▲`, or `▾` into a component.

```jsx
import Caret from '../components/Caret';

// React-controlled toggle
<button onClick={() => setOpen(!open)} className="flex items-center gap-2 w-full">
  <span className="text-xs font-bold">{t('xxx_section')}</span>
  <Caret open={open} className="ms-auto" />
</button>

// Native <details class="group"> — CSS knows the state, React does not
<details className="group">
  <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
    <div className="flex items-center gap-2">
      Good to Know
      <Caret groupOpen className="ms-auto" />
    </div>
  </summary>
  …
</details>
```

Why it is a component and not a convention: the glyph was inline at 215 sites
across 85 files, each inheriting whatever size the surrounding markup gave it —
mostly `text-xs`, often nothing, and in one place `fontSize: 9`. A visitor
reported them as uncomfortably small, and there was no single place to answer
that. Now there is one: the `SIZE` constant in `Caret.js`.

Three things the component handles that inline glyphs kept getting wrong:

- **`▾` is not a small `▼`, it is a different character** — U+25BE is literally
  named SMALL triangle and draws about half the ink of U+25BC at the same
  `font-size`. Mixing them makes two disclosures on one page look like two
  different controls. `Caret` uses `▼` for both forms.
- **`shrink-0`** — these sit at the end of a flex heading row with `ms-auto`,
  beside a label that wraps on a phone. Without it the caret is what gets
  squeezed, which is backwards.
- **`aria-hidden`** — the state belongs to the `<button aria-expanded>` or
  `<summary>` that owns it. A screen reader announcing "black down-pointing
  triangle" after the label is noise.

**Not disclosures, leave them alone:** `▶️`/`⏸`/`⏹` transport controls in the
timer tools, `▶` step markers, and the indicators on the header language and
currency selects — those decorate a native select's own hit area rather than
being targets themselves.

**Scan:**
```bash
# Any raw disclosure glyph left in a component. Media/step markers use ▶ and
# are excluded by the character class.
grep -rn '▼\|▲\|▾' src/tools src/components | grep -v 'components/Caret.js'
```

---

### PF-35 · Constrain the shape, anchor the length, never both hard

A cap written to fix one over-long output will clip a different input that
genuinely needed the room. Caps come in two kinds and only one of them should
be a fixed number.

**Safety caps stay hard numbers.** Some limits exist so the response fits in
`max_tokens` — exceed them and the JSON truncates mid-array and the endpoint
500s. AlternatePath's `today` mode is the worked example: "exactly 8
consequences … keep EACH field to one tight sentence" plus `max_tokens: 7000`.
That is not a style preference, it is the fix for a deterministic outage. Do
not soften a cap without checking whether it is load-bearing — the tool-notes
files record which ones are.

**Quality caps become shape rules.** A word count is a cliff: 12 words is fine
until the input needs 14. Three things generalise where a number does not:

| Instead of | Write |
| --- | --- |
| `EXACTLY 3` | `2-4 — however many are genuinely distinct. Do not pad to reach a number` |
| `AT MOST 12 words` | `one sentence — aim for about 15 words. A target, not a cliff` |
| `keep it short` | `no parenthetical — not one, anywhere` |
| an arbitrary limit | the reason: `these render as a two-line pair, so length breaks the format` |

**Pair a soft anchor with a hard shape rule.** Measured on AnalogyEngine's
misconceptions across three concepts:

- `EXACTLY 3` + `AT MOST 8/12 words` → rigid: three every time, whatever the
  concept deserved.
- shape rule alone → counts adapted (3/4/3) but lengths ran 21-33 words and
  parentheticals crept back.
- shape rule + `about 15 words` target + `no parenthetical, not one` → counts
  adapt (4/4/3), lengths land 14-25 with a median of 21, zero parentheticals
  in eleven pairs.

The soft anchor moves the distribution; the absolute rule holds the format. A
hard number tries to do both and does neither well.

**Prefer a selection to a count.** "The single most useful one", "the one most
likely to be needed here" self-scale to the input in a way "exactly one" does
not, and read as judgement rather than rationing.

**Verify with stress inputs, not the input that prompted the fix.** A rule
confirmed only against the case that revealed it is indistinguishable from a
patch. Three that catch most of it: something very short ("gym work sleep"),
something that contradicts the tool's premise (a contented person in a tool
about ruts), and a non-English one. ChaosPilot's hedging and voice rules were
confirmed this way; the same sweep is what showed the tool has no "you might
be fine" path.

---

### PF-36 · Copy comes from the page, not from a second implementation

The Copy button serialises the rendered result via
`serializeResults()` in `src/utils/copyFromDom.js`. Do not hand-write a copy
string as the primary path.

**Why.** Print calls `window.print()` on the live DOM, so it always contained
every section, in order, current. Copy read a hand-authored summary written
separately inside each of 126 tools — whatever that tool's author remembered,
frozen at whatever the result shape was that day. Context Collapse rendered
seven result sections and copied three, silently dropping the one about where
misunderstandings happen. Every tool had its own version of that gap and no way
to notice it, because nothing compares the two.

**Mark the results container.** One attribute, on the element that wraps the
rendered output:

```jsx
<div data-copy-results ref={resultsRef} className="space-y-4">
```

Without it the serialiser falls back to all of `<main>`, which drags in the
form's own labels and the pre-result cross-reference. 82 tools carry the marker
(every one with a `resultsRef`); the rest still work, just less tidily.

**`buildFullText()` stays.** It is the fallback when `serializeResults()`
returns null — no results on screen yet, or too little text to be worth
pasting — and it is still what Share sends. A tool the serialiser cannot read
behaves exactly as it did before, never worse. That fallback is the entire
safety story for a change that touches every tool at once.

**Excluded from the copy, structurally rather than by name:**

| Skipped | Because |
| --- | --- |
| `button`, `input`, `textarea`, `select`, `label`, `form`, `kbd` | Controls, not content |
| `[data-print-hide]`, `[data-copy-hide]`, `[aria-hidden]` | Already hidden from print or from a reader |
| A collapsed `<details>` | One line on screen is one line in the clipboard |
| Any block that is ≥2 links and little else | The related-tools row. Structural, because matching its heading would need doing in thirteen languages |

**Markdown, not ALL CAPS.** This gets pasted into Notes, Docs, Slack and email,
where `## Heading` and `- item` render and `VERDICT:` does not. Output opens
with the tool name and the date, so a result found three weeks later still says
what it was.

**One trap worth knowing.** A rule that joins a bare one-word line onto the
line above (to reunite `medium` with its label) will happily weld the next
audience's name onto the end of the previous sentence — "…I have data behind
it. (Mom)". It must not fire when the previous line ends in sentence
punctuation.


### PF-37 · Primary selections are cards in a grid, never text-width pills

A **primary selection** is a control whose value changes what the tool
produces: the state you are in, the state you want, the kind of document, the
spoiler level, the mode. If removing the choice would change the output, it is
primary.

Primary selections render as **cards in a responsive grid**:

```jsx
<div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
  {SPOILER_LEVELS.map(s => (
    <button key={s.value} onClick={() => setSpoilerLevel(s.value)}
      className={`p-3 min-h-[44px] rounded-xl border-2 text-start transition-all ${
        spoilerLevel === s.value ? c.pillActive : `${c.card} ${c.border} hover:border-gray-400`}`}>
      <span className="text-sm font-medium block">{t(s.labelKey)}</span>
      <span className={`text-[10px] ${c.textMuted}`}>{t(s.descKey)}</span>
    </button>
  ))}
</div>
```

Reference implementation: `src/tools/Bookmark.js`, the spoiler-level control.

The rules, and the reason for each:

- **`grid`, never `flex flex-wrap`.** A wrap row sizes every control to its own
  label, so "Yes" is a third the width of "Something else entirely" and the two
  are equally important. A grid gives them one width and one weight.
- **Column count follows label length, not control type.** `grid-cols-1
  sm:grid-cols-2` for phrases; `grid-cols-2 sm:grid-cols-3` for single words.
  Two short words side by side on a phone still clear 44px and waste less
  vertical space than one word per row; a phrase needs the full width or it
  wraps and the rows stop matching.
- **`min-h-[44px]` and `p-3` at least.** The tap target has to exceed the text
  by a comfortable margin. 44px is the smallest target most people can hit
  reliably without looking, and a `px-3 py-1.5` pill around an `text-xs` label
  is roughly 28px.
- **`text-start`.** Centred text inside a full-width card reads as a banner.
  Left-aligned reads as a choice in a list.
- **Room for a second line.** A card can carry a short description under the
  label; a pill cannot. If the choice needs explaining — and a primary choice
  usually does — that is where the explanation goes, not in a paragraph above.

**Amended 2026-08-23.** The owner's pass over Caption Magic, Cold Open Craft
and Brain State Deejay settled two things this rule had guessed at. Sizing is
`w-full min-h-[44px] px-3 py-2.5 rounded-xl text-sm` — a hair larger than the
original spec and better under a thumb. And the grid is worth extending to
secondary rows too where the labels are short: a genre palette in
`grid-cols-2 sm:grid-cols-3` still reads as a palette while being properly
tappable. The distinction below is about weight and column count, not about
whether a control deserves a real target — everything does.

**Not primary, and pills remain correct for these:** multi-select preferences
and tags (genres, interests, sensitivities), filters over an existing result,
example seeds, mode tabs, and anything where the row itself is the affordance —
a set of eight interests reads as a palette and should. The test is whether one
choice among them determines the shape of the output. Genres tune it; the
starting state defines it.

**Enforcement is deliberately deferred.** 115 of 126 tool files contain at least
one `flex flex-wrap` control row, and the great majority of those are the
secondary controls this rule exempts. An audit rule that cannot distinguish
primary from secondary would fire on all of them, and a rule everyone learns to
ignore is worse than no rule. Convert on contact — when a tool is being worked
on for any reason, its primary selections come with it.



### PF-38 · The epistemic contract reaches every model call

`backend/lib/epistemics.js` holds `DEFTBRAIN_EPISTEMIC_RULES` — one canonical
statement of what may be presented as known. Eight rules plus two principles:
no invented facts, no mind-reading, no borrowed certainty, no invented
probabilities or population claims, inference stays visibly inference, advice
should survive uncertainty, never manufacture evidence to improve an answer,
and research changes what is known rather than how confident to sound. Then:
**uncertainty propagates downstream**, and **imagination is exempt about itself
only** — invent freely inside something the visitor asked you to imagine, never
about the real person or their real situation.

**It is applied by wrapping the client, not the helper.** `lib/claude.js`
wraps `anthropic.messages.create` once at construction:

```js
const _rawMessagesCreate = anthropic.messages.create.bind(anthropic.messages);
anthropic.messages.create = function (params, ...rest) { … };
```

This matters more than it looks. Wrapping `callClaudeWithRetry` would have been
the obvious choice and would have missed eleven routes that still call
`create()` directly — including one of Bike Medic's two diagnostic paths, a
tool whose certainty rules had just been rewritten. Wrapping the client catches
those, and catches whatever gets written next by someone who has never opened
`epistemics.js`. A rule that depends on each author remembering to include it
is a convention; this is a contract.

**Exemptions are by tool label and deliberately tiny.** `callClaudeWithRetry`
passes its `label` through as `epistemicLabel`, which the wrapper strips before
the request leaves. Only `wrong-answers-only` and `the-alibi` are exempt: their
entire premise is presenting invention as fact, and the declaration is where
their honesty lives. Any addition to that list is a promise that the tool's own
framing does the work instead.

**Gate 7 (`npm run check:epistemics`)** fails if `lib/claude.js` stops wrapping,
or if any route constructs its own `Anthropic` client — the one remaining way to
obtain a model call that never passes the wrapper.

**What the constant cannot do.** Uncertainty propagation is stated here but has
to be *built* per tool: Caption Magic's `not_sure_about`, Bookmark's verified
chronology, Buy Wise's `verified_facts`. A global sentence tells the model to
respect its own caveats; only a field makes the caveat exist in the first place.


---

### PF-39 · A tool receives the v2 output standard only after it is reviewed under it

`backend/lib/outputStandard.js` holds `DEFTBRAIN_OUTPUT_STANDARD_V2` — the
product-writing contract. Nine sections: solve the actual problem, make the
result actionable, make progress possible under uncertainty, respect the
visitor's agency, provide a recovery path when useful, write for an intelligent
adult, lead with the answer, say it once at the length it deserves, and a
read-back before finishing.

§3 is deliberately *not* titled "advice should survive uncertainty" — that is
PF-38's rule 6, and it says a different thing (don't guess at a missing fact).
§3 says don't let the uncertainty stop you giving useful guidance. Two rules
sharing a heading inside one system prompt is worth avoiding.

**It does not overlap PF-38, on purpose.** PF-38 owns truth — fabrication,
mind-reading, borrowed certainty, uncertainty propagation, the imagination
boundary — and is universal and unconditional. PF-39 owns everything else about
a good answer. Two global instructions competing over the same territory is how
a contract stops being read. Nothing in v2 restates an epistemic rule.

**The operational sentence:**

> A tool receives `DEFTBRAIN_OUTPUT_STANDARD_V2` only after it has been reviewed
> under that standard. All newly reviewed tools adopt v2; previously approved
> tools convert on contact.

The forty-eight tools in `FROZEN_V1` were rewritten and approved one at a time
under the standards that existed when each was reviewed. Marking them v2
wholesale would claim conformance to a contract they were never tested against
and would change behaviour underneath goldens that already passed — the worst
of both. They are frozen: no behavioural change, no new regression burden. A
tool leaves the list by being read against the standard, at which point it
declares v2 and its slug is deleted from `FROZEN_V1`. Convert on contact,
exactly like PF-37.

**Declared per module, not per call.** One line, next to the export:

```js
router.outputStandard = 'v2';
module.exports = router;
```

`backend/routes/index.js` reads that off each module at mount time and puts it
in request scope through an `AsyncLocalStorage`; `lib/claude.js` reads it back
inside the same wrapper that applies PF-38. Every model call under the request
inherits it — the `callClaudeWithRetry` path, the nine routes that still call
`create()` directly, and anything written later by someone who never opened
this file.

**Why not the per-call label.** PF-38's exemption list keys off
`epistemicLabel`, and reusing it here was the obvious move. It does not work:
the labels are free-form and inconsistent (`BatchFlowAB`, `bike-medic/route`,
`belief-stress-test:tests`, `BDS-Emergency`, `AlternatePath`), one tool owns up
to twenty-five of them, and nine routes pass no label at all. A contract that
has to be repeated at twenty-five call sites gets forgotten at one of them —
which is the exact failure this standard exists to prevent.

The layering, outermost first in the assembled system prompt:

```
PF-38 epistemic contract     ← every call, unconditional, stable cache prefix
DEFTBRAIN_OUTPUT_STANDARD_V2 ← routes that declared it
CURRENT DATE                 ← every call
tool's own prompt
```

**Gate 9 (`scripts/output-standard-audit.js`)** fails a push when a route file
outside `FROZEN_V1` is touched without declaring a standard. That is the whole
point: opening a tool is when the question should be asked, and this project
has twice reviewed a tool carefully and shipped it missing a standard adopted
weeks earlier, with nothing to say so. It also fails if the wrapper or the
mount-time scope is removed, if `FROZEN_V1` names a file that no longer exists,
or if a route declares v2 while still listed as frozen. A genuinely mechanical
edit — a codemod, a rename sweep — passes with `OUTPUT_STANDARD_SKIP=1`, which
is a claim that no review happened rather than a way to skip one.


---

### PF-22 exemption · per-item copy in a list of alternatives

`PF22_PER_ITEM_COPY` in `audit/audit_v2-3-2.py` names the tools allowed an
inline `<CopyBtn>`. It holds one: **CaptionMagic**.

The rule was written against a lone inline copy button duplicating the global
one, and the earlier ContextCollapse carve-out was removed on purpose. This is
a different shape. When a tool's output is a list of *alternatives* — six
captions, of which the visitor wants one — copying the one they picked is the
terminal action of the whole tool, and a global "copy everything" hands them
six captions and a formatting job.

The exemption is narrow and deliberately by name, so adding to it is a decision
somebody makes rather than a door left open:

- the tool must still call `useRegisterActions`, so whole-output copy exists
- `S1.4h` still forbids an inline `<CopyBtn content={buildFullText()}>`
- the inline button must be the shared `CopyBtn` from `../components/ActionButtons` — never a hand-rolled `copyToClipboard` (that is PF-2 and has no exemption at all)

Also exempt (2026-10-26, owner): **BillRescue** — each script and letter is something to say or send on its own, so each has a `Copy text` (`exact`, no DeftBrain lines inside it).


---

### S5.5 / S1.1 exemption · tools that carry no cross-reference

`NO_CROSSREF` in `audit/audit_v2-3-2.py` names tools that deliberately link to
no other tool, and so need neither `linkStyle` nor a post-result link. It holds
one: **ColdOpenCraft**, whose two tool promotions were removed on 2026-08-23 —
"Cold Open Craft should finish its own job."

S5.5 already had a *pre*-result exemption list holding ColdOpenCraft,
ComebackCooker, ConflictCoach, CaptionMagic and ToolFinder. It had no
*post*-result equivalent, which is the half that fired once the tool's last
cross-ref went. `NO_CROSSREF` covers both ends plus the `linkStyle` symbol S1.1
requires, since all three exist to serve the same feature.

Also added to `PF22_PER_ITEM_COPY`: **ColdOpenCraft**. Three ready-to-send
messages are a list of alternatives in the same sense as six captions, and
copying the one you picked is the terminal action.

**A warning worth keeping.** The PF-22 exemption shipped on 2026-08-23
referencing a variable named `path`, which does not exist in that scope — the
loop variable is `name`. Python raised `NameError`, the audit exited without
reporting, and `diff-audit.py` printed "no regressions" for every file for
several commits. This is the failure mode already recorded in CLAUDE.md ("a
crashed audit looks like a clean audit"), reproduced by the person who wrote
that line. When editing this script, always prove the rule you touched still
FIRES — run it against a file that should fail, not only one that should pass.

---

### PF-39a · v2 is enforced after generation, not only requested before it

Declaring v2 makes the prompt longer. It does not make the output conform. So
every v2 route also runs a post-generation check and declares what its own
failure modes are:

```js
router.outputStandard = 'v2';
router.outputGuard = {
  prohibit: ['mind_reading', 'invented_personal_fact', 'false_precision'],
  require:  ['fulfills_tool_promise', 'actionable_output'],
  allow:    ['imaginative_caption_voice'],   // optional
};
```

`backend/lib/outputGuard.js` runs the seven V2 checks plus the tool's own terms,
returns typed violations (`invented_fact`, `mind_reading`,
`unsupported_prediction`, `unnecessary_section`, `self_explanation`,
`false_precision`, `promise_not_fulfilled`, or any guard term), and **rewrites
only the flagged fields**. Regenerating the whole response to fix one line moves
everything else with it, and that drift lands where nobody is looking.

The runtime sequence:

```
PF-38 → V2 standard → tool prompt → generation → V2 guard + tool guard → repair flagged fields → render
```

**A guard must not contradict its own schema.** Conflict Coach's guard forbids
emotion inference and temperature scores; its schema *required* `primary_emotion_detected`
and `emotional_temperature`. Left alone, every response would fail and be
repaired into an empty field. Prohibiting a field's entire purpose means
deleting the field — the guard is what stops it coming back.

**Gate 9** now fails a v2 route that runs no check (`runOutputGuard`,
`checkAgainstSupplied`, `enforceEnvelope`, …) or declares no `outputGuard`.
`GUARD_EXEMPT` in `scripts/output-standard-audit.js` takes named exceptions with
reasons; it is empty.

---

### PF-39b · Schema congruence

> **The schema defines what the product is allowed to think about and present.
> The guard prevents it from exceeding those boundaries.**

A v2 tool's schema must not require the model to produce information that the
output standard or its guard prohibits. Where a field's purpose inherently
requires unsupported inference, prediction, diagnosis or fabrication, **remove
or redesign the field** rather than asking validation to suppress its contents.

Conflict Coach is the worked example. Its schema required
`primary_emotion_detected`, `underlying_need`, `emotional_temperature`,
`communication_style` and a `manipulation_tactics` array, and its guard forbids
every one of them. No amount of prompting fixes that: the software was
commissioning the hallucination. A validator would merely fight the product
design after every generation, and "fighting" means emptying a field the
frontend still renders.

The replacement shows what a legitimate version looks like:

| removed | replaced by | why it is legitimate |
| --- | --- | --- |
| `primary_emotion_detected`, `underlying_need` | `triggers_identified` — quoted phrases | observable evidence, not a reading of a person |
| `communication_style`, `manipulation_tactics` | `whats_being_asked` — one line | grounded interpretation of the text |
| `emotional_temperature`, `escalation_risk.level` | *(nothing)* | a score for a judgement nobody measured |
| `delay_time: "20-30 minutes"` | `delay_time` in words | useful judgement without fake precision |

**Gate 9 checks this mechanically where it can.** `SCHEMA_SMELLS` in
`scripts/output-standard-audit.js` matches JSON key declarations in v2 routes
against named shapes — `*_temperature`, `primary_emotion*`, `underlying_need`,
`manipulation_*`, `likely_*`, `predicted_*`, `*_probability`, `*_score/_level`,
`their_intent`. Keys only, never prose, so a comment explaining a removal does
not re-flag it. `SCHEMA_CONGRUENCE_EXEMPT` takes named exceptions with reasons
and is empty.

**Where it is not mechanically detectable it is a required first-pass review
item**, because a field can commission a guess without naming one —
`"assessment"`, `"read"`, `"insight"` and `"what_they_want"` all can. So the
review order for every remaining tool is:

1. **Read the schema first.** Ask of each field: could this be answered from
   what the visitor supplied and what is observable? If not, the field is the
   bug.
2. Then the prompt wording.
3. Then the generated output.

Conflict Coach demonstrated that the hallucination is not always the model's.
Sometimes the software asked for it.

---

## Category-colour pages (permanent since 2026-10-30)

**Status: the house style.** Every tool in the catalog wears it — all 121 since 2026-10-30. A new tool is not done until it does. Palettes are v3.0 (`docs/CATEGORY-COLOR-MAP-2.md`); a tool wears its **first** category's colours. The list that turns it on is still called `PROTOTYPE_TOOLS` (`src/data/toolSchemes.js`) — the name is historical, the list is now the whole catalog.

**Gate 9c** (`node scripts/category-style-audit.js`, `npm run check:category-style`, pre-push) fails a tool page that: is not in `PROTOTYPE_TOOLS`; wears a category other than its first; never calls `schemeStyle()`; has no answer card (`ANSWER_CARD` / `AnswerHeader`) or no form panel (`FORM_PANEL`), unless exempted in the script with a reason; puts `text-white` on `bg-[var(--sc-strong)]`; or leaves the old tinted header band on (`style={!sv && …}`). Everything below that the gate cannot see (box choice, text-colour roles, "Expand all", contrast) is checked by eye and by the in-page contrast scan, light **and** dark.

Bill Rescue and Signal vs Noise are the reference treatment. Since 2026-10-30 the rest of the catalog carries it too, as far as each answer has the parts: one key box on the answer's most important block, secondary parts collapsed under one Expand all, the immediate action left open. Tools whose answer is a single deliverable (a letter, a speech, a quote list) or an app rather than a report (timers, trackers, decision trees) keep their own shape — a key box or sections are not forced onto them.

How, without touching the non-category render (`src/components/CategoryStyle.js`):
- `SvSection` — a block that becomes a collapsible Section on a category page and renders exactly as before elsewhere.
- `KEY_BOX` / `KeyBox` — the key box, as a class for markup that stays the tool's own.
- `useOnExpandAll(cb)` — a tool's own collapsibles join Expand all; for `{ [key]: open }` state use `open ? ALL_OPEN : ALL_CLOSED`.
- `ExpandAll` — the page wrapper provides its context, so a tool only places it; it shows only when more than two collapsible sections sit beside it (owner, 2026-10-30). Gate 9c fails collapsible sections with no Expand all.

Each category has four shades plus one contrast colour, exposed as CSS variables by `ToolPageWrapper`: `--sc-field` (lightest), `--sc-envelope` (light), `--sc-accent` (medium), `--sc-strong` (dark), `--sc-x` / `--sc-x-text` / `--sc-x-line` (contrast), plus `--sc-on-strong` (text on the dark shade), `--sc-text` and `--sc-muted` (neutral text). Text boxes and letter pages use `--sc-card`.

### Structure

1. **Envelope.** The light shade wraps the whole tool: header (category, title, tagline, Bookmark) and the form.
2. **Form.** The form sits in its own panel in the lightest shade with a medium-shade border (Bill Rescue's tab panel), on the envelope. White text boxes; typed text in the medium shade. Choice chips outlined in the medium shade; the chosen one filled with the dark shade and ticked (✓). One main button, dark shade.
3. **Answer card.** The answer is one long card in the lightest shade, below the form and separate from it, headed "Your plan" / "Your answer" (serif) with Copy / Share / Print on the same row.
4. **On the card.** Content sits straight on the card. Parts are serif headings over a rule; sections are a heading over a rule and collapse. Open by default: only the immediate action and the roadmap — everything else starts closed, with an "Expand all" control.
5. **Boxes only for what matters most.**
   - Envelope-shade box, thin border: the recap of what they told us, where they stand, a bottom line.
   - White box with a 2px medium-shade border: the single most important block (Bill Rescue's "Today's only job", Signal vs Noise's signal). One per answer.
   - Letters: white letter page, serif.
   - Everything else inside a section is spacing, not a box; steps may keep a left rule.
6. **Side panels.** In a Nutshell and the sample answer: brand gold. Related guides and tools: ink teal, no border. FAQ: the category shades.

### Text colour

1. **Content is neutral.** Answers, item titles, explanations, letters: near-black; secondary lines grey.
2. **Dark shade = signposts.** Tool title and tagline, part and section headings, form questions, the label of the most important box, key figures ("Offer: $825").
3. **Medium shade = small controls and small labels.** "Category: …", outline buttons, chips, typed text, links, small-caps sub-labels ("THE WORDS TO USE", "If they say no"), classifying tags.
4. **Contrast colour = "look here", one meaning only.** An urgent status or a real warning ("Never do", flagged charges, CRITICAL). Not for classification.
5. **No traffic-light colours** (green, amber, red, sky), and no status-dot emoji (🔴 🟡 🟢) in an answer. Severity is said in words, in the contrast colour when it is a warning. (The form's "How late?" chips keep their dots: they help pick, they do not judge.)
8. **Expand all.** Wherever an answer has more than two collapsible sections, one "Expand all" / "Collapse all" control sits above them.
6. **Never add a new text colour.** Anything not covered uses the nearest rule above.
7. **Readable:** every coloured text ≥ 4.5:1 on what it sits on, in light and dark.

In code: each tool maps its `c` keys to these variables inside `if (sv) Object.assign(c, SCHEME_C, {…})` (`src/components/CategoryStyle.js`), and every inline colour ternary carries its own `sv ?` branch. Traps from the rollout:

- **Text on the dark shade is `text-[var(--sc-on-strong)]`, never `text-white`.** In midnight the dark shade is light, so white text on it is unreadable (gated).
- **A gradient "hero" card goes to the envelope shade, not the dark one** — its inner text is usually coloured, and accent text on the ink disappears.
- **Module-level sub-components need `sv` as a prop**; they cannot see the tool's `sv`.
- **Neutral inactive chips need their own `sv ?` branch** — the old greys miss 4.5:1 on the category field.
- **The contrast scan must run with transitions off.** The hidden browser pane freezes CSS transitions, and a scan mid-transition reports false failures.

## Guide tool lines (owner, 2026-12-22)

The line in a guide's tool box (`cta.headline` in `guides/<category>/<slug>.js`)
is a DeftBrain recommendation, not a command: it guides the reader to the tool.

- Yes: "DeftBrain helps you diagnose your plant before you water again"
- No: "Diagnose your plant before you water again"
- Vary the opening: "DeftBrain shows you…", "DeftBrain writes…", "This DeftBrain
  tool…". Hundreds of lines starting the same way look mass-produced.
- Say only what the linked tool really does.
- Never type the tool's name in the box: write `{tool}` in `cta.body`. The build
  fills it, and the button, from `src/data/tools.js`, so a rename carries over.
- A line that isn't a command ("There's a word for that.") can stay; the label
  above every box ("Try this DeftBrain tool — free", `scripts/build-guides.js`)
  names DeftBrain.
- A wording-only change like this doesn't move a guide's `modified` date.

## Speed defaults (owner, 2026-10-27: speed is primary)

A visitor who waits 70–90s leaves and does not come back. A call's wait is set
by how much it WRITES (~50 tokens/s), not by how much it reads, so every tool
follows these by default:

1. **Checks run side by side.** Independent checks on one draft go through
   `allChecks` (lib/bothChecks.js), listed in priority order: sourced or
   recomputed checks first, the consistency check last. Never two awaited
   shared checks in a row — backend audit rule **S10.1** fails it.
2. **No single call writes more than ~1,200 tokens.** A longer answer is
   split into parallel parts (lib/progressive.js `keyGroups`, or one part per
   list item when the list is known in advance — Signal vs. Noise writes one
   pass per two researched claims). The first part is on screen in under 5s.
3. **Long checks split per item.** A check that reads many items runs one
   short call per item or chunk (lib/parallelChunks.js `chunkByItem` /
   `runChunks`): evidence fit, certainty, analogy checks.
4. **Nothing but the answer blocks the answer.** Background verification
   (source links, page dates) waits at most 2.5s, then finishes in the
   background and fixes the cache for the next request.
5. **Measure, don't guess.** Read per-call `ms` from the METRIC log lines;
   the slowest single call bounds the wait. Signal vs. Noise, 2026-10-27:
   82s → first part 3.9s, all parts 12.8s, fully checked 25–31s.

Timings: audit/SPEED-REPORT-2026-10-27.md ranks routes by time to first part
(local test runs, provisional until real Railway timings replace them).
