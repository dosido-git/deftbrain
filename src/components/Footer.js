/**
 * Footer — the last thing on every React page (2026-10-04). The static pages
 * render the same markup from getSiteFooterBar() in src/seo/chrome.js. Links
 * come from src/data/siteNav.json (`footer`); styles only from
 * public/site-footer.css, light and dark. Keep this markup and chrome.js's
 * identical.
 *
 * The Tiny Startups badge is NOT here by choice (2026-07-30): their
 * verification never completed, so it sits as static HTML on /about.
 */
import React from 'react';
import { useLocation } from 'react-router-dom';
import { TOOL_FINDER_PAUSED } from '../data/toolFinderPaused';
import SITE_NAV from '../data/siteNav.json';
import { usePartner } from '../hooks/usePartner';
import { getToolById } from '../data/tools';
import { PartnerChrome } from './PartnerPage';

export default function Footer() {
  const { pathname } = useLocation();
  const year = new Date().getFullYear();
  const partner = usePartner();
  // Partner-branded pages end on the partner's own footer, which links back to
  // DeftBrain's home (PartnerFooter in PartnerPage.js; owner, 2026-11-29).
  if (/^\/for\//.test(pathname) || pathname === '/partners/examples') return null;
  // Tools and the tool list opened during a visit that came through an
  // organization's page end on that organization's footer too (owner, 2026-11-30).
  if (partner && (pathname === '/tools' || getToolById(pathname.slice(1)))) return <PartnerChrome partner={partner}>footer</PartnerChrome>;
  // Plain <a>: several targets (/guides, /about, /privacy, /terms) are static
  // pages, not routes, so every footer link is a full page load.
  const links = SITE_NAV.footer.filter(l => !(l.key === 'toolFinder' && TOOL_FINDER_PAUSED));
  return (
    <footer className="site-footer" data-site-tail>
      <div className="site-footer-inner">
        <a href="/" className="site-footer-brand" aria-label="DeftBrain — home">
          <img src="/pBrain-r.png" alt="" height="64" />
          <span className="site-footer-word">Deft<span>Brain</span></span>
        </a>
        <div className="site-footer-end">
          <nav className="site-footer-nav" aria-label="Footer">
            {/* External profiles (Pinterest) open in a new tab; rel="me" ties the
                profile to this site for anyone checking. */}
            {links.map(l => l.external
              ? <a key={l.href} href={l.href} target="_blank" rel="me noopener noreferrer">{l.label}</a>
              : <a key={l.href} href={l.href}>{l.label}</a>)}
          </nav>
          <span className="site-footer-dot" aria-hidden="true">·</span>
          <span>© {year} DeftBrain · deftbrain.com</span>
        </div>
      </div>
    </footer>
  );
}
