import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import SiteHeader from './SiteHeader';
import { usePartner } from '../hooks/usePartner';
import { PartnerChrome } from './PartnerPage';
import { isPlainClick } from './HomeIntro';
import { useTheme } from '../hooks/useTheme';
import { useDocumentHead } from '../hooks/useDocumentHead';
import { TOOL_COUNT_LABEL } from '../data/toolCount';
import { TOOL_FINDER_PAUSED } from '../data/toolFinderPaused';
import { CATEGORY_META } from '../data/categoryMeta';
import { buildSearchIndex, searchTools } from '../utils/toolSearch';
import Caret from './Caret';
import './AllToolsPage.css';

const LEGACY_MAP = {
  Academic:['Learning'], Communication:['Conversations'], 'Daily Life':['Home & Daily Life'],
  Health:['Health & Wellness'], 'Mind & Energy':['Health & Wellness'], Money:['Money'],
  Productivity:['Home & Daily Life'], Detour:['Ideas & Diversions'], Body:['Health & Wellness'], Life:['Home & Daily Life'],
  Lifestyle:['Home & Daily Life'], Finance:['Money'], 'Consumer Rights':['Money'],
  'Mental Health':['Health & Wellness'], 'Health & Wellness':['Health & Wellness'],
  'Neurodivergent Support':['Health & Wellness'], Social:['Relationships'], 'Social Skills':['Relationships'],
  Career:['Career and Business'], Strategic:['Decisions'], Goals:['Home & Daily Life'],
  'Focus & Productivity':['Health & Wellness'], 'Document Analysis':['Learning'],
  'Conflict Resolution':['Conversations'], 'Content Creation':['Conversations'], Work:['Career and Business'],
  Creative:['Ideas & Diversions'], Thinking:['Ideas & Diversions'], 'Brain Games':['Ideas & Diversions'],
  wellness:['Health & Wellness'], Intercourse:['Conversations'], 'Read the Room':['Relationships'],
};

function categoriesFor(tool) {
  if (Array.isArray(tool.categories) && tool.categories.length) return tool.categories;
  if (tool.category) return LEGACY_MAP[tool.category] || [tool.category];
  return [];
}

// Back from a guide lands where the visitor left (2026-10-05): the page saves
// how many category guides were loaded when the visitor leaves it, and
// restores that on a Back/Forward arrival to the same URL, so the page is tall
// enough for RouteFocus to put the scroll position back. sessionStorage only;
// a failed read or write just means no restore. Only right after the page
// loads: the navigation type below stays 'back_forward' for the life of the
// document, so a later client-side Back would otherwise reuse a stale view.
const VIEW_KEY = 'deft:tools-view';
function savedView() {
  if (performance.now() > 10000) return null;
  try {
    const nav = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || {};
    if (nav.type !== 'back_forward') return null;
    const v = JSON.parse(sessionStorage.getItem(VIEW_KEY) || 'null');
    if (!v || v.url !== window.location.pathname + window.location.search) return null;
    if (Date.now() - v.at > 60 * 60 * 1000) return null;
    return v;
  } catch (_) { return null; }
}

function alpha(a, b) {
  const strip = s => String(s || '').replace(/^The\s+/i, '');
  return strip(a.title).localeCompare(strip(b.title));
}

function ToolCard({ tool }) {
  const [imageFailed, setImageFailed] = useState(false);
  return (
    <Link to={`/${tool.id}`} className="at-card">
      <div className="at-card-image-wrap">
        {!imageFailed ? (
          <img
            src={`/scramble/${tool.id}.webp`}
            alt=""
            className="at-card-image"
            loading="lazy"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <div className="at-card-fallback" aria-hidden="true"><span>{tool.icon || '✦'}</span></div>
        )}
      </div>
      <div className="at-card-copy">
        <div className="at-card-title-row">
          <h2>{tool.title}</h2><span className="at-arrow" aria-hidden="true">→</span>
        </div>
        <p>{tool.tagline || tool.description}</p>
      </div>
    </Link>
  );
}

// ?category= carries the category's slug (home-daily-life), not its display
// name. Old shared links used the name ("Home & Daily Life"), so both resolve.
const categoryFromParam = v => (v && CATEGORY_META.find(c => c.slug === v || c.name === v)?.name) || 'All';
const categorySlug = name => CATEGORY_META.find(c => c.name === name)?.slug || name;

export default function AllToolsPage({ allTools = [] }) {
  const partner = usePartner();
  const [params, setParams] = useSearchParams();
  const initialQ = params.get('q') || '';
  const initialCategory = categoryFromParam(params.get('category'));
  const [query, setQuery] = useState(initialQ);
  const [category, setCategory] = useState(initialCategory);
  // Matches the homepage's persistent nav search exactly (narrow-then-
  // expand on focus/content) — owner asked for the same box, same
  // location, same action, not just a similar-looking one.


  const restoreRef = useRef(savedView());

  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [finderText, setFinderText] = useState('');
  const submitFinder = (e) => {
    e.preventDefault();
    const text = finderText.trim();
    if (!text) return;
    if (TOOL_FINDER_PAUSED) {
      // Tool Finder switched off: fall back to searching this page.
      setQuery(text);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      syncUrl(text, 'All');
      return;
    }
    navigate(`/ToolFinder?q=${encodeURIComponent(text)}`);
  };
  // Same head as scripts/prerender.js STATIC_PAGES.tools — keep in sync. This
  // page used to set none, so it kept the homepage's title after navigation.
  useDocumentHead({
    title: 'Free Online Tools for Money, Work, Health & Home',
    description: `Browse ${TOOL_COUNT_LABEL} free tools by topic or A–Z: check a bill, prepare for a doctor visit, spot a fake review, fix a bike. One line on each, no sign-up.`,
    canonicalPath: '/tools',
  });
  // The sand page color reaches the body (and overscroll) through a class;
  // src/styles/index.css gives it its light and dark values.
  useEffect(() => {
    document.body.classList.add('db-sand-page');
    return () => { document.body.classList.remove('db-sand-page'); };
  }, []);


  // query/category were only ever read from the URL once, via the useState
  // initializers above — a category chip or the search box updates the URL
  // (syncUrl below), but nothing updated local state back FROM the URL, so
  // the browser's Back/Forward buttons (or an external link to a different
  // /tools?category=… while this page is already mounted, same route so
  // React Router won't remount it) left the visible filter stuck on
  // whatever it was when the page first loaded. Re-sync local state
  // whenever the URL's own params change.
  useEffect(() => {
    setQuery(params.get('q') || '');
    setCategory(categoryFromParam(params.get('category')));
  }, [params]);

  const categoryCounts = useMemo(() => {
    const counts = {};
    allTools.forEach(tool => categoriesFor(tool).forEach(cat => { counts[cat] = (counts[cat] || 0) + 1; }));
    return counts;
  }, [allTools]);

  // Shared relevance search (src/utils/toolSearch.js) — same matcher as the
  // home page search, so the two can't disagree about what "boss" finds.
  const searchIndex = useMemo(() => buildSearchIndex(allTools, categoriesFor), [allTools]);

  const visible = useMemo(() => {
    const base = query.trim() ? searchTools(searchIndex, query) : allTools;
    let list = base.map(tool => ({ ...tool, _categories: categoriesFor(tool) }));
    if (category !== 'All') list = list.filter(tool => tool._categories.includes(category));

    // A search lists best matches first; otherwise A–Z, the one order a
    // visitor needs no explanation for. The category chips above do the
    // browsing by topic (a topic-grouped sort with no visible groups,
    // labelled "For me", was removed 2026-10-02 as confusing).
    if (query.trim()) return list;
    return list.sort(alpha);
  }, [allTools, searchIndex, category, query]);

  // A category's guides, under its tools (2026-10-05), so one subject has
  // one place. Built by scripts/lib/guideShelves.js into
  // public/search/guide-shelves.json; fetched the first time a category is
  // shown. Missing or failed, the section is simply not drawn. The first few
  // show; "Load more" adds a dozen at a time and "Show all" opens the rest
  // (owner: no second page to visit for more). Same behavior as the static
  // pages' scripts/lib/guideListHtml.js.
  const GUIDES_FIRST = 6;
  const GUIDES_STEP = 12;
  const [guideShelves, setGuideShelves] = useState(null);
  const [guidesShown, setGuidesShown] = useState(() => (restoreRef.current && restoreRef.current.shown) || GUIDES_FIRST);
  const wantGuides = category !== 'All' && !query.trim();
  useEffect(() => {
    if (!wantGuides || guideShelves) return undefined;
    let live = true;
    fetch('/search/guide-shelves.json')
      .then(r => (r.ok ? r.json() : {}))
      .then(data => { if (live) setGuideShelves(data); })
      .catch(() => { if (live) setGuideShelves({}); });
    return () => { live = false; };
  }, [wantGuides, guideShelves]);
  // A new category starts at the first few guides — but not on the first
  // render, when a restored view may have set more.
  const lastCategoryRef = useRef(category);
  useEffect(() => {
    if (lastCategoryRef.current === category) return;
    lastCategoryRef.current = category;
    setGuidesShown(GUIDES_FIRST);
  }, [category]);
  // Save the view on the way out; restore the scroll once the page is drawn
  // (after the category's guides have arrived, when there are any).
  const shownRef = useRef(guidesShown);
  shownRef.current = guidesShown;
  useEffect(() => {
    const save = () => {
      try {
        sessionStorage.setItem(VIEW_KEY, JSON.stringify({
          url: window.location.pathname + window.location.search,
          y: window.scrollY, shown: shownRef.current, at: Date.now(),
        }));
      } catch (_) { /* no restore, nothing else */ }
    };
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, []);
  const guideShelf = wantGuides && guideShelves ? guideShelves[category] : null;

  const syncUrl = (nextQ, nextCategory) => {
    const next = {};
    if (nextQ.trim()) next.q = nextQ.trim();
    if (nextCategory !== 'All') next.category = categorySlug(nextCategory);
    setParams(next, { replace: true });
  };

  const chooseCategory = next => { setCategory(next); syncUrl(query, next); };

  return (
    <main className="at-page">
      {/* The shared site header (SiteHeader.js, 2026-10-04). Categories
          scrolls to this page's own category picker below. */}
      {partner ? <PartnerChrome partner={partner} /> : (
      <SiteHeader
        isDark={isDark}
        onToggleTheme={toggleTheme}
        showCurrency={false}
        current="/tools"
        onCategories={() => document.getElementById('categories')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
      />
      )}

      <section className="at-hero at-shell">
        {/* The search box moved to the site header (2026-10-23); its "All
            matching tools" link still opens /tools?q=…, which filters below. */}
        <h1>DeftBrain Toolbox</h1>
        {/* Styled like the homepage's own intro line ("DeftBrain is a
            collection of...") — same size/weight/color/max-width — not
            the page's pre-existing --muted lede treatment. */}
        <p className="at-lede">“There’s probably a tool for that!”</p>
        {/* Owner 2026-11-29: one link; the PDFs (regular and large print) stay in partner kits and on /all-tools. */}
        <p className="at-pdf"><a href="/all-tools">Tool List</a></p>
      </section>

      <div id="categories" className="at-controls-sticky">
        <div className="at-shell at-controls">
          <div className="at-category-row" aria-label="Filter tools by category">
            {/* Every category as a chip, wrapping onto two rows — no More
                menu (owner, 2026-10-04): the home page's category buttons land
                here filtered, and the chosen one has to be visible. */}
            {/* Real links to each category page (/tools/{slug}) for crawlers
                and new tabs; a plain click filters this page instead. */}
            <a href="/tools" className={`at-chip at-chip-all ${category === 'All' ? 'is-active' : ''}`} aria-current={category === 'All' ? 'true' : undefined}
              onClick={e => { if (!isPlainClick(e)) return; e.preventDefault(); chooseCategory('All'); }}>All Tools</a>
            {CATEGORY_META.map(cat => categoryCounts[cat.name] ? (
              <a key={cat.name} href={`/tools/${cat.slug}`} className={`at-chip ${category === cat.name ? 'is-active' : ''}`} aria-current={category === cat.name ? 'true' : undefined}
                onClick={e => { if (!isPlainClick(e)) return; e.preventDefault(); chooseCategory(cat.name); }}>
                <span className="at-chip-icon" aria-hidden="true">{cat.emoji}</span>
                {cat.name}
              </a>
            ) : null)}
          </div>
        </div>
      </div>

      <section className="at-shell at-results">
        <div className="at-results-heading">
          <div>
            {!query.trim() && <h2>{category === 'All' ? 'All Tools' : category}</h2>}
            {(query.trim() || category !== 'All') && <p>{query.trim() ? `${visible.length} possible match${visible.length === 1 ? '' : 'es'} for “${query.trim()}”` : `${visible.length} tool${visible.length === 1 ? '' : 's'}`}</p>}
          </div>
          {(query || category !== 'All') && <button className="at-reset" onClick={() => { setQuery(''); chooseCategory('All'); }}>Clear filters</button>}
        </div>

        {visible.length ? (
          <div className="at-grid">{visible.map(tool => <ToolCard key={tool.id} tool={tool} />)}</div>
        ) : (
          <div className="at-empty"><div>⌕</div><h2>No close match yet.</h2><p>Try describing the situation in different words, or browse the categories above.</p></div>
        )}

        {guideShelf && guideShelf.guides.length > 0 && (
          <div className="at-guides">
            <div className="at-results-heading"><h2>Guides: {category}</h2></div>
            <ul className="at-guide-list">
              {guideShelf.guides.slice(0, guidesShown).map(g => <li key={g.href}><a href={g.href}>{g.title}</a></li>)}
            </ul>
            {guideShelf.guides.length > GUIDES_FIRST && (
              <div className="at-guide-controls">
                {guidesShown < guideShelf.guides.length ? (
                  <>
                    <button type="button" className="at-guide-toggle" onClick={() => setGuidesShown(n => n + GUIDES_STEP)}>Load more <Caret open={false} /></button>
                    <button type="button" className="at-guide-all" onClick={() => setGuidesShown(guideShelf.guides.length)}>Show all</button>
                  </>
                ) : (
                  <button type="button" className="at-guide-toggle" onClick={() => setGuidesShown(GUIDES_FIRST)}>Show fewer <Caret open /></button>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Tool Finder (renamed 2026-10-04, owner: was "Still looking? /
          Didn't find what you needed?", which sat right above the site-wide
          ideas box asking the same thing). What's typed here goes to the Tool
          Finder tool (/ToolFinder?q=), which reads a description and suggests
          tools, rather than re-filtering the page the visitor just searched. */}
      <section className="at-shell at-last-call">
        <div>
          <h2>Tool Finder</h2>
          <p>Describe what’s going on in your own words. Tool Finder will suggest the tools that fit.</p>
        </div>
        <form onSubmit={submitFinder} className="at-bottom-search">
          <input value={finderText} onChange={e => setFinderText(e.target.value)} placeholder="Describe a situation…" aria-label="Describe a situation" />
          <button type="submit">Find tools</button>
        </form>
      </section>
    </main>
  );
}
