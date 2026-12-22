#!/usr/bin/env node
// ============================================================
// scripts/build-guides.js
// ============================================================
// Generates guide HTML from spec files.
//
// Usage:
//   node scripts/build-guides.js                 # rebuild all categories
//   node scripts/build-guides.js workplace       # rebuild one category
//
// Spec files live at:   guide-specs/{category}/{slug}.js
// Generated HTML goes:  public/guides/{category}/{slug}.html
//
// Related-grids are auto-populated from sibling specs in the
// same category — no manual sync needed. Add a new spec file,
// run this script, every sibling's related-grid updates.
//
// Integrates with package.json:
//   "prebuild": "node scripts/build-guides.js
//                 && node scripts/generate-og-images.js"
// ============================================================

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { getFooterHTML, getToolList, toolName, getSiteHeaderHTML } = require('../src/seo/chrome');
const { authorJsonLd, bylineHTML } = require('../src/seo/author');
const { GA_SNIPPET } = require('./lib/gaSnippet');
const { THEME_SNIPPET } = require('./lib/themeSnippet');
const { recordPageRevisit } = require('../src/utils/returnVisit');
const { linksToHtml, stripLinks } = require('../src/utils/inlineLinks');
// A guide's label and breadcrumb name its main tool category and link to that
// hub (2026-10-24); its own URL keeps its folder.
const { categoriesForGuide, hubSlugFor } = require('./lib/guideCategories');
const BY_STATE = require('../src/data/byStatePages.json').pages;

const LIVE_TOOL_IDS = new Set(getToolList().map(t => t.id));

// ── Guides keep-list (SEO concentration, 2026-07) ──
// Mirrors the tools policy in prerender.js: every guide keeps a real, standalone
// page that is FULLY LIVE FOR USERS, and the 440 outside the keep-list carry
// <meta name="robots" content="noindex"> so Google sees a small, deliberate
// footprint instead of 552 template siblings. Scoped to googlebot (2026-08-02)
// so Bing and the AI crawlers keep them. Previously those 440 URLs 301'd
// to a condensed summary anchored on the category hub — which meant a link
// labelled as a guide did not lead to the guide. Missing file = hard fail
// rather than silently indexing all 552.
const GUIDES_KEEP_LIST = (() => {
  const p = path.join(__dirname, '..', 'guides', 'keep-list.json');
  const data = JSON.parse(fs.readFileSync(p, 'utf8'));
  const set = new Set();
  for (const [cat, slugs] of Object.entries(data.keep)) slugs.forEach(sl => set.add(`${cat}/${sl}`));
  if (!set.size) throw new Error('guides/keep-list.json parsed to an empty set');
  return set;
})();

const ROOT          = path.join(__dirname, '..');
const SPECS_DIR     = path.join(ROOT, 'guides');
const GUIDES_OUT    = path.join(ROOT, 'public', 'guides');
const AUDIT_SCRIPT  = path.join(ROOT, 'audit_guides.py');

// ── Helpers ───────────────────────────────────────────────

function esc(s) {
  return String(s)
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;')
    .replace(/'/g,  '&#39;');
}

// JSON-LD-safe stringify: JSON.stringify does NOT escape "<", so a spec field
// containing "</script>" would break out of the <script type=ld+json> element.
// Escape "<" to its \u003c form (matches scripts/prerender.js).
function jsonLd(v) {
  return JSON.stringify(v).replace(/</g, '\\u003c');
}

function formatDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const months = [
    'January','February','March','April','May','June',
    'July','August','September','October','November','December'
  ];
  return `${months[m-1]} ${d}, ${y}`;
}

// ── Validation ────────────────────────────────────────────
// Aggressive early validation → clearer errors than a bad template later.

function validate(spec, source) {
  const required = [
    'slug','category','categoryLabel',
    'title','shortTitle','navTitle',
    'description','deck',
    'published','modified',
    'ledes','steps','cta',
  ];
  for (const f of required) {
    if (spec[f] === undefined) {
      throw new Error(`${source}: missing required field '${f}'`);
    }
  }
  if (!/^[a-z0-9-]+$/.test(spec.slug))     throw new Error(`${source}: slug must be lowercase kebab-case`);
  if (!/^[a-z0-9-]+$/.test(spec.category)) throw new Error(`${source}: category must be lowercase kebab-case`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(spec.published)) throw new Error(`${source}: published must be YYYY-MM-DD`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(spec.modified))  throw new Error(`${source}: modified must be YYYY-MM-DD`);
  // answerTable.asOf (optional): the date the table's figures were last
  // checked, shown as a caption so readers can judge how current it is.
  if (spec.answerTable && spec.answerTable.asOf !== undefined &&
      !/^\d{4}-\d{2}-\d{2}$/.test(spec.answerTable.asOf)) {
    throw new Error(`${source}: answerTable.asOf must be YYYY-MM-DD`);
  }
  if (!Array.isArray(spec.ledes) || spec.ledes.length < 1) {
    throw new Error(`${source}: must have ≥1 lede paragraph`);
  }
  if (!Array.isArray(spec.steps) || spec.steps.length !== 5) {
    throw new Error(`${source}: must have exactly 5 steps`);
  }
  spec.steps.forEach((s, i) => {
    if (!s.name || !s.body) throw new Error(`${source}: step ${i+1} missing name or body`);
  });
  if (spec.callout) {
    const { afterStep, scriptedLine, explanation } = spec.callout;
    if (typeof afterStep !== 'number' || afterStep < 1 || afterStep > 4) {
      throw new Error(`${source}: callout.afterStep must be 1-4`);
    }
    if (!scriptedLine || !explanation) {
      throw new Error(`${source}: callout missing scriptedLine or explanation`);
    }
  }
  const { toolId, headline, body, features, glyph } = spec.cta;
  if (!toolId || !/^[A-Z][A-Za-z0-9]+$/.test(toolId)) {
    throw new Error(`${source}: cta.toolId must be PascalCase (got '${toolId}')`);
  }
  // A guide's tool must still exist under that id (2026-10-03). Renames and
  // deletions left 44 guides linking to old ids — 39 through a redirect hop,
  // 5 to a 404 — with nothing to notice, because the guide still built.
  if (!LIVE_TOOL_IDS.has(toolId)) {
    throw new Error(`${source}: cta.toolId '${toolId}' is not a live tool in src/data/tools.js — renamed or deleted? Point the guide at the current tool (see audit/RENAMES.md).`);
  }
  // The button's name comes from the catalog, and cta.body writes it as {tool}
  // (2026-12-22): names typed into guides outlived four renames.
  if (spec.cta.toolName) {
    throw new Error(`${source}: remove cta.toolName — the name comes from src/data/tools.js; write {tool} in cta.body`);
  }
  if (!headline || !body || !glyph) {
    throw new Error(`${source}: cta missing required subfield`);
  }
  if (!Array.isArray(features) || features.length < 3 || features.length > 6) {
    throw new Error(`${source}: cta.features must be 3-6 items`);
  }
}

// ── Render ────────────────────────────────────────────────

const TITLE_SUFFIX  = ' | DeftBrain'; // 12 chars
const MAX_TITLE_LEN = 70;

// JSON.stringify is not safe inside a <script> block: it leaves "</script>"
// intact, which would terminate the element early. Escaping "<" to \u003c is
// still valid JSON and renders identically.
const jsLit = (v) => JSON.stringify(v).replace(/</g, '\\u003c');

// The category eyebrow is a LINK, not a label. Until 2026-08-08 the hub was
// named here in BreadcrumbList schema and rendered as plain text, so all 552
// articles pointed structured data at their hub and not one actual <a href>.
// Every hub had exactly ONE inbound internal link site-wide — from /guides —
// while absorbing 381 consolidation redirects: the redirects told Google these
// pages mattered and the link graph said they did not. Same word, now carrying
// the link it always implied. Do not turn it back into a <span>.
function renderGuide(spec, siblings) {
  const mainCat = categoriesForGuide(spec)[0];
  const hubSlug = hubSlugFor(mainCat);
  // canonicalOverride: for a guide that exists at two URLs (same slug filed in
  // two categories) the twin points its canonical at the primary — Google
  // consolidates instead of seeing duplicate content.
  const canonical = spec.canonicalOverride || `https://deftbrain.com/guides/${spec.category}/${spec.slug}`;
  const ogImage   = `https://deftbrain.com/og/guides/${spec.slug}.png`;
  // Allow titleHtml for <em> styling in h1; fall back to plain escaped title.
  const h1Html    = spec.titleHtml || esc(spec.title);
  // <title> tag: use shortTitle if full title + suffix would exceed 70 chars.
  // og:title keeps the full title — social cards have no length constraint.
  // searchTitle (2026-11-18), when set, is the search-result title as written
  // ("Keyword | Benefit"); it is deliberately allowed past MAX_TITLE_LEN.
  const metaTitle = spec.searchTitle ? spec.searchTitle + TITLE_SUFFIX
    : (spec.title.length + TITLE_SUFFIX.length) > MAX_TITLE_LEN
    ? spec.shortTitle + TITLE_SUFFIX
    : spec.title + TITLE_SUFFIX;

  // JSON-LD steps — JSON.stringify handles quote/unicode escaping correctly
  const stepsJsonLd = spec.steps
    .map(s => `      {"@type":"HowToStep","name":${jsonLd(s.name)},"text":${jsonLd(stripLinks(s.body).replace(/\*\*(.+?)\*\*/g, '$1'))}}`)
    .join(',\n');

  // Body: steps with optional callout inserted after step N
  // Inline links in step bodies and ledes: [label](/path) for site pages,
  // [label](https://...) for outside sites (new tab, rel="noopener"). Parsed
  // by src/utils/inlineLinks.js, shared with the tool pages; every segment is
  // escaped, so nothing else becomes markup. stripLinks gives the plain text
  // for JSON-LD and meta.
  const rich = (t) => linksToHtml(t, esc);
  // Authored step text may contain paragraphs and simple Markdown tables.
  // Escape every cell through rich(); raw HTML remains plain text.
  // **text** in a step body is bold.
  const stepBody = (body) => body.split(/\n\s*\n/).map(part => {
    const lines = part.trim().split('\n');
    const cells = line => line.trim().slice(1, -1).split('|').map(cell => cell.trim());
    if (lines.length >= 3 && lines.every(line => /^\|.*\|$/.test(line.trim())) &&
        cells(lines[1]).every(cell => /^:?-{3,}:?$/.test(cell))) {
      const head = cells(lines[0]);
      const rows = lines.slice(2).map(cells);
      if (rows.every(row => row.length === head.length) && cells(lines[1]).length === head.length) {
        return `<table class="answer-table"><thead><tr>${head.map(cell => `<th scope="col">${rich(cell)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${rich(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      }
    }
    return `<p>${rich(part).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')}</p>`;
  }).join('\n');
  const stepsHtml = spec.steps.map((s, i) => {
    // Optional per-step artwork. Raw SVG, NOT escaped — these strings are
    // authored in the spec files, which are ours; nothing here comes from a
    // visitor. Kept generic (any guide may illustrate a step) rather than
    // teaching this shared builder about one tool's symbol catalogue.
    const art = s.art
      ? `\n          <figure class="step-art" role="img" aria-label="${esc(s.artLabel || s.name)}">${s.art}${
          s.artCaption ? `<figcaption>${esc(s.artCaption)}</figcaption>` : ''}</figure>`
      : '';
    let block = `      <div class="step">
        <div class="step-num">${i+1}</div>
        <div class="step-body">
          <h2>${esc(s.name)}</h2>${art}
          ${stepBody(s.body)}
        </div>
      </div>`;
    if (spec.callout && spec.callout.afterStep === i+1) {
      block += `\n      <div class="callout">
        <div class="callout-label">What to say</div>
        <p class="say">&quot;${esc(spec.callout.scriptedLine)}&quot;</p>
        <p class="callout-note">${esc(spec.callout.explanation)}</p>
      </div>`;
    }
    return block;
  }).join('\n');

  // Ledes may contain <br/> for intra-paragraph breaks. Escape everything
  // (XSS-safe), then re-permit ONLY the <br> tag — nothing else survives.
  const escLede = (p) => rich(p).replace(/&lt;br\s*\/?&gt;/gi, '<br/>');
  // Phone numbers in the table: tap to call, and never split across lines.
  const telLinks = (html) => html.replace(/(?<![\w\/-])\d{3}-\d{3}-\d{4}\b(?![^<]*>)/g, n => `<a class="tel" href="tel:+1${n.replace(/-/g, '')}">${n}</a>`);
  // Optional short answer right under the deck: a numbered list or a small
  // table, for the reader who wants the answer first (and for search
  // snippets, which lift exactly this). Plain text cells, escaped.
  const answerHtml = (spec.answerList && spec.answerList.length
    ? `      <ol class="answer-list">\n${spec.answerList.map(x => `        <li>${esc(x)}</li>`).join('\n')}\n      </ol>\n`
    : '') + (spec.answerTable && spec.answerTable.rows
    ? `      <table class="answer-table">\n${spec.answerTable.asOf ? `        <caption>Current as of ${formatDate(spec.answerTable.asOf)}</caption>\n` : ''}        <thead><tr>${spec.answerTable.head.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>\n        <tbody>\n${spec.answerTable.rows.map(r => `          <tr>${r.map(c => `<td>${telLinks(rich(c))}</td>`).join('')}</tr>`).join('\n')}\n        </tbody>\n      </table>\n`
    : '');
  // Sources (2026-10-08, GEO pass): where a guide states a rule, a deadline or
  // a medical fact, the page names the primary source it relies on — the
  // thing an answer engine looks for before citing a page. Optional; only
  // real, checked URLs belong here.
  const sourcesHtml = Array.isArray(spec.sources) && spec.sources.length
    ? `      <div class="guide-sources">\n        <p class="guide-sources-label">Sources</p>\n        <ul>\n${spec.sources.map(x => `          <li><a href="${esc(x.url)}" rel="noopener" target="_blank">${esc(x.label)}</a></li>`).join('\n')}\n        </ul>\n      </div>\n`
    : '';
  // By-state guides link to each other and to the full list (byStatePages.json).
  const selfKey = `${spec.category}/${spec.slug}`;
  const byStateHtml = BY_STATE.some(p => p.guide === selfKey)
    ? `\n      <p class="related-pillar">More by state: ${BY_STATE.filter(p => p.guide !== selfKey).map(p => `<a href="/guides/${p.guide}">${esc(p.label)}</a>`).join(' · ')} · <a href="/guides/by-state">Full list &rarr;</a></p>`
    : '';
  const ledesHtml = spec.ledes
    .map(p => `      <p class="lede">${escLede(p)}</p>`)
    .join('\n');

  const featuresHtml = spec.cta.features
    .map(f => `          <span class="cta-feature">${esc(f)}</span>`)
    .join('\n');

  // Related-grid: every sibling except self, in spec-file declaration order
  // ── Related guides: capped and chosen, not "everything in the folder" ──
  // This was uncapped, so a guide rendered every sibling in its category — 92
  // cards on a conversations guide, 33,018 related-card links sitewide. Nobody
  // reads 92 cards, and on the big categories it was most of the page's markup.
  //
  // Selection is deterministic (no Math.random — the build must be
  // reproducible): 4 by relatedness, then 1 rotating pick so link coverage
  // spreads across the category instead of the same few guides absorbing every
  // link. Guides sharing a cta.toolId are genuinely about the same problem, so
  // that outranks wording overlap.
  const RELATED_MAX = 5;
  const STOP = new Set(['the','and','for','with','you','your','that','this','from','when','what','how','why','are','not','but','all','can','into','than','then','they','their','have','has','was','were','will','who','whom','its','out','get','got','one','two','a','an','of','to','in','on','is','it','be','do','if','or','at','as','my','me']);
  const bagOf = (g) => new Set(
    `${g.title} ${g.description || ''}`.toLowerCase().match(/[a-z']{3,}/g)?.filter(w => !STOP.has(w)) || []
  );
  const selfBag = bagOf(spec);
  const pool = siblings.filter(s => s.slug !== spec.slug);
  const scored = pool.map(s => {
    const b = bagOf(s);
    let overlap = 0;
    b.forEach(w => { if (selfBag.has(w)) overlap++; });
    const sameTool = s.cta?.toolId && spec.cta?.toolId && s.cta.toolId === spec.cta.toolId;
    // Prefer guides that can rank (on the keep-list, so not noindexed): a link
    // to an indexable page passes value to a page that can use it (2026-10-05).
    const indexable = GUIDES_KEEP_LIST.has(`${s.category}/${s.slug}`);
    return { s, score: (sameTool ? 100 : 0) + (indexable ? 50 : 0) + overlap };
  // Tie-break on slug so the order never depends on directory-read order.
  }).sort((a, b) => b.score - a.score || a.s.slug.localeCompare(b.s.slug));

  const picked = scored.slice(0, RELATED_MAX - 1).map(x => x.s);
  // Rotating slot: walk the alphabetical pool from an offset derived from this
  // guide's own position, so every sibling eventually gets inbound links even
  // if it never scores well on wording.
  const alpha = [...pool].sort((a, b) => a.slug.localeCompare(b.slug));
  if (alpha.length) {
    const start = alpha.findIndex(x => x.slug > spec.slug);
    for (let i = 0; i < alpha.length; i++) {
      const cand = alpha[(Math.max(0, start) + i) % alpha.length];
      if (!picked.some(p => p.slug === cand.slug)) { picked.push(cand); break; }
    }
  }

  const relatedCards = picked
    .map(s => `        <a href="/guides/${s.category}/${s.slug}" class="related-card">
          <div class="rel-cat">${esc(categoriesForGuide(s)[0])}</div>
          <div class="rel-title">${esc(s.navTitle)}</div>
        </a>`)
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${GA_SNIPPET}
  ${THEME_SNIPPET}

  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">

  <title>${esc(metaTitle)}</title>
  <meta name="description" content="${esc(spec.description)}">
  ${GUIDES_KEEP_LIST.has(`${spec.category}/${spec.slug}`)
    ? '<meta name="robots" content="index, follow">'
    : '<meta name="googlebot" content="noindex">'}
  <link rel="canonical" href="${canonical}">

  <meta property="og:type"        content="article">
  <meta property="og:title"       content="${esc(spec.title)}">
  <meta property="og:description" content="${esc(spec.description)}">
  <meta property="og:url"         content="${canonical}">
  <meta property="og:site_name"   content="DeftBrain">
  <meta property="og:image"        content="${ogImage}">
  <meta property="og:image:width"  content="1200">
  <meta property="og:image:height" content="630">
  <meta property="article:published_time" content="${spec.published}">
  <meta property="article:modified_time"  content="${spec.modified}">
  <meta property="article:section"        content="${esc(mainCat)}">

  <meta name="twitter:card"        content="summary_large_image">
  <meta name="twitter:title"       content="${esc(metaTitle)}">
  <meta name="twitter:description" content="${esc(spec.description)}">
  <meta name="twitter:image"       content="${ogImage}">

  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "Article",
    "headline": ${jsonLd(spec.title)},
    "description": ${jsonLd(spec.description)},
    "datePublished": ${jsonLd(spec.published || spec.modified)},
    "dateModified": ${jsonLd(spec.modified || spec.published)},
    "author": ${authorJsonLd()},
    "publisher": {"@type":"Organization","name":"DeftBrain","url":"https://deftbrain.com"},
    "mainEntityOfPage": "https://deftbrain.com/guides/${spec.category}/${spec.slug}"${Array.isArray(spec.sources) && spec.sources.length ? `,
    "citation": [${spec.sources.map(x => jsonLd(x.url)).join(', ')}]` : ''}
  }
  </script>

  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "HowTo",
    "name": ${jsonLd(spec.title)},
    "description": ${jsonLd(spec.description)},
    "step": [
${stepsJsonLd}
    ]
  }
  </script>

  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      {"@type":"ListItem","position":1,"name":"DeftBrain","item":"https://deftbrain.com"},
      {"@type":"ListItem","position":2,"name":"Guides","item":"https://deftbrain.com/guides"},
      {"@type":"ListItem","position":3,"name":${jsonLd(mainCat)},"item":"https://deftbrain.com/guides/${hubSlug}"},
      {"@type":"ListItem","position":4,"name":${jsonLd(spec.shortTitle)}}
    ]
  }
  </script>

  <!-- Self-hosted fonts (no third-party request) — see public/fonts/ -->
  <link rel="stylesheet" href="/fonts/playfair-display/playfair-display.css">
  <link rel="stylesheet" href="/fonts/dm-sans/dm-sans.css">

  <link rel="stylesheet" href="/guides/guide.css">
</head>
<body>

  ${getSiteHeaderHTML()}



  <main>
    <div class="container">

      <!-- eyebrow: category name, linked to its hub (see note above renderGuide) -->
      <div class="eyebrow">
        <a class="tag" href="/guides/${hubSlug}">${esc(mainCat)}</a>
        <div class="eyebrow-rule"></div>
      </div>

      <h1>${h1Html}</h1>

      <p class="deck">${esc(spec.deck)}</p>
${answerHtml}
      <p class="meta-line">Updated ${formatDate(spec.modified)} · ${bylineHTML()}</p>

${ledesHtml}

      <div class="section-rule"><span>How to do it</span></div>

${stepsHtml}

${sourcesHtml}
      <div class="cta-block" data-glyph="${spec.cta.glyph}">
        <div class="cta-eyebrow">Try this DeftBrain tool — free</div>
        <p class="cta-headline">${rich(spec.cta.headline)}</p>
        <p>${esc(spec.cta.body.replace(/\{tool\}/g, () => toolName(spec.cta.toolId)))}</p>
        <div class="cta-features">
${featuresHtml}
        </div>
        <a href="/${spec.cta.toolId}" class="cta-btn">
          Open ${esc(toolName(spec.cta.toolId))} →
        </a>
        <span class="cta-subtext">No account required to get started.</span>
      </div>

      <!-- Cite / link block.
           Guides are the linkable asset — nobody links a form, people link an
           explainer they found useful — and the audience that would link is the
           audience that owns a site. Built on all 552 guides, not just the 112
           indexable ones, so the other 440 are ready the day indexing widens.
           Vanilla JS: guides are static HTML, no React on this page. -->
      <div class="cite-box">
        <p class="cite-title">Found this useful? Link to it.</p>
        <p class="cite-url" id="cite-url">${canonical}</p>
        <div class="cite-actions">
          <button type="button" class="cite-btn" data-copy="url">Copy link</button>
          <button type="button" class="cite-btn" data-copy="html">Copy HTML</button>
          <button type="button" class="cite-btn" data-copy="cite">Copy citation</button>
        </div>
        <p class="cite-note">Free to read, no account, no paywall — link away.</p>
      </div>
      <script>
        (function () {
          var URL_ = ${jsLit(canonical)};
          var TITLE = ${jsLit(spec.title)};
          var MOD = ${jsLit(formatDate(spec.modified))};
          var payload = {
            url: URL_,
            html: '<a href="' + URL_ + '">' + TITLE + '</a>',
            cite: TITLE + '. DeftBrain. Updated ' + MOD + '. ' + URL_
          };
          document.querySelectorAll('.cite-btn').forEach(function (b) {
            b.addEventListener('click', function () {
              var text = payload[b.getAttribute('data-copy')];
              var done = function () {
                var was = b.textContent; b.textContent = 'Copied'; b.classList.add('is-copied');
                setTimeout(function () { b.textContent = was; b.classList.remove('is-copied'); }, 1600);
              };
              if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(done, function () {});
              } else {
                // Older Safari / non-secure contexts have no async clipboard.
                var ta = document.createElement('textarea');
                ta.value = text; ta.setAttribute('readonly', '');
                ta.style.position = 'absolute'; ta.style.left = '-9999px';
                document.body.appendChild(ta); ta.select();
                try { document.execCommand('copy'); done(); } catch (e) {}
                document.body.removeChild(ta);
              }
            });
          });
        })();
      </script>

      <!-- Guide analytics beacon.
           Guides are STATIC HTML — src/utils/analytics.js only runs inside the
           React app, and there is no /guides route there, so until now 552
           pages emitted nothing at all. Two consequences: guide readership was
           entirely invisible, and sawGuide could never be set, which made
           "Guide → tool crossover" a stat that could only ever report 0.
           Mirrors analytics.js exactly — same endpoint, same payload shape,
           same operator opt-out, same privacy posture (no cookies, no
           identifier ever leaves the browser; the client reports only a
           boolean and a coarse recency bucket). -->
      <script>
        (function () {
          try {
            if (localStorage.getItem('db-operator') === '1') return;
          } catch (e) { /* storage blocked — still send, just without context */ }
          // Scripted browsers: twin of isAutomated() in src/utils/analytics.js.
          try {
            if (navigator.webdriver === true
              || (Array.isArray(navigator.languages) && navigator.languages.length === 0)
              || !window.screen || screen.width === 0 || screen.height === 0) return;
          } catch (e) {}
          var now = Date.now(), first = null, returning = false, bucket = 'new';
          var newSession = false, ref, lang;
          try {
            first = parseInt(localStorage.getItem('db-first-seen'), 10) || null;
            returning = !!first;
            if (!first) localStorage.setItem('db-first-seen', String(now));
            var days = first ? Math.floor((now - first) / 86400000) : 0;
            bucket = !returning ? 'new' : days <= 7 ? '1-7d' : days <= 30 ? '8-30d' : '30d+';
            if (!sessionStorage.getItem('db-sess')) {
              sessionStorage.setItem('db-sess', '1');
              if (returning) sessionStorage.setItem('db-returning', '1');
              newSession = true;
            }
            if (newSession) {
              sessionStorage.setItem('db-landing', location.pathname);
              var q = new URLSearchParams(location.search);
              ref = q.get('utm_source') || q.get('ref') || undefined;
              if (!ref && document.referrer && document.referrer.indexOf(location.hostname) === -1) {
                ref = new URL(document.referrer).hostname;
              }
              if (ref) sessionStorage.setItem('db-ref', ref);
            } else {
              ref = sessionStorage.getItem('db-ref') || undefined;
            }
            // This is the flag the crossover stat needs: set here so a tool run
            // later in the same session can report that a guide came first.
            sessionStorage.setItem('db-saw-guide', '1');
            lang = (navigator.language || '').slice(0, 5) || undefined;
          } catch (e) { /* private mode — send what we have */ }
          // Previous DeftBrain page, from the same-origin referrer (path only).
          // Twin of fromPath() in src/utils/analytics.js.
          var from;
          try {
            if (document.referrer) {
              var ru = new URL(document.referrer);
              if (ru.hostname === location.hostname && ru.pathname !== location.pathname) from = ru.pathname.slice(0, 160);
            }
          } catch (e) {}
          function sendMetric(payload) {
            var body = JSON.stringify(payload);
            try {
              if (navigator.sendBeacon && navigator.sendBeacon('/api/events', new Blob([body], { type: 'application/json' }))) return;
              fetch('/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true }).catch(function () {});
            } catch (e) { /* analytics must never interrupt navigation */ }
          }
          var guidePath = "/guides/${spec.category}/${spec.slug}";
          var revisited = (${recordPageRevisit.toString()})(guidePath);
          var toolLink = document.querySelector('.cta-block .cta-btn');
          if (toolLink) {
            var destination = new URL(toolLink.href, location.origin);
            destination.searchParams.set('from_guide', "/guides/${spec.category}/${spec.slug}");
            toolLink.href = destination.href;
            var trackToolClick = function () {
              var revisitClick;
              try {
                var clickKey = 'db-revisit-click:' + guidePath;
                if (sessionStorage.getItem('db-revisit:' + guidePath) === '1' && !sessionStorage.getItem(clickKey)) {
                  sessionStorage.setItem(clickKey, '1');
                  revisitClick = true;
                }
              } catch (e) {}
              sendMetric({
                event: 'guide_tool_click',
                path: "/guides/${spec.category}/${spec.slug}",
                props: { tool: "${spec.cta.toolId}", revisited: revisitClick }
              });
            };
            toolLink.addEventListener('click', trackToolClick);
            toolLink.addEventListener('auxclick', function (e) {
              if (e.button === 1) trackToolClick();
            });
          }
          var human;
          try { human = sessionStorage.getItem('db-int') === '1' || undefined; } catch (e) {}
          sendMetric({
            event: 'page_view',
            path: location.pathname,
            landing: newSession ? location.pathname : undefined,
            ts: now,
            sawGuide: true,
            ref: ref,
            props: { returning: returning, bucket: bucket, newSession: newSession, ref: ref, lang: lang, from: from, guideTool: "${spec.cta.toolId}", revisited: revisited, human: human }
          });
          // A person: first gesture, or 15s of the page being visible (twin of
          // armInteractSignal in src/utils/analytics.js).
          var gestures = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'];
          var visibleMs = 0, since = document.visibilityState === 'visible' ? Date.now() : 0, stayTimer;
          function markHuman(how) {
            gestures.forEach(function (type) { window.removeEventListener(type, trackInteraction); });
            document.removeEventListener('visibilitychange', onVisibility);
            clearTimeout(stayTimer);
            try {
              if (sessionStorage.getItem('db-int')) return;
              var landing = sessionStorage.getItem('db-landing');
              var sessReturning = sessionStorage.getItem('db-returning') === '1';
              sessionStorage.setItem('db-int', '1');
              sendMetric({ event: 'interact', path: location.pathname, ref: ref, landing: landing,
                props: { how: how, returning: sessReturning, bucket: sessReturning ? bucket : 'new' } });
            } catch (e) {}
          }
          function trackInteraction(event) {
            if (!event.isTrusted) return;
            markHuman('gesture');
          }
          function scheduleStay() {
            clearTimeout(stayTimer);
            stayTimer = setTimeout(function () { markHuman('stay'); }, Math.max(0, 15000 - visibleMs));
          }
          function onVisibility() {
            if (document.visibilityState === 'visible') { since = Date.now(); scheduleStay(); }
            else { if (since) visibleMs += Date.now() - since; since = 0; clearTimeout(stayTimer); }
          }
          try { if (sessionStorage.getItem('db-int')) return; } catch (e) {}
          gestures.forEach(function (type) { window.addEventListener(type, trackInteraction, { passive: true }); });
          document.addEventListener('visibilitychange', onVisibility);
          if (since) scheduleStay();
        })();
      </script>

      <div class="section-rule"><span>Related situations</span></div>
      <div class="related-grid">
${relatedCards}
      </div>
      <!-- Up-link to the topic's pillar: the tool category page (owner, 2026-11-20). -->
      <p class="related-pillar"><a href="/tools/${hubSlug}">All ${esc(mainCat)} tools and guides &rarr;</a></p>${byStateHtml}


    </div>
  </main>

${getFooterHTML()}

</body>
</html>
`;
}

// ── Spec loading ──────────────────────────────────────────

function loadSpecs(onlyCategory) {
  if (!fs.existsSync(SPECS_DIR)) {
    throw new Error(`Specs directory not found: ${SPECS_DIR}`);
  }

  const categories = fs.readdirSync(SPECS_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name)
    .filter(name => !onlyCategory || name === onlyCategory);

  if (onlyCategory && !categories.includes(onlyCategory)) {
    throw new Error(`Category not found: ${onlyCategory}`);
  }

  const specs = [];
  for (const cat of categories) {
    const catDir = path.join(SPECS_DIR, cat);
    const files = fs.readdirSync(catDir).filter(f => f.endsWith('.js'));
    for (const file of files) {
      const filepath = path.join(catDir, file);
      delete require.cache[require.resolve(filepath)];
      const spec = require(filepath);
      validate(spec, path.relative(ROOT, filepath));
      // Sanity: filename must match spec.slug
      const expectedName = `${spec.slug}.js`;
      if (file !== expectedName) {
        throw new Error(`${filepath}: filename must match slug (expected ${expectedName})`);
      }
      if (spec.category !== cat) {
        throw new Error(`${filepath}: spec.category '${spec.category}' doesn't match folder '${cat}'`);
      }
      specs.push(spec);
    }
  }
  return specs;
}

// ── Main ──────────────────────────────────────────────────

function main() {
  const onlyCategory = process.argv[2];
  const specs = loadSpecs(onlyCategory);

  if (!specs.length) {
    console.log('No specs found.');
    return;
  }

  // Group by category so related-grids only pull from same-category siblings
  const byCategory = {};
  for (const s of specs) (byCategory[s.category] ||= []).push(s);

  let generated = 0;
  for (const spec of specs) {
    const siblings = byCategory[spec.category];
    const html = renderGuide(spec, siblings);
    const outPath = path.join(GUIDES_OUT, spec.category, `${spec.slug}.html`);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, html);
    console.log(`  ✓ ${spec.category}/${spec.slug}.html`);
    generated++;
  }

  console.log(`\n✓ Generated ${generated} guide(s) from ${Object.keys(byCategory).length} categor${Object.keys(byCategory).length === 1 ? 'y' : 'ies'}.`);

  // Audit whatever we just wrote. Always audit from the top-level guides
  // directory, not a subcategory — the audit computes canonical URLs from
  // the directory tree relative to the guides root and resolves related-card
  // target files the same way. Passing a subdir would break both.
  if (fs.existsSync(AUDIT_SCRIPT)) {
    console.log('\n── audit ──');
    const r = spawnSync('python3', [AUDIT_SCRIPT, GUIDES_OUT], { stdio: 'inherit' });
    if (r.status !== 0) process.exit(r.status || 1);
  }
}

try {
  main();
} catch (err) {
  console.error(`✗ ${err.message}`);
  process.exit(1);
}
