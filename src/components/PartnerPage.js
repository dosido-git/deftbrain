import React, { useEffect, useMemo } from 'react';
import { Link, NavLink, Navigate, useLocation, useParams } from 'react-router-dom';
import { useTheme } from '../hooks/useTheme';
import { useDocumentHead } from '../hooks/useDocumentHead';
import { useNoindex } from '../hooks/useNoindex';
import NotFound from './NotFound';
import { ToolMiniCard } from './OrganizationsPage';
import { resolvePartner, rememberPartner } from '../hooks/usePartner';
import { usePartnerContent, useIsAdmin, markAdmin } from '../hooks/usePartnerContent';
import './OrganizationsPage.css';
import './PartnerPage.css';

// Co-branded starting page for an organization: /for/<partner>.
// One template, filled from src/data/partners.json (the server reads the same
// file to answer 200 vs 404). Partner pages are noindex: they repeat public
// tool pages for one audience and exist to be linked from the partner's own
// channels. Attribution needs nothing extra — analytics already records the
// landing path (/for/<partner>) for the whole session.
export default function PartnerPage({ allTools = [] }) {
  // /for/<partner>, or /for/<consortium>/<member> for a member of a consortium.
  const { partnerId: first, memberId } = useParams();
  const partnerId = memberId ? `${first}/${memberId}` : first;
  // With the organization's own edits (Admin), kept for the tools this visit opens.
  const partner = usePartnerContent(resolvePartner(partnerId), { remember: true });
  const isAdmin = useIsAdmin(partner && !partner.sample ? partner.id : null);
  const { isDark, toggleTheme } = useTheme();
  const byId = useMemo(() => Object.fromEntries(allTools.map(t => [t.id, t])), [allTools]);

  useDocumentHead({
    title: partner ? `${partner.name} — ${partner.packageTitle}` : 'Page not found',
    description: partner?.intro,
    canonicalPath: `/for/${partnerId}`,
  });

  useNoindex();
  useEffect(() => {
    document.body.classList.add('db-sand-page');
    // index.html skips Google Analytics when the visit starts here; this covers
    // arriving by in-app navigation (gtag's documented per-property kill switch).
    window['ga-disable-G-0MLY19QEW6'] = true;
    rememberPartner(partnerId); // the tools this visit opens show this partner's contacts
    return () => {
      window['ga-disable-G-0MLY19QEW6'] = false;
      document.body.classList.remove('db-sand-page');
    };
  }, [partnerId]);

  if (!partner) return <NotFound />;
  if (partner.retired) return <Navigate to="/tools" replace />; // ended partnership: keep printed links alive
  const tools = partner.tools.map(id => byId[id]).filter(Boolean);
  // The partner's number near the top too, so it shows without scrolling past the tools.
  const quick = partner.serviceLine?.phone || (partner.contacts || []).find(c => c.phone)?.phone;

  return (
    <main className={`org-page partner-page${partner.accent ? ' has-accent' : ''}`} style={partner.accent ? { '--partner': partner.accent, '--partner2': partner.accent2 || partner.accent } : undefined}>
      <PartnerBar partner={partner} isDark={isDark} toggleTheme={toggleTheme} />

      <section className="org-shell partner-main">
        {partner.parentId && <p className="partner-edition">Part of {partner.edition}</p>}

        {quick && (
          <p className="partner-quickhelp">
            <span aria-hidden="true">📞</span> Questions? Call {partner.name} at <a href={`tel:${quick.replace(/[^\d+]/g, '')}`}>{quick}</a>
          </p>
        )}

        {/* Edit on the page itself, for its admins; shown but switched off on the example (owner, 2026-12-04). */}
        {(partner.sample || isAdmin) && (
          <div className="pa-edit-row partner-page-edit">
            {partner.sample
              ? <button type="button" className="org-btn org-btn-primary pa-edit-off" aria-disabled="true" title="Editing is off on the example" onClick={shakeOff}>Edit this page</button>
              : <Link className="org-btn org-btn-primary" to={`/for/${partner.id}/admin/partner-page?edit=1`}>Edit this page</Link>}
            <span className="pa-edit-note">Only your admins see this. Changes show here at once.</span>
          </div>
        )}

        {/* One plain line over the tools, no headline or privacy box (owner, 2026-12-03). */}
        <h1 className="partner-tools-heading">{partner.toolsHeading || partner.packageTitle}</h1>
        <div className="partner-grid">{tools.map(t => <ToolMiniCard key={t.id} tool={t} />)}</div>

        {/* The same box as under every result (owner, 2026-12-03). */}
        {partner.contacts.length > 0 && (
          <aside className="px-help partner-help-box" aria-labelledby="partner-help-title">
            <p className="px-help-title" id="partner-help-title">Want to talk it through with someone at {partner.name}?</p>
            <ul>{partner.contacts.map(ct => (
              <li key={`${ct.label}${ct.phone || ''}${ct.url || ''}`}>
                <span aria-hidden="true">{ct.url && !ct.phone ? '🔗 ' : '📞 '}</span>{ct.label}
                {ct.phone && <> <a href={`tel:${ct.phone.replace(/[^\d+]/g, '')}`}>{ct.phone}</a></>}
                {ct.url && <> <a href={ct.url} target="_blank" rel="noopener noreferrer">{ct.urlText || ct.url.replace(/^https?:\/\//, '')}</a></>}
                {ct.hours && <> · {ct.hours}</>}
              </li>
            ))}</ul>
          </aside>
        )}

        {partner.isConsortium && Object.keys(partner.members).length > 0 && (
          <nav className="partner-members" aria-labelledby="partner-members-title">
            <h2 id="partner-members-title">Find your {partner.memberWord || 'organization'}</h2>
            <ul>{Object.entries(partner.members).filter(([, m]) => !m.retired).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([mid, m]) => (
              <li key={mid}><Link className="org-text-link" to={`/for/${partner.id}/${mid}`}>{m.name}</Link></li>
            ))}</ul>
          </nav>
        )}

        <Link className="org-text-link partner-more" to="/tools">Explore more guidance from DeftBrain →</Link>

        <p className="partner-foot">
          Guidance to widen your view, not a verdict.{partner.advisor ? ` ${partner.advisor}` : ''}
          <br />Provided by DeftBrain · <a href="/privacy">Privacy</a> · <a href="/contact">Report a problem</a>
        </p>
      </section>

      <PartnerFooter partner={partner} />
    </main>
  );
}

// The partner's band and footer, shared with the Admin pages (PartnerAdmin.js).
// menuEnd: shown at the right end of the menu (the admin's email and Sign out).
// crumb: the back link under the example's note (the Admin pages pass their own).
// The example's Edit buttons (owner, 2026-12-05): they look live, carry the example
// note's dashed ring, show a not-allowed cursor, and shake when clicked.
export function shakeOff(e) {
  const b = e.currentTarget;
  b.classList.remove('is-shaking');
  void b.offsetWidth; // restart the animation on every click
  b.classList.add('is-shaking');
}

export function PartnerBar({ partner, isDark, toggleTheme, menuEnd, crumb }) {
  const inAdmin = useLocation().pathname.includes('/admin');
  // Sign out on every page of the organization's site, not only in Admin (owner, 2026-12-05).
  // Admin passes its own menuEnd; elsewhere the bar asks the server whether an admin is signed in.
  const who = useIsAdmin(menuEnd === undefined && !partner.sample ? partner.id : null);
  const signOut = async () => {
    await fetch('/api/partner-admin/signout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: '{}' }).catch(() => {});
    markAdmin(partner.id, false); markAdmin(partner.id.split('/')[0], false); // the consortium's hint too
    window.location.reload(); // drops every signed-in control (Edit buttons, the report) at once
  };
  const end = menuEnd !== undefined ? menuEnd
    : who ? <span className="pm-who"><button type="button" className="org-pricing-signout" onClick={signOut}>Sign out</button><span className="pm-who-email">{who}</span></span> : null;
  // The partner's colour (accent): the top band, the help box and the footer line (owner, 2026-11-29).
  return (
    <>
    <header className="partner-bar">
      <div className="org-shell partner-bar-inner">
        {/* The logo and name go to the organization's home page (owner, 2026-11-30). */}
        <Link className="partner-brand" to={`/for/${partner.id}`}>
          {partner.logo
            ? <img className="partner-logo" src={partner.logo} alt="" width="96" height="96" />
            : <span className="partner-badge" aria-hidden="true">{partner.initials}</span>}
          <span className="partner-brand-text">
            <span className="partner-name">{partner.isConsortium && partner.edition ? partner.edition : partner.name}</span>
            {partner.tagline && <span className="partner-tagline">{partner.tagline}</span>}
          </span>
        </Link>
        <div className="partner-bar-end">
          {/* The organization's own number and website, as on its own site (owner, 2026-12-03). */}
          {(partner.serviceLine || partner.website) && (
            <p className="partner-bar-contact">
              {partner.serviceLine && <a href={`tel:${partner.serviceLine.phone.replace(/[^\d+]/g, '')}`}>{partner.serviceLine.phone}</a>}
              {partner.website && (partner.sample // a made-up address goes nowhere, so the example shows it as text
                ? <span>{partner.website.replace(/^https?:\/\//, '')}</span>
                : <a href={partner.website} target="_blank" rel="noopener noreferrer">{partner.website.replace(/^https?:\/\//, '')}</a>)}
            </p>
          )}
          <Link className="partner-with" to="/">by <b>Deft</b><b className="gold">Brain</b></Link>
          <button type="button" className="org-theme-toggle" onClick={toggleTheme} aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}>
            <span aria-hidden="true">{isDark ? '☀️' : '🌙'}</span>
          </button>
        </div>
      </div>
    </header>
    <PartnerMenu partner={partner} end={end} />
    {/* The example's one note on every page of it, just under the menu, with the way back under it (owner, 2026-12-03). */}
    {partner.sample && (
      <div className="org-shell partner-sample-wrap">
        <p className="partner-sample">Example partner site — {partner.name} is a made-up example.</p>
        {crumb || (!inAdmin && <p className="pa-crumb"><Link className="org-text-link" to={`/for/${partner.id}/admin`}>← Admin</Link></p>)}
      </div>
    )}
    </>
  );
}

// The organization's own menu, under the band (owner, 2026-11-30): its home,
// DeftBrain's tools and guides (which keep this band while the visit lasts),
// and the administrator's pages. Guides are static pages, so a plain link.
function PartnerMenu({ partner, end }) {
  const home = `/for/${partner.id}`;
  return (
    <nav className="partner-menu" aria-label={`${partner.name} pages`}>
      <ul className="org-shell">
        <li><NavLink end to={home}>Home</NavLink></li>
        <li><NavLink end to="/tools">Tools</NavLink></li>
        <li><a href="/guides">Guides</a></li>
        <li><NavLink to={`${home}/admin`}>Admin</NavLink></li>
        {end && <li className="pm-end">{end}</li>}
      </ul>
    </nav>
  );
}

// The band, menu and footer around a DeftBrain page (a tool, all tools) when
// the visit came through an organization's page (usePartner; owner 2026-11-30).
export function PartnerChrome({ partner, children }) {
  const { isDark, toggleTheme } = useTheme();
  return (
    <div className={`org-page partner-page partner-chrome${partner.accent ? ' has-accent' : ''}`} style={partner.accent ? { '--partner': partner.accent, '--partner2': partner.accent2 || partner.accent } : undefined}>
      {children === 'footer' ? <PartnerFooter partner={partner} /> : <PartnerBar partner={partner} isDark={isDark} toggleTheme={toggleTheme} />}
    </div>
  );
}

export function PartnerFooter({ partner }) {
  // The partner's own footer: logo, name, address and service line, so the page reads as theirs.
  return (
    <footer className="partner-footer">
      {/* Hours, closings and the extra section are optional, and the partner edits all of them (owner, 2026-12-05). */}
      <div className="org-shell partner-footer-grid">
        <div className="partner-footer-inner">
          <Link to={`/for/${partner.id}`} aria-label={`${partner.name} home`} className="partner-footer-home">
            {partner.logo
              ? <img className="partner-footer-logo" src={partner.logo} alt="" width="72" height="72" />
              : <span className="partner-badge" aria-hidden="true">{partner.initials}</span>}
          </Link>
          <div>
            <p className="partner-footer-name">{partner.isConsortium && partner.edition ? partner.edition : partner.name}</p>
            {(partner.address || []).map(line => <p key={line}>{line}</p>)}
            {partner.serviceLine && <p>{partner.serviceLine.label}: <a href={`tel:${partner.serviceLine.phone.replace(/[^\d+]/g, '')}`}>{partner.serviceLine.phone}</a></p>}
          </div>
        </div>
        {(partner.hours?.length > 0 || partner.closed) && (
          <div>
            <h2 className="partner-footer-h">{partner.hoursHeading || 'Hours'}</h2>
            {(partner.hours || []).map(([what, when]) => <p key={what + when}>{what && <b>{what}:</b>} {when}</p>)}
            {partner.closed && <p className="partner-footer-closed">{partner.closed}</p>}
          </div>
        )}
        {/* The partner's own extra section (rates, events…), lines as "label: value" (owner, 2026-12-05). */}
        {partner.footerLines?.length > 0 && (
          <div>
            {partner.footerHeading && <h2 className="partner-footer-h">{partner.footerHeading}</h2>}
            <table className="partner-footer-rates"><tbody>{partner.footerLines.map(l => { const i = l.indexOf(': '); return i > 0 ? <tr key={l}><th scope="row">{l.slice(0, i)}</th><td>{l.slice(i + 2)}</td></tr> : <tr key={l}><td colSpan={2}>{l}</td></tr>; })}</tbody></table>
            {partner.footerNote && <p className="partner-footer-fine">{partner.footerNote}</p>}
          </div>
        )}
      </div>
      {/* The partner's own badges: insurance marks, funders, social media (owner, 2026-12-05). */}
      {partner.badges?.length > 0 && (
        <ul className="org-shell partner-footer-badges">{partner.badges.map(b => (
          <li key={b.src}>{b.url && !partner.sample
            ? <a href={b.url} target="_blank" rel="noopener noreferrer nofollow"><img src={b.src} alt={b.alt} height="48" /></a>
            : <img src={b.src} alt={b.alt} height="48" />}</li>
        ))}</ul>
      )}
      <div className="org-shell partner-footer-bottom">
        <p><span aria-hidden="true">🔒</span> Free and private, no account needed. {partner.name} sees only overall usage counts, never what you type. Please don't enter account numbers or passwords.</p>
        <a className="partner-footer-db" href="/">Powered by <b>DeftBrain</b></a>
      </div>
    </footer>
  );
}
