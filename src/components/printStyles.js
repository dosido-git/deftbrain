/**
 * The one print stylesheet.
 *
 * Two things print a tool page: the browser's own Cmd+P, and the DeftBrain
 * Print button. Both render the LIVE DOM, so both need exactly these rules —
 * and for a while both carried their own copy. The Print button's copy stopped
 * at the white-background rules, missing the entire dark-mode-to-paper mapping
 * added later, so the two disagreed about what a printed page looks like. A
 * stylesheet with two authors drifts silently, because the second copy only
 * runs on the path nobody tests.
 *
 * Injected once, keyed by id, by whichever mounts first.
 */
export const PRINT_STYLE_ID = 'db-wrapper-print-css';

export const PRINT_CSS = `
      [data-print-show-flex] { display: none; }
      /* Print-only blocks: hidden on screen via Tailwind, shown on paper. */
      @media print {
        /* Hide chrome */
        [data-print-hide] { display: none !important; }
        /* Buttons print as outlines, not as white text on nothing.
           Browsers drop background fills on paper unless asked otherwise, and
           every primary action in the product is white text on a coloured
           fill — so on paper the fill disappeared and the label went with it.
           A printed Cold Open Craft form had no submit button at all, and the
           same was true of every tool: the control was there, in white, on
           white. Forcing the fill instead (print-color-adjust: exact) would
           fix the contrast by spending a block of someone's ink, so these
           become outlined buttons, which read correctly in both themes. */
        /* button[class] rather than button: several tools set their idle state
           with Tailwind's !important escape (!text-cyan-300), and a class with
           !important beats an element selector with !important. The attribute
           selector adds the specificity needed to win, without reaching for
           anything uglier. */
        button[class], [role="button"][class], button, [role="button"] {
          background: transparent !important;
          background-image: none !important;
          color: #111 !important;
          border: 1px solid #999 !important;
          box-shadow: none !important;
        }
        /* The keyboard-shortcut chip is screen affordance — it tells you to
           press Cmd+Enter, which paper cannot offer. */
        button kbd { display: none !important; }
        /* A selected pill or card says which option the visitor chose ENTIRELY
           through fill and border colour, and the rule above strips the fill
           from every button. On paper all the choices then look identical, so
           a printed form records the questions and loses every answer. Mark
           the chosen one with ink instead of colour. Needs aria-pressed or
           aria-checked on the control — which it wants anyway, since a screen
           reader has the same problem for the same reason. */
        [aria-pressed="true"], [aria-checked="true"], [aria-selected="true"] {
          border: 2px solid #111 !important;
          font-weight: 700 !important;
        }
        [aria-pressed="true"]::before, [aria-checked="true"]::before, [aria-selected="true"]::before {
          content: "\\2713\\00a0";
        }
        /* Native checkboxes and radios do print their checked state, but the
           unchecked ones then read as a list of empty boxes. Leave them. */
        /* Show print-only branding */
        [data-print-show-flex] { display: flex !important; }
        [data-print-show] { display: block !important; }
        /* Collapse sidebar grid to single column */
        [data-print-grid] { display: block !important; }
        [data-print-main] { grid-column: 1 / -1 !important; max-width: 100% !important; }
        /* White page background — works for both light and dark mode */
        html, body { background: white !important; background-color: white !important; }
        /* The outer wrapper (min-h-screen bg-zinc-900 in dark mode) */
        [data-print-wrapper] { background: white !important; background-color: white !important; }
        /* THE KEY FIX: the tool card section and its immediate child (the p-8 gradient div).
           In dark mode these are bg-zinc-800 / transparent-over-zinc-800.
           Setting them white removes the black gaps between content cards. */
        [data-print-section],
        [data-print-section] > div {
          background: white !important;
          background-color: white !important;
          overflow: visible !important;
          border: none !important;
          box-shadow: none !important;
          border-radius: 0 !important;
        }
        /* ...and once that inner div has no border, no background and no
           radius, it is an invisible box — but it still carries the m-8 p-6 it
           needs on screen to sit inside the card. On paper that is 56px of
           inset on every side, indenting the content away from an edge nobody
           can see. Vertically it is 112px of the page spent twice over; the
           real cost is horizontal, because 112px of lost column width rewraps
           every paragraph and makes the whole document taller. The page margin
           is the margin on paper. */
        [data-print-section] > div { margin: 0 !important; padding: 0 !important; }
        /* A pane that scrolls on screen is a crop on paper. Paper cannot
           scroll, so overflow:auto prints the visible slice and drops the rest
           without a trace — a Virtual Body Double session log is a 360px
           window onto a conversation that is usually much longer, and the
           print ended after the third message.

           Releasing overflow is only half of it: the box keeps its height, so
           the freed content paints outside its own borders and lands on top of
           whatever follows. Both have to go together.

           Scoped to boxes that actually clip. An element with a max-height and
           no overflow rule does not hide anything — its content already spills
           and already prints — so it is left alone. The [style*="overflow"]
           half is not redundant: the session log sets its height and overflow
           inline, and a CSS !important is the only thing that outranks an
           inline style. 37 tools have at least one of these. */
        [data-print-section],
        [data-print-section] [style*="overflow"],
        [data-print-section] [class*="overflow-"] {
          overflow: visible !important;
          max-height: none !important;
        }
        /* The first line above is the card ITSELF, and it is the whole reason a
           Firefox printout opened with three-quarters of page one blank.
           ToolPageWrapper renders the card as
             <section data-print-section class="... overflow-hidden ...">
           and the two selectors under it are DESCENDANT selectors — they freed
           every box inside the card and never the card. Firefox will not
           fragment an element whose overflow is hidden: it establishes a block
           formatting context, so the engine moves the whole card to the next
           page rather than splitting it, and the page it came from stays empty.
           Chrome fragments it regardless, which is why this reproduced for
           nobody testing in Chrome and why the break-inside: auto rule below —
           correct, and aimed at the same symptom — never fixed it. The blocker
           was never break-inside. */
        /* This used to read [data-print-main] > header, aimed at Firefox
           breaking between the title and the tool card. It matched nothing —
           on every tool page the header element is a SIBLING of
           [data-print-main],
           and carries data-print-hide, so it is not even on the paper. What
           prints above the card is the [data-print-show-flex] block below.
           A dead selector fixed nothing, which is why the break came back. */
        /* A tall card that cannot be fragmented does not shrink — the engine
           moves it whole to the next page and overflows from there, leaving
           the rest of the current page empty. WebKit does this readily, and
           it is why an Apology Calibrator printout opened with two-thirds of
           page one blank; Firefox does it to Procedure Probe, whose form is
           one 875px card. The old rule reached the card's descendants but not
           the card itself, so the outermost — and only unfragmentable —
           element was the one element it missed. Nothing here sets
           break-inside: avoid, so this only overrides what the engine decides
           on its own. */
        [data-print-main],
        [data-print-section],
        [data-print-section] div { break-inside: auto !important; page-break-inside: auto !important; }
        /* Interactive controls mean nothing on paper. */
        /* ...except the one the form exists to reach. A disabled dead control is
           noise on paper; a disabled primary CTA is what tells a reader where the
           page was going, and hiding it made a printed form look like it led
           nowhere. Opt out with data-print-keep. */
        /* ...but never the primary action. A disabled secondary control is
           noise on paper; a disabled SUBMIT is the whole point of the page the
           visitor just printed, and it is disabled precisely because the form
           is empty, which is the state a blank form is printed in. This is
           what actually hid the submit button, through two rounds of me fixing
           the wrong thing — the colour rules I chased were real bugs, but they
           were not this one.

           data-print-keep is the explicit opt-out and four tools use it. The
           rest forget, which makes forgetting the default. Full-width is the
           house convention for a primary action (PF-37), so it carries the
           exemption without every tool having to remember. */
        [data-print-section] button:disabled:not([data-print-keep]):not([class*="w-full"]) { display: none !important; }
        /* The branding line is 29px tall and lives at the very end of the
           document, which is exactly the position an engine will drop when the
           last page break lands on top of it. Keeping it whole, and off the
           boundary, costs nothing and removes the failure mode. */
        [data-print-show-flex] {
          break-inside: avoid !important; page-break-inside: avoid !important;
          break-before: avoid !important; page-break-before: avoid !important;
        }
        /* ── Dark mode must not survive onto paper ──────────────────────────
           The DeftBrain Print button builds its own light document, so it has
           always come out readable. Cmd+P prints the live DOM, and the rules
           above only whitened [data-print-section] and its immediate child —
           so every card INSIDE it kept bg-zinc-800 while its text stayed light,
           and any pale-tinted card (the hero, the anniversary box, "Make it
           even better") composited over white and turned light-on-light,
           i.e. invisible. Compare the two PDFs from 2026-08-08.

           This cannot be solved by flipping a theme token: dark mode here is
           chosen in JavaScript -- isDark ? 'bg-zinc-800' : 'bg-white' -- so the
           class names are already baked into the markup by the time CSS runs.
           The surface is small and enumerable, so map it directly. */
        [data-print-section] .bg-zinc-600,
        [data-print-section] .bg-zinc-700,
        [data-print-section] .bg-zinc-800,
        [data-print-section] .bg-zinc-900,
        [data-print-section] [class*="bg-zinc-700/"],
        [data-print-section] [class*="bg-zinc-800/"] {
          background-color: #ffffff !important;
          background-image: none !important;
        }
        /* Light-on-dark text, now on white. Zinc 100–400 all become ink; 500+
           is already mid-grey and stays legible as secondary text. */
        [data-print-section] .text-white,
        [data-print-section] .text-zinc-50,
        [data-print-section] .text-zinc-100,
        [data-print-section] .text-zinc-200,
        [data-print-section] .text-zinc-300 { color: #18181b !important; }
        [data-print-section] .text-zinc-400 { color: #52525b !important; }
        /* ...except where white text is still correct: a saturated badge or
           pill that keeps its fill on paper would get dark text on a dark
           background. Only zinc backgrounds were whitened above, so anything
           carrying a non-zinc bg- class is exempt. Must follow the rule it
           overrides.

           BUTTONS ARE NOT EXEMPT, and this pairing is what made the submit
           button invisible on paper. The rule above turns a button's fill
           transparent; this one was still painting its label white, for a fill
           that is no longer there. It was broken before that too: nothing in
           this stylesheet sets print-color-adjust, so browsers were already
           dropping the fill by default while this rule kept the label white.
           White on white, on every tool, for as long as both rules have
           existed. */
        [data-print-section] [class*="bg-"]:not([class*="bg-zinc"]):not([class*="bg-white"]).text-white:not(button):not([role="button"]) {
          color: #ffffff !important;
        }
        /* Accent text picked for a dark card. On white these land at 1.7–2.8:1
           (cyan-400 on white is 1.81). The Print button's document already uses
           the light-mode shades, so map each to its 700 counterpart to match. */
        [data-print-section] .text-amber-300,
        [data-print-section] .text-amber-400 { color: #b45309 !important; }
        [data-print-section] .text-cyan-300,
        [data-print-section] .text-cyan-400 { color: #0e7490 !important; }
        [data-print-section] .text-emerald-300,
        [data-print-section] .text-emerald-400 { color: #047857 !important; }
        [data-print-section] .text-fuchsia-300,
        [data-print-section] .text-fuchsia-400 { color: #a21caf !important; }
        [data-print-section] .text-green-300,
        [data-print-section] .text-green-400 { color: #15803d !important; }
        [data-print-section] .text-lime-300,
        [data-print-section] .text-lime-400 { color: #4d7c0f !important; }
        [data-print-section] .text-orange-300,
        [data-print-section] .text-orange-400 { color: #c2410c !important; }
        [data-print-section] .text-red-300,
        [data-print-section] .text-red-400 { color: #b91c1c !important; }
        [data-print-section] .text-sky-300,
        [data-print-section] .text-sky-400 { color: #0369a1 !important; }
        [data-print-section] .text-yellow-300,
        [data-print-section] .text-yellow-400 { color: #a16207 !important; }
        /* Borders drawn for a dark ground disappear on white. */
        [data-print-section] .border-zinc-600,
        [data-print-section] .border-zinc-700,
        [data-print-section] .border-zinc-800 { border-color: #d4d4d8 !important; }
        /* Tinted cards (hero, budget, callouts) keep their colour — the Print
           button's output keeps them too, and matching it is the goal. Their
           TEXT is the part that breaks, and the rules above already fix it. */

        /* Suppress transitions during print capture */
        * { transition: none !important; animation: none !important; }

        /* ── Handout printing (2026-09-27, pilot tools) ─────────────────────
           A tool page carrying data-print-handout (ToolPageWrapper, for the
           SITE_STYLE_PILOT tools) prints as a handout: the result, and a
           one-line attribution — no buttons, site footer, newsletter, related
           links or sample-result disclosure. Everything here is scoped to
           that attribute, so no other printout changes. */
        body:has([data-print-handout]) [data-site-tail] { display: none !important; }
        /* Section toggles print as headings: no outline, no caret. */
        [data-print-handout] button[data-print-heading] {
          border: 0 !important; padding: 0 !important; color: #111 !important;
        }
        /* The results block takes keyboard focus when it appears, and its
           focus ring printed as a blue frame around every page. */
        [data-print-handout] *:focus, [data-print-handout] *:focus-visible { outline: none !important; box-shadow: none !important; }
        /* Every other button is screen-only in a handout — except a choice
           (aria-pressed): on a printed blank form the options ARE the
           question's answers, to circle by hand. */
        [data-print-handout] [data-print-section] button:not([data-print-heading]):not([aria-pressed]) { display: none !important; }
        /* A blank form on paper: example text in an empty box reads as an
           answer someone already gave, and a scrollbar means nothing. */
        [data-print-handout] ::placeholder { color: transparent !important; }
        [data-print-handout] textarea { overflow: hidden !important; scrollbar-width: none !important; }
        [data-print-handout] textarea::-webkit-scrollbar { display: none !important; }
        /* Outside a printed blank form, an input box is a control (a
           follow-up question, a search), not content — screen only. */
        [data-print-handout] [data-print-section] :is(input, textarea, select):not([data-print-form] *) { display: none !important; }
        /* A disclosure's arrow means "click to open" — on paper it's already
           open (ToolPageWrapper opens every <details> for the print). */
        [data-print-handout] summary > span[aria-hidden="true"]:last-child { display: none !important; }
        [data-print-handout] summary { list-style: none !important; }
        /* A section's heading never ends a page alone (owner, 2026-10-25: the
           Escalation Ladder heading was stranded at the foot of page six): its
           first item stays with it, and a small card — a step, a rung, a right,
           a letter — is never split across two pages. */
        [data-print-handout] [data-sec-body] > :first-child { break-before: avoid !important; page-break-before: avoid !important; }
        /* break-after: avoid alone is ignored by Chrome's page breaker. A heading
           marked keep-with-next carries an invisible 160px tail that takes no
           space on the page but must fit below it — so a heading with less than
           that left moves to the next page with its first item. */
        [data-print-handout] .keep-with-next { break-inside: avoid !important; page-break-inside: avoid !important; }
        [data-print-handout] .keep-with-next::after { content: ''; display: block; height: 160px; margin-bottom: -160px; }
        /* Side-by-side sections stack on paper: when that tail crosses the page
           end inside a grid, Firefox drops the sections' text (T18). */
        [data-print-handout] .grid:has(> * > .keep-with-next) { display: block !important; }
        /* A short section (a letter, a script, a ladder) prints whole on one page. */
        [data-print-handout] .keep-together { break-inside: avoid !important; page-break-inside: avoid !important; }
        [data-print-handout] [data-print-section] li { break-inside: avoid !important; page-break-inside: avoid !important; }
        /* Small cards stay whole — but not on category-colour pages, where a
           roadmap step can carry a letter: kept whole, those left pages two-
           thirds empty (owner, 2026-10-26). There only letters (LetterDoc) and
           short sections marked keep-together stay whole. */
        [data-print-handout]:not([data-scheme]) [data-print-section] .rounded-lg { break-inside: avoid !important; page-break-inside: avoid !important; }
        /* Category-colour pages print without card fills or borders: less ink,
           and no box edges running across a page break. A letter keeps its
           page-like border; a roadmap step keeps its side line; the one key
           box (data-keybox) keeps its outline, in black, and stays whole. */
        [data-scheme] [data-print-section] [class*="rounded"]:not([data-letter]) { background: transparent !important; }
        [data-scheme] [data-print-section] [class*="rounded"]:not([data-letter]):not([data-keybox]):not([class*="border-s-"]) { border-color: transparent !important; }
        [data-scheme] [data-keybox] { border: 2px solid #111 !important; break-inside: avoid !important; page-break-inside: avoid !important; }
        /* Collapsed sections still print. */
        [data-print-handout] [data-sec-body][hidden] { display: block !important; }
        /* Keep each label with what it labels. A heading never ends a page on
           its own, and a short block (one question, one form field — its
           label, help text and controls) stays on one page. Needs the
           specificity to beat the break-inside: auto rule above, which exists
           so that LONG blocks still split instead of jumping to a fresh page. */
        [data-print-handout] h2, [data-print-handout] h3, [data-print-handout] h4, [data-print-handout] label,
        [data-print-handout] [data-print-heading],
        /* The site-style section pattern: a ruled block (border-t) whose first
           child is its label, often a <p>, not a heading element — so it
           needs naming here or it can end a page alone (Grief Guide's
           "Words, if you need them", 2026-09-27). */
        [data-print-handout] [data-print-section] [class~="border-t"] > p:first-child {
          break-after: avoid !important; page-break-after: avoid !important;
        }
        [data-print-handout] [data-print-section] [data-print-keep],
        [data-print-handout] [data-print-section] [data-print-form] > div {
          break-inside: avoid !important; page-break-inside: avoid !important;
        }
      }
    `;

export function ensurePrintStyles() {
  if (document.getElementById(PRINT_STYLE_ID)) return;
  const el = document.createElement('style');
  el.id = PRINT_STYLE_ID;
  el.textContent = PRINT_CSS;
  document.head.appendChild(el);
}
