// src/hooks/useDocumentHead.js
// Lightweight per-page SEO: updates document title and meta tags.
// No external dependencies needed (replaces react-helmet).

import { useEffect } from 'react';

const SITE_NAME = 'DeftBrain'; // brand only — keep in sync with scripts/prerender.js
const BASE_URL = 'https://deftbrain.com';
const DEFAULT_DESCRIPTION = 'Contest a parking ticket, plan a long layover, rescue a wilting plant, or find the words for a toast or an apology. Free, no account needed.';

/**
 * Updates document <head> for SEO on each page.
 * 
 * @param {Object} options
 * @param {string} options.title - Page title (will be appended with site name)
 * @param {string} options.description - Meta description for this page
 * @param {string} [options.canonicalPath] - Canonical URL path (e.g., '/PlantRescue')
 * @param {string} [options.ogImageSlug] - Slug for OG image (e.g., 'what-if-machine'). Defaults to default.png.
 * @param {boolean} [options.skip] - Leave the head alone.
 */
export function useDocumentHead({ title, description, canonicalPath, ogImageSlug, skip = false } = {}) {
  useEffect(() => {
    if (skip) return undefined; // the page's head is set elsewhere (static homepage head)
    // â”€â”€ Title â”€â”€
    const fullTitle = title ? `${title} | ${SITE_NAME}` : SITE_NAME;
    document.title = fullTitle;

    // â”€â”€ Meta description â”€â”€
    const desc = description || DEFAULT_DESCRIPTION;
    setMeta('description', desc);

    // â”€â”€ Open Graph â”€â”€
    setMeta('og:title', fullTitle, 'property');
    setMeta('og:description', desc, 'property');
    setMeta('og:type', 'website', 'property');
    setMeta('og:site_name', 'DeftBrain', 'property');
    setMeta('og:url', `${BASE_URL}${canonicalPath || '/'}`, 'property');

    // ── OG Image ──
    const imgSlug = ogImageSlug || 'default';
    // default.png was redrawn 2026-10-02; ?v=2 matches index.html and
    // prerender.js so social sites fetch the new one.
    // Tool cards' ?v= matches scripts/prerender.js getOgImage.
    const ogImageUrl = `${BASE_URL}/og/${imgSlug}.png${imgSlug === 'default' ? '?v=2' : '?v=4'}`;
    setMeta('og:image', ogImageUrl, 'property');
    setMeta('og:image:width', '1200', 'property');
    setMeta('og:image:height', '630', 'property');

    // â”€â”€ Twitter Card â”€â”€
    setMeta('twitter:card', 'summary_large_image', 'name');
    setMeta('twitter:title', fullTitle, 'name');
    setMeta('twitter:description', desc, 'name');
    setMeta('twitter:image', ogImageUrl, 'name');

    // â”€â”€ Canonical URL â”€â”€
    if (canonicalPath) {
      let link = document.querySelector('link[rel="canonical"]');
      if (!link) {
        link = document.createElement('link');
        link.setAttribute('rel', 'canonical');
        document.head.appendChild(link);
      }
      link.setAttribute('href', `${window.location.origin}${canonicalPath}`);
    }

    // Cleanup: restore defaults when unmounting
    return () => {
      document.title = SITE_NAME;
      setMeta('description', DEFAULT_DESCRIPTION);
    };
  }, [title, description, canonicalPath, skip]);
}

/**
 * Helper: create-or-update a <meta> tag in <head>.
 */
function setMeta(identifier, content, attr = 'name') {
  let el = document.querySelector(`meta[${attr}="${identifier}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, identifier);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export default useDocumentHead;
