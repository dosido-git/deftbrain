import React, { useEffect, useRef, useState } from 'react';
import Caret from './Caret';
import { ActionBarProvider, useActionBar } from './ActionBarContext';
import { ActionBar } from './ActionButtons';
import { useLocation } from 'react-router-dom';
import { getToolById, tools } from '../data/tools';
import { useTheme } from '../hooks/useTheme';
import { useTranslation } from '../i18n/useTranslation';
import FeedbackTap from './FeedbackTap';
import { ensurePrintStyles } from './printStyles';
import SiteHeader from './SiteHeader';
import './ToolPageSiteStyle.css';
import { schemeStyle, schemeCategory, CONTENT_FIRST_TOOLS } from '../data/toolSchemes';
import { CATEGORY_META } from '../data/categoryMeta';
import { SectionGroup } from './CategoryStyle';
import { PRINT_HEADER_LOGO, PRINT_FOOTER_BRAND } from '../utils/printBranding';
import PartnerContacts from './PartnerContacts';
import { usePartner } from '../hooks/usePartner';
import { PartnerChrome } from './PartnerPage';
import { toolTagline } from '../utils/toolTagline';

// Tools where people describe their own or a family member's health. They share
// one notice above the form (owner, 2026-12-30): AI can be wrong, leave out names.
const HEALTH_NOTICE_TOOLS = new Set(['DoctorVisitPrep', 'DoctorVisitTranslator', 'ProcedureProbe', 'SleepArchitect',
  'MentalHealthNavigator', 'GriefGuide', 'BeforeTheCrash', 'LazyWorkoutAdapter']);

const categorySlug = (name) => CATEGORY_META.find(cm => cm.name === name)?.slug;

// Site style (2026-09-27). Every tool page wears the home page's frame: its
// header (SiteHeader — brand + definition, nav, locale controls, light/dark
// switch), navy serif title, 1200px width, warm neutrals in light mode.
//
// Every tool's inside has been reworked too (step 2, finished 2026-09-27;
// see DoctorVisitPrep, WrongAnswersOnly and CONVENTIONS.md "House primary"):
// each draws its own pale color band, so the wrapper gives them ONE FLAT CARD
// and prints them as a handout (data-print-handout, printStyles). The old
// colored frame and standard printout are gone with the last opt-in list.

// Inner component — has access to ActionBarContext
// PROTOTYPE: the category-colour design sets its text in the device's own UI
// font (San Francisco on Apple, Segoe on Windows) and its titles in Source Serif 4.
const SYSTEM_SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

const ToolPageWrapperInner = ({ children, tool, toolId }) => {
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();
  const { t, i18n } = useTranslation();
  const partner = usePartner();
  const { actions } = useActionBar();

  // Arriving on a tool page (top of window, Back restore) is RouteFocus's job.

  // Cmd+P and the DeftBrain Print button share one stylesheet — see printStyles.js
  useEffect(() => { ensurePrintStyles(); }, []);

  // Handout printing: a closed <details> keeps its content
  // off paper, and no CSS reliably opens one, so open them for the print and
  // put them back after. Only disclosures in the tool card that print at all.
  // The browser names a saved PDF after the page title, which is the search
  // title ("Bill Rescue — Help With a Bill You Can't Afford | DeftBrain"). For the
  // print it becomes "Bill Rescue – DeftBrain – 2026-10-27" (owner, 2026-10-27).
  const printName = useRef('');
  useEffect(() => {
    const opened = [];
    let pageTitle = '';
    const before = () => {
      if (printName.current) {
        pageTitle = document.title;
        document.title = `${printName.current} – DeftBrain – ${new Date().toLocaleDateString('en-CA')}`;
      }
      document.querySelectorAll('[data-print-handout] [data-print-section] details:not([open])').forEach(d => {
        if (d.closest('[data-print-hide]')) return;
        d.open = true; opened.push(d);
      });
    };
    const after = () => {
      while (opened.length) opened.pop().open = false;
      if (pageTitle) { document.title = pageTitle; pageTitle = ''; }
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
  }, []);

  // Auto-detect tool in priority order:
  let detectedTool = tool;
  
  if (!detectedTool && toolId) {
    detectedTool = getToolById(toolId);
  }
  
  if (!detectedTool && location.pathname) {
    const pathSegments = location.pathname.split('/').filter(Boolean);
    const lastSegment = pathSegments[pathSegments.length - 1];
    
    detectedTool = getToolById(lastSegment);
    
    if (!detectedTool) {
      const pascalCase = lastSegment
        .split('-')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join('');
      detectedTool = getToolById(pascalCase);
    }
    
    if (!detectedTool) {
      const normalized = lastSegment.toLowerCase().replace(/-/g, '');
      detectedTool = tools.find(t => 
        t.title.toLowerCase().replace(/\s/g, '') === normalized ||
        t.id.toLowerCase() === normalized
      );
    }
  }
  
  if (!detectedTool && children) {
    const childType = children?.type;
    
    if (childType?.displayName) {
      detectedTool = getToolById(childType.displayName);
    }
    
    if (!detectedTool && childType?.name) {
      detectedTool = getToolById(childType.name);
    }
  }
  
  const guide = detectedTool?.guide || { tips: [] };
  // Theme-aware classes
  const isDark = theme === 'dark';
  // PROTOTYPE: category colour scheme (src/data/toolSchemes.js) — null for
  // every tool not in the prototype, which then renders exactly as before.
  printName.current = detectedTool?.title || '';
  const sv = schemeStyle(detectedTool, isDark);

  // Bookmark toast
  const [showBookmarkToast, setShowBookmarkToast] = useState(false);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);

  const handleBookmarkHint = () => {
    setShowBookmarkToast(true);
    setTimeout(() => setShowBookmarkToast(false), 3500);
  };
  
  const colors = {
    // Backgrounds
    bg: isDark ? 'bg-zinc-900' : 'bg-[#faf8f5]',
    surface: isDark ? 'bg-zinc-800' : 'bg-white',
    surfaceAlt: isDark ? 'bg-zinc-800' : 'bg-[#f3efe8]',
    
    // Text
    text: isDark ? 'text-zinc-50' : 'text-stone-900',
    textSecondary: isDark ? 'text-zinc-400' : 'text-stone-600',
    // zinc-400 (not 500): zinc-500 on zinc-900 is 3.67:1 — fails WCAG AA for
    // the ← Dashboard back-link and other small muted text in dark mode.
    textMuted: isDark ? 'text-zinc-400' : 'text-stone-600', // stone-500 was 4.32:1 on the tool card (WCAG AA needs 4.5)
    
    // Borders
    border: isDark ? 'border-zinc-700' : 'border-[#e4ddd2]',
    
    // Accents — amber-700 (not 600) in light mode: the 10-12px accent
    // headings/pill sit at ~2.9:1 with amber-600; amber-700 reaches 4.6:1.
    accent: isDark ? 'text-[#D4AF37]' : 'text-amber-700',
    accentBg: isDark ? 'bg-[#D4AF37]' : 'bg-amber-600',
    accentBorder: isDark ? 'border-[#D4AF37]' : 'border-amber-600',
    
    // Hover states
    hoverBg: isDark ? 'hover:bg-zinc-700' : 'hover:bg-stone-200',
    hoverAccent: isDark ? 'hover:text-[#D4AF37]' : 'hover:text-amber-700',
    
    // Status indicators
    statusPulse: isDark ? 'bg-[#D4AF37]' : 'bg-amber-600',
    
    // Toggle button
    toggleBg: isDark ? 'bg-zinc-700 hover:bg-zinc-600' : 'bg-stone-200 hover:bg-stone-300',
    toggleText: isDark ? 'text-zinc-100' : 'text-stone-900',
  };

  return (
    <div data-print-wrapper data-site-style="home" data-print-handout="" {...(sv ? { 'data-scheme': '' } : {})} style={sv || undefined} className={`min-h-screen ${colors.bg} ${colors.text} font-sans transition-colors duration-200${isDark ? ' tp-dark' : ''}`}>
      
      {/* A visit that came through an organization's page keeps its band and menu (owner, 2026-11-30). */}
      {partner ? <PartnerChrome partner={partner} /> : <SiteHeader isDark={isDark} onToggleTheme={toggleTheme} />}

      {/* lg:gap-y-0 — the header is its own grid item now, so the 32px row gap
          landed between the action bar and the tool card, where there used to
          be only the action row's own mb-2. Column gap is untouched (main to
          sidebar).

          No base row-gap on this grid (gap only applies at lg:, for the
          column split) — see 2026-09-14 note below for why. */}
      <div data-print-grid style={sv ? { fontFamily: SYSTEM_SANS } : undefined} className={`relative max-w-[1200px] px-4 sm:px-6 pb-8 grid grid-cols-1 lg:grid-cols-12 lg:gap-x-8 lg:gap-y-0 ${sv
        ? 'mx-auto pt-4'
        : 'mx-auto pt-0'}`}>
        {/* Locale controls — the trailing columns of row 1, beside the page
            header. They used to be absolutely positioned here, which meant row
            1 sized itself as if they did not exist: nothing stopped them
            overlapping the title if the pills ever grew or the heading wrapped.
            Placing them explicitly costs the same pixels and removes that.

            They stay FIRST in the DOM on purpose. Below lg the grid is one
            column and children stack in source order, so language and currency
            remain at the very top of the page — measured at 413px, y=89 here
            versus y=2241 if they moved into the sidebar, on a 3853px page. On
            a tool page these two pills are the only language control there is
            (GlobalHeader does not render here), so burying them below the form
            would strand anyone who landed in the wrong language. */}
        {/* 2026-09-14: this grid used to carry a base gap-8, cancelled here
            with a negative margin to bring it down to the 8px this row
            actually wants. Dropped that entirely — it depended on this
            margin collapsing through into the grid's own gap track, which
            is unreliable: confirmed present in Safari, Firefox (including a
            private window, ruling out cache), AND Chrome, on the same Mac —
            not a per-engine split, and not tied to any one breakpoint (three
            different reported trigger widths turned out to be the same root
            cause, not three bugs — see THERUNTHROUGH/ToolPageWrapper
            history). mb-2 here is now a plain, direct margin on this grid
            item — no cancellation, no collapse-through, nothing left to be
            unreliable. At lg+ the pills sit beside the header in the same
            row, so margin here
            is moot — kept at 0 for clarity. */}
        {/* Locale controls live in SiteHeader (2026-09-27). */}

        {/* Page header + action bar — their own grid item, not part of <main>.
            Row 1 is now fully occupied (8 + 4), so <main> wraps to row 2 and
            the sidebar starts beside it: the sidebar's top edge lines up with
            the tool card's gradient rather than with the page title. Width is
            unchanged (still 8 of 12), so nothing inside this block moves or
            resizes. Below `lg` the grid is one column and the DOM order is
            what it always was.

            mb-2 here (not on the action-row child below) is deliberate: it's
            this div's OWN margin as a grid item, so it directly sets this
            item's box size — no reliance on a descendant's margin collapsing
            through the grid-item boundary, which is the part that varied by
            engine (see note above). Same 8px at lg+ and below, so no
            responsive variant needed. */}
        {/* PROTOTYPE: header (here) and <main> below share the category's light
            shade — one envelope around the tool; In a nutshell stays outside it. */}
        <div className={`lg:col-start-1 lg:col-span-8 lg:row-start-1 ${sv ? 'rounded-t-[20px] border border-b-0 border-[var(--sc-line)] bg-[var(--sc-envelope)] px-5 sm:px-8 pt-6 sm:pt-8 print:bg-transparent print:border-0 print:p-0' : 'mb-2'}`}>

          {/* Print-only header */}
          {/* Height matters here, not style. Measured 2026-08-31: this block was
              172px, the tool card is 794px, and the gap between them 16px —
              982px against the 960px a Letter page gives you at half-inch
              margins. It missed fitting by 22px, and an engine that will not
              fragment the card answers a 22px overflow by moving all 794px to
              page two, which is the almost-blank first page. Chrome's default
              margins are narrower, so Chrome fragments and never showed it.
              Every number below is trimmed to buy back that page. */}
          <div data-print-show-flex style={{display:'none',flexDirection:'column',gap:'2px',paddingBottom:'8px',marginBottom:'10px',borderBottom:'2px solid #e5e7eb'}}>
            {/* The full DeftBrain logo and brandmark open every printout, with the
                tool's name and tagline under it (owner, 2026-10-25). Kept compact:
                see the page-fit note above. PRINT_HEADER_LOGO is a fixed string
                from src/utils/printBranding.js, not visitor content. */}
            <div style={{transform:'scale(0.8)',transformOrigin:'left top',height:'64px'}} dangerouslySetInnerHTML={{ __html: PRINT_HEADER_LOGO }} />
            {detectedTool && (
              <div style={{marginTop:'4px'}}>
                {/* Printed the way the page shows it: navy serif. */}
                <div style={{fontFamily:"'Playfair Display', Georgia, serif",fontSize:'24px',fontWeight:'700',lineHeight:'1.1',color:'#142a43'}}>{detectedTool.title}</div>
                {detectedTool.tagline && <div style={{fontSize:'13px',color:'#4b5563',marginTop:'3px'}}>{toolTagline(detectedTool.tagline)}</div>}
              </div>
            )}
          </div>
          {/* ── Header ── */}
          <header data-print-hide className={`${sv ? '' : colors.bg} pb-6 space-y-2`}>
            {/* pt-4, not lg:pt-4 by accident: it exists to line up the category
                pill's top with the locale selectors' when they share a row at
                lg+ (both carry pt-4 for that reason — see the locale-selector
                row above). Below lg they stack instead, and this same 16px
                just piled onto the 8px stack gap every other transition on
                the page uses, making this one 24px — the third instance of
                the doubled-gap pattern already fixed twice tonight, just
                from padding instead of a margin/grid-gap collision. Since
                this is the shared wrapper, it was showing up on every tool. */}
            {sv ? (
              /* PROTOTYPE header: Category label, title with its icon after it,
                 Bookmark, and the tagline in place of the description. */
              <div className="space-y-1.5">
                {/* Category on the left, Bookmark top right. */}
                <div className="flex items-center justify-between gap-3 relative">
                  {/* Links to the category page, the topic pillar (owner, 2026-11-20). Plain
                      <a>: category pages are static, not SPA routes. Mirrored in prerender.js. */}
                  <p className="text-sm text-[var(--sc-accent)]">Category: {categorySlug(schemeCategory(detectedTool))
                    ? <a href={`/tools/${categorySlug(schemeCategory(detectedTool))}`} className="underline underline-offset-2 decoration-1 hover:no-underline">{schemeCategory(detectedTool)}</a>
                    : schemeCategory(detectedTool)}</p>
                  <button data-print-hide onClick={handleBookmarkHint}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--sc-border,var(--sc-accent))] text-[var(--sc-accent)] text-sm hover:bg-[var(--sc-field)]"
                    aria-label="Bookmark this tool" title="Bookmark this tool">
                    <span aria-hidden="true">🔖</span><span className="hidden sm:inline">Bookmark</span>
                  </button>
                  {showBookmarkToast && (
                    <div className={`absolute end-0 top-full mt-2 px-4 py-2.5 rounded-lg shadow-lg border text-sm font-medium whitespace-nowrap z-50 ${isDark ? 'bg-zinc-800 border-zinc-600 text-zinc-100' : 'bg-white border-stone-200 text-stone-800'}`}>
                      Press {isMac ? '⌘' : 'Ctrl'} + D to bookmark this tool
                    </div>
                  )}
                </div>
                {/* Icon inside the heading so it always leads the title on the same line (owner, 2026-11-26: icon first). */}
                <h1 className="tp-title" style={{ color: 'var(--sc-strong)', fontFamily: "'Source Serif 4', Georgia, serif" }}><span aria-hidden="true" className="text-[0.7em] align-middle">{detectedTool?.icon}</span> {detectedTool?.title}</h1>
                <p className="text-[19px] leading-snug text-[var(--sc-strong)] max-w-2xl">
                  {detectedTool?.tagline}
                </p>
                {CONTENT_FIRST_TOOLS.has(detectedTool?.id) && detectedTool?.description && (
                  <p className="text-base leading-relaxed text-[var(--sc-text)] max-w-2xl pt-1">{detectedTool.description}</p>
                )}
              </div>
            ) : (<>
            <div className={`flex items-center gap-3 ${colors.accent} mb-2 lg:pt-4`}>
              <span className={`text-[10px] font-medium uppercase tracking-widest border ${colors.accentBorder} px-3 py-1 rounded-full`}>
                {detectedTool?.categories?.[0] || 'General'}
              </span>
            </div>
            <h1 className={`tp-title ${colors.text}`}>
              {detectedTool?.title || 'Tool'}
            </h1>
            <p className={`${colors.textSecondary} max-w-2xl leading-relaxed whitespace-pre-line`}>
              {detectedTool?.description || 'Strategic intelligence tool'}
            </p>
            </>)}
            {/* ── Localized "Any language works" signal — only renders for non-English browsers ── */}
            {i18n.language !== 'en' && (
              <p
                data-print-hide
                lang={i18n.language}
                dir={i18n.language === 'ar' ? 'rtl' : 'ltr'}
                className={`text-xs ${colors.textMuted} italic flex items-center gap-1.5 pt-2`}
              >
                <span aria-hidden="true">🌐</span>
                <span>{t('any_language')}</span>
              </p>
            )}
          </header>

          {/* Bookmark hint + Theme Toggle (above card, right-aligned).
              No margin on this row itself any more — the 8px gap to <main>
              below it is now the wrapper div's own mb-2 (see above), not a
              cancelled grid gap on this descendant. Same reasoning as the
              2026-09-14 note on the locale-selector row. */}
          {!sv && <div data-print-hide className="flex items-center justify-between flex-wrap mt-4 gap-2 relative">
            <div className="flex gap-2">
            <button
              onClick={handleBookmarkHint}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg transition-all ${colors.toggleBg} ${colors.toggleText}`}
              aria-label="Bookmark this tool"
              title="Bookmark this tool"
            >
              <span className="text-base leading-none">🔖</span>
              <span className="text-xs font-medium">Bookmark</span>
            </button>
            {showBookmarkToast && (
              <div className={`absolute start-0 top-full mt-2 px-4 py-2.5 rounded-lg shadow-lg border text-sm font-medium whitespace-nowrap z-50 ${
                isDark ? 'bg-zinc-800 border-zinc-600 text-zinc-100' : 'bg-white border-stone-200 text-stone-800'
              }`}>
                Press <kbd className={`px-1.5 py-0.5 rounded text-xs font-bold border ${
                  isDark ? 'bg-zinc-700 border-zinc-500' : 'bg-stone-100 border-stone-300'
                }`}>{isMac ? '⌘' : 'Ctrl'}</kbd> + <kbd className={`px-1.5 py-0.5 rounded text-xs font-bold border ${
                  isDark ? 'bg-zinc-700 border-zinc-500' : 'bg-stone-100 border-stone-300'
                }`}>D</kbd> to bookmark this tool
              </div>
            )}
            {/* Light/dark switches from the site header (2026-09-27). */}
            </div>
            {actions.content && (
              <ActionBar content={actions.content} title={actions.title} shareUrl={actions.shareUrl} shareParts={actions.shareParts} />
            )}
          </div>}
        </div>

        {/* Main Content Area */}
        {/* mb-8 lg:mb-0: this is the one transition that always wanted the
            grid's full 32px (main → sidebar breathing room below lg). Now
            that the grid carries no base gap, that has to be explicit here
            instead of inherited — see the 2026-09-14 note above. */}
        <main data-print-main className={`lg:col-span-8 mb-8 lg:mb-0 ${sv ? 'rounded-b-[20px] border border-t-0 border-[var(--sc-line)] bg-[var(--sc-envelope)] px-5 sm:px-8 pb-6 sm:pb-8 print:bg-transparent print:border-0 print:p-0' : ''}`}>
          {HEALTH_NOTICE_TOOLS.has(detectedTool?.id) && (
            <p data-print-hide className={`mb-4 text-sm leading-relaxed ${sv ? 'text-[var(--sc-text)]' : colors.textSecondary}`}>
              <span aria-hidden="true">ⓘ</span> {t('health_ai_notice')}
            </p>
          )}
          {sv ? (
            /* PROTOTYPE: no outer card — the tool draws its own form and answer cards. */
            <section data-print-section className="scroll-mt-24"><SectionGroup>{children}</SectionGroup></section>
          ) : (
          <section data-print-section className={`scroll-mt-24 border ${colors.border} rounded-2xl shadow-sm overflow-hidden transition-colors duration-200`} style={{
              // One flat card. The tool's color is a pale band the tool's own
              // intro draws across the card's top (see DoctorVisitPrep's
              // header). Same section > div structure, so printStyles' frame
              // rules (which zero this div's margin/padding) still apply.
              background: isDark ? '#27272a' : '#ffffff',
            }}>
            <div className={`${colors.surface} p-4 sm:p-6 lg:p-8`}>
              {children}
            </div>
          </section>
          )}
          {/* A visit through a partner's page: how to reach a person there (partner perk, 2026-11-27). */}
          <PartnerContacts isDark={isDark} />
          {/* "Was this helpful?" — highest-signal validation instrument, on every
              tool page (not printed). Central here so all tools inherit it. */}
          <div data-print-hide className="max-w-2xl mx-auto px-4">
            <FeedbackTap tool={detectedTool?.id || tool || toolId || 'unknown'} scheme={Boolean(sv)} />
          </div>
          {/* "Before You Go" on paper. The sidebar never prints, but this one
              caveat is the part a person needs AFTER they walk away with the
              handout — it's about acting on the result (hours, prices,
              bookings), not about the tool. The rest of the sidebar explains
              DeftBrain, which is not what a handout is for. */}
          {guide.beforeYouGo && (
            <div data-print-show style={{display:'none',marginTop:'16px',paddingTop:'10px',borderTop:'1px solid #e5e7eb',breakInside:'avoid'}}>
              <div style={{fontSize:'11px',fontWeight:'bold',letterSpacing:'0.05em',textTransform:'uppercase',color:'#047857',marginBottom:'4px'}}>✓ Before You Go</div>
              <div style={{fontSize:'13px',color:'#374151',lineHeight:'1.5'}}>{guide.beforeYouGo}</div>
            </div>
          )}
          {/* Print-only footer */}
          {/* The brandmark closes every printout too: small brain + "Generated by
              DeftBrain · deftbrain.com" (owner, 2026-10-25). Fixed string. */}
          <div data-print-show style={{display:'none'}} dangerouslySetInnerHTML={{ __html: PRINT_FOOTER_BRAND }} />
          {partner && <div data-print-show style={{display:'none',textAlign:'center',fontSize:'12px',color:'#57534e',marginTop:'4px'}}>{t('partner_provided_by', { name: partner.name })}</div>}
        </main>

        {/* Right Column: Ad Panel + Guide Sidebar */}
        {/* Below `lg` the whole aside stacks AFTER the form, as it always has. */}
        <aside data-print-hide className="lg:col-span-4 space-y-6 relative z-0">

          {/* ── Ad Panel Placeholder — commented out until ready to activate ── */}
          {/* <div className={`${colors.surfaceAlt} border ${colors.border} rounded-2xl overflow-hidden transition-colors duration-200`}>
            <div className="h-[200px] flex items-center justify-center">
              <span className={`text-[10px] font-mono uppercase tracking-widest ${colors.textMuted}`}>
                reserved
              </span>
            </div>
          </div> */}

          {/* ── Guide Sidebar ── */}
          <div className={`${sv ? 'bg-[var(--nut-bg)] border-[var(--nut-line)]' : `${colors.surfaceAlt} ${colors.border}`} border rounded-2xl p-6 sticky top-44 max-h-[calc(100vh-12rem)] overflow-y-auto transition-colors duration-200`}>
            
            {/* Header */}
            {/* ── In a Nutshell ────────────────────────────────────────────
                Now the sidebar's main content, not a disclosure. It used to be
                collapsed while ~380 words of documentation sat open beneath it,
                which is backwards: these four lines are the orientation, and the
                documentation is the optional part. So the nutshell is always
                open and everything else moved into "How <tool> works" at the
                bottom.

                Optional: tools with no primer skip this entirely. */}
            {tool?.primer && (
              <div className={sv ? '-mt-1 mb-6' : `-mt-2 mb-6 border-s-2 ${colors.accentBorder} ps-4`}>
                <div className={sv ? 'text-sm font-semibold text-[var(--nut-head)]' : `text-xs font-bold ${colors.accent} uppercase tracking-wide`}>
                  In a Nutshell
                </div>
                <dl className="space-y-2.5 mt-3">
                  {[['When', tool.primer.when], ['You give', tool.primer.give],
                    ['You get', tool.primer.get], ['The edge', tool.primer.edge]]
                    .filter(([, v]) => v).map(([label, value]) => (
                    <div key={label}>
                      <dt className={`text-xs font-extrabold ${sv ? 'text-[var(--nut-head)]' : colors.accent} uppercase tracking-wide mb-0.5`}>{label}</dt>
                      <dd className={`text-sm ${sv ? 'text-[var(--nut-text)]' : colors.textSecondary} leading-relaxed`}>{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {/* ── Good to Know ──────────────────────────────────────────
                Collapsed. These answer "does it handle my situation?", which is
                a question you only have once you have one — so it waits to be
                asked rather than sitting open above the form. */}
            {guide.tips && guide.tips.length > 0 && (
              <details className="group mb-6">
                <summary className="cursor-pointer py-2 -my-2 list-none [&::-webkit-details-marker]:hidden">
                  <div className={`text-xs font-bold ${sv ? 'text-[var(--nut-head)]' : isDark ? 'text-yellow-400' : 'text-yellow-700'} uppercase tracking-wide flex items-center gap-2`}>
                    Good to Know
                    <Caret groupOpen className="ms-auto" />
                  </div>
                </summary>
                <ul className="space-y-2 mt-3">
                  {guide.tips.map((tip, index) => (
                    <li key={index} className="flex gap-2">
                      <span className={`${sv ? 'text-[var(--nut-label)]' : isDark ? 'text-yellow-400' : 'text-yellow-700'} mt-1 flex-shrink-0`}>•</span>
                      <span className={`text-sm ${sv ? 'text-[var(--nut-text)]' : colors.textSecondary} leading-relaxed`}>
                        {tip}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {/* ── Before you go ────────────────────────────────────────────
                Optional, and deliberately so. The one caveat a person needs
                BEFORE acting on the output — for tools where acting means
                turning up somewhere or spending money. Most tools have nothing
                that belongs here and correctly render nothing; this is not a
                field to fill in for the sake of it. */}
            {guide.beforeYouGo && (
              <div className="mb-6">
                <h4 className={`text-xs font-bold ${sv ? 'text-[var(--nut-head)]' : isDark ? 'text-emerald-400' : 'text-emerald-700'} uppercase mb-3 tracking-wide flex items-center gap-2`}>
                  <span className="text-sm">✓</span>
                  Before You Go
                </h4>
                <p className={`text-sm ${sv ? 'text-[var(--nut-text)]' : colors.textSecondary} leading-relaxed`}>
                  {guide.beforeYouGo}
                </p>
              </div>
            )}

          </div>
        </aside>
      </div>
    </div>
  );
};

const ToolPageWrapper = ({ children, tool, toolId }) => (
  <ActionBarProvider>
    <ToolPageWrapperInner tool={tool} toolId={toolId}>
      {children}
    </ToolPageWrapperInner>
  </ActionBarProvider>
);

export default ToolPageWrapper;
