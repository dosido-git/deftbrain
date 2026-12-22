#!/usr/bin/env node
/**
 * verify-build.js — final postbuild guard
 *
 * Asserts that critical build artifacts exist on disk. If any are missing,
 * exits nonzero so Railway fails the deploy rather than shipping a broken
 * sitemap or 404'd guides.
 *
 * Runs LAST in the postbuild chain. If you remove this script, you have
 * no defense against a future refactor silently dropping prerender.js or
 * build-guides-indexes.js (which is exactly how /guides/* broke for months
 * in early 2026).
 *
 * Coverage:
 *   - Guide hub pages (index, by-tool)
 *   - Per-category index pages (one per directory under guides/)
 *   - Per-spec guide pages (one HTML per .js spec)
 *   - Sitemaps (root, guides, index)
 *   - Tool prerender (one HTML per top-level entry in tools.js)
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BUILD = path.join(ROOT, 'build');
const GUIDES_SRC = path.join(ROOT, 'guides');
const TOOLS_JS = path.join(ROOT, 'src', 'data', 'tools.js');

const failures = [];

function check(relPath, label) {
  const full = path.join(BUILD, relPath);
  if (!fs.existsSync(full)) {
    failures.push(`MISSING: ${relPath}${label ? `  (${label})` : ''}`);
  }
}

// --- 1. Guide hub pages -----------------------------------------------------
check('guides/index.html', 'guides hub');
check('guides/by-state.html', 'by-state list');

// --- 2. Categories (discovered from source dir) -----------------------------
let categories = [];
if (fs.existsSync(GUIDES_SRC)) {
  categories = fs.readdirSync(GUIDES_SRC, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name);
}
if (categories.length === 0) {
  failures.push('FATAL: no categories discovered in guides/ source dir');
}

// --- 3. Per-category index pages --------------------------------------------
// One hub per tool category since 2026-10-24 (lib/guideCategories.js); the
// guide folders above still hold the pages, but no longer have hubs.
for (const hub of require('./lib/guideCategories').guideHubs()) {
  check(`guides/${hub.slug}/index.html`, `${hub.name} hub`);
}

// --- 4. Per-spec guide pages ------------------------------------------------
let specCount = 0;
for (const cat of categories) {
  const specs = fs.readdirSync(path.join(GUIDES_SRC, cat))
    .filter(f => f.endsWith('.js'));
  for (const spec of specs) {
    const slug = spec.replace(/\.js$/, '');
    check(`guides/${cat}/${slug}.html`, `${cat}/${slug}`);
    specCount++;
  }
}

// --- 5. Sitemaps ------------------------------------------------------------
check('sitemap.xml', 'sitemap index');
check('guides-sitemap.xml', 'guides sitemap');
check('sitemap-app.xml', 'app sitemap');

// --- 6. Tool prerender ------------------------------------------------------
// Match top-level tool entries only. Cross-ref entries like
// `{ id: 'ChaosPilot', reason: '...' }` have additional fields on the same
// line and are filtered out by the end-of-line anchor.
let toolCount = 0;
if (fs.existsSync(TOOLS_JS)) {
  const src = fs.readFileSync(TOOLS_JS, 'utf8');
  const ids = [...src.matchAll(/^\s*["']?id["']?\s*:\s*['"]([A-Za-z][A-Za-z0-9]*)['"]\s*,?\s*$/gm)]
    .map(m => m[1]);
  const unique = [...new Set(ids)];
  // /tools is the one page that links every tool; a tool whose first category
  // is missing from categoryMeta.js would silently drop off it.
  const toolsPage = path.join(BUILD, 'tools.html');
  const toolsHtml = fs.existsSync(toolsPage) ? fs.readFileSync(toolsPage, 'utf8') : '';
  for (const id of unique) {
    check(`${id}.html`, `prerender ${id}`);
    if (!toolsHtml.includes(`<a href="/${id}">`)) failures.push(`TOOLS PAGE: build/tools.html does not link /${id}`);
    toolCount++;
  }
} else {
  failures.push(`WARN: ${TOOLS_JS} not found — skipping prerender check`);
}

// --- 7. Static assets survived the build -------------------------------------
// prerender.js deletes stray directories from build/ (legacy directory-based
// prerender output created trailing-slash duplicate URLs). Its protected list
// was once hardcoded, so public/illustrations/ was silently wiped on every
// build and the homepage signpost 404'd in production while working locally.
// The list is now derived from public/, and this check is the regression
// guard: every file shipped in public/ must survive into build/.
let assetCount = 0;
const PUBLIC = path.join(ROOT, 'public');
// index.html is transformed by CRA, not copied; .DS_Store is Finder noise.
const SKIP_ASSETS = new Set(['index.html', '.DS_Store']);
function walkPublic(dir, rel = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_ASSETS.has(entry.name)) continue;
    const relPath = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) walkPublic(path.join(dir, entry.name), relPath);
    else {
      if (!fs.existsSync(path.join(BUILD, relPath))) {
        failures.push(`ASSET DROPPED: public/${relPath} is not in build/ — check the protectedDirs cleanup in scripts/prerender.js`);
      }
      assetCount++;
    }
  }
}
if (fs.existsSync(PUBLIC)) walkPublic(PUBLIC);

// --- Copy-count consistency ---------------------------------------------------
// The public tool count still appears in some static copy (About page thesis
// line, the DashBoard "Browse all X tools" button, 404/dead-link fallbacks —
// all functional/wayfinding uses, not marketing positioning). It must match
// the real catalog size: the numbers drifted once into a mess of "More than
// 100" / "120+" / "128" against an actual 127. React copy reads tools.length
// and can't drift; this check pins the static HTML to the same truth.
//
// 2026-07-14: dropped from the homepage <title> and meta descriptions on
// purpose — "120+ free AI tools" led with a scope claim ("sort through 120
// tools?") instead of a value claim. Those surfaces now read "Personal AI
// problem solvers" (src/components/HeroPitch.js, public/index.html) and are
// no longer checked here. The count itself still lives in toolCount.js for
// the surfaces where it's a genuine fact (About page, browse-all button),
// and this gate still guards those.
if (toolCount > 0) {
  const decade = Math.floor(toolCount / 10) * 10;
  const countSites = [
    { file: 'about.html', needle: `${decade}`, label: 'About page thesis line' },
  ];
  for (const { file, needle, label } of countSites) {
    const full = path.join(BUILD, file);
    if (fs.existsSync(full) && !fs.readFileSync(full, 'utf8').includes(needle)) {
      failures.push(`COUNT DRIFT: ${file} (${label}) missing "${needle}" — catalog has ${toolCount} tools (decade ${decade}); update the copy + src/data/toolCount.js`);
    }
  }
}

// --- GA owner/dev guard -----------------------------------------------------
// Every built page that loads gtag must carry the hostname guard from
// scripts/lib/gaSnippet.js — otherwise dev/preview traffic lands in Google
// Analytics (it did, on the hub, category and privacy pages, until 2026-09-25).
const { GA_HOST_TEST } = require('./lib/gaSnippet');
// Same walk: every page a visitor can land on carries the theme snippet
// (scripts/lib/themeSnippet.js), or a visitor who chose dark mode lands on
// a light page (About, Privacy, Terms and every guide did, until 2026-10-02).
const { THEME_MARKER } = require('./lib/themeSnippet');
(function walkBuiltHtml(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) { walkBuiltHtml(abs); continue; }
    if (!entry.name.endsWith('.html')) continue;
    const html = fs.readFileSync(abs, 'utf8');
    if (html.includes('googletagmanager.com') && !html.includes(GA_HOST_TEST)) {
      failures.push(`GA UNGUARDED: ${path.relative(ROOT, abs)} loads gtag without the gaSnippet.js host guard`);
    }
    // Redirect stubs and fragments have no <head> to theme. The all-tools list
    // is a printable sheet of paper (white on purpose, like its PDF), not a page.
    const PRINT_SHEETS = ['all-tools.html'];
    if (/<head[\s>]/i.test(html) && /<body[\s>]/i.test(html) && !THEME_MARKER.test(html) && !PRINT_SHEETS.includes(path.relative(BUILD, abs))) {
      failures.push(`NO THEME: ${path.relative(ROOT, abs)} lacks the themeSnippet.js dark-mode switch`);
    }
  }
})(BUILD);

// --- Report -----------------------------------------------------------------
if (failures.length > 0) {
  console.error('\n❌ verify-build FAILED — postbuild chain produced incomplete artifacts:\n');
  for (const f of failures) console.error(`  ${f}`);
  console.error(`\n${failures.length} missing file(s). Refusing to ship.\n`);
  process.exit(1);
}

console.log(
  `✅ verify-build OK — ${categories.length} categories, ${specCount} guide specs, ${toolCount} tools, ${assetCount} static assets.`
);
