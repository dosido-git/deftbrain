import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTheme } from '../hooks/useTheme';
import { useDocumentHead } from '../hooks/useDocumentHead';
import { useNoindex } from '../hooks/useNoindex';
import { resolvePartner } from '../hooks/usePartner';
import { PartnerBar, PartnerFooter } from './PartnerPage';
import { kitTexts } from './partnerKitTexts';
import CENTER from '../data/partnerCenter.json';
import './OrganizationsPage.css';
import './PartnerPage.css';

// /partners/examples — every item in the pilot, shown finished for the sample
// partner (People's Credit Union), in its colors. Each section's id is what the
// Organizations page's pilot list links to (owner, 2026-11-29). Words come from
// the launch kit (partnerKitTexts.js), so the two never disagree.
const SAMPLE = 'example-cu';

// Photos of the printed pieces we mail: drop a file at public/partners/examples/<id>.webp
// and it shows; until then the section says the photo is on its way.
const MAILED = [
  ['handouts', 'Handout', '8½" × 11", or your custom size'],
  ['large-print', 'Large-print handout', 'Every word at 18 points or more'],
  ['posters', 'Poster', 'Suggested 11" × 17"'],
  ['cards', 'Business cards', 'DeftBrain on the front; your name and a QR code to your page on the back'],
];

function Photo({ id, label }) {
  const [missing, setMissing] = useState(false);
  if (missing) return <p className="px-photo-missing">Photo of the printed {label.toLowerCase()} coming soon.</p>;
  return <img className="px-photo" src={`/partners/examples/${id}.webp`} alt={`The printed ${label.toLowerCase()} for People's Credit Union`} loading="lazy" onError={() => setMissing(true)} />;
}

function Text({ text }) {
  return <pre className="px-copy">{text}</pre>;
}

// Every pilot item, in the order of the Organizations page's list. One item
// alone is also an Admin page for a real partner (PartnerAdmin.js), so the
// words and examples are the same in both places. `admin` swaps the sample's
// sales wording for the partner's own.
export const ITEM_IDS = ['partner-page', 'website-cards', 'metrics', 'help-line', 'bandwidth', 'emails', 'scripts', 'social', 'reminder', 'newsletter', 'timeline', ...MAILED.map(m => m[0]), 'walkthrough'];
export const ITEM_TITLES = {
  'partner-page': 'Your partner home page', 'website-cards': 'Website cards', metrics: 'Your metrics page', 'help-line': 'Your help line at the end of every result',
  bandwidth: 'Extra bandwidth for your IP ranges', emails: 'Custom emails', scripts: 'Staff scripts', social: 'Social media posts', reminder: 'Week-4 reminder',
  newsletter: 'Newsletter copy', timeline: 'A timeline', ...Object.fromEntries(MAILED.map(m => [m[0], m[1]])), walkthrough: 'A 30-minute walkthrough with your staff',
};

export function PilotItem({ id, partner, pkg, k, admin = false, as: H = 'h2' }) {
  const home = `/for/${partner.id}`;
  const mailed = MAILED.find(m => m[0] === id);
  const head = <H>{ITEM_TITLES[id]}</H>;
  const wrap = inner => <section id={admin ? undefined : id} className="px-item" tabIndex={admin ? undefined : -1}>{admin ? null : head}{inner}</section>;
  if (mailed) return wrap(<><p>{mailed[2]}. Printed by DeftBrain and mailed to you.</p><Photo id={id} label={mailed[1]} /></>);
  switch (id) {
    case 'partner-page': return wrap(<><p>Your name, logo, colors and contact details, with the tools you chose.</p><p><Link className="org-btn org-btn-primary" to={home}>Open {partner.name}’s page →</Link></p></>);
    case 'website-cards': return wrap(<>
      <p>A ready-made box for your website, member portal, posts or emails. Your web team adds a photo you have rights to.</p>
      <div className="px-card" style={{ borderColor: 'var(--partner, var(--line))' }}>
        <div className="px-card-art" aria-hidden="true">{partner.logo ? <img src={partner.logo} alt="" width="56" height="56" /> : <span>{partner.initials}</span>}</div>
        <div className="px-card-body"><h3>{pkg.title}</h3><p>{pkg.intro}</p><span className="px-card-btn">Get started →</span><p className="px-card-fine">Free and private, from {partner.name} and DeftBrain</p></div>
      </div>
      <Text text={k.card} /></>);
    case 'metrics': return wrap(<><p>Monthly totals of visits and tools used{admin ? '' : ', opened with your own report code'}. Totals only: nobody’s questions or answers.</p><p><Link className="org-btn org-btn-primary" to={`${home}/metrics`}>{admin ? 'Open your usage report →' : 'See a sample report →'}</Link></p></>);
    case 'help-line': return wrap(<>
      <p>Anyone who arrives through your page sees this under every result, on screen and in print.{admin ? ' To change it, email orgs@DeftBrain.com.' : ''}</p>
      <aside className="px-help" aria-label={`Example: talk it through with someone at ${partner.name}`}>
        <p className="px-help-title">Want to talk it through with someone at {partner.name}?</p>
        <ul>{partner.contacts.map(ct => (
          <li key={`${ct.label}${ct.phone || ''}${ct.url || ''}`}>
            <span aria-hidden="true">{ct.url && !ct.phone ? '🔗 ' : '📞 '}</span>{ct.label}
            {ct.phone && <> <b>{ct.phone}</b></>}{ct.url && <> <b>{ct.urlText || ct.url.replace(/^https?:\/\//, '')}</b></>}{ct.hours && <> · {ct.hours}</>}
          </li>
        ))}</ul>
      </aside></>);
    case 'bandwidth': return wrap(<p>Visits from your organization’s own networks get extra capacity, so staff and anyone using your computers never wait in a queue. We set it up with your IT team: send your public IP ranges to <a className="org-text-link" href="mailto:orgs@DeftBrain.com">orgs@DeftBrain.com</a>.</p>);
    case 'emails': return wrap(<><Text text={k.longEmail} /><h3 className="px-sub">The short version</h3><Text text={k.shortEmail} /></>);
    case 'scripts': return wrap(<><p>Two sentences a teller, librarian or front-desk colleague can say out loud.</p><Text text={k.script} /></>);
    case 'social': return wrap(<Text text={k.social} />);
    case 'reminder': return wrap(<><p>A second message about a month after launch, for anyone who missed the first.</p><Text text={k.reminder} /></>);
    case 'newsletter': return wrap(<><p>A short item for each month after launch, one tool at a time.</p><Text text={k.blurbs} /></>);
    case 'timeline': return wrap(<Text text={k.timeline} />);
    case 'walkthrough': return wrap(<>
      {admin && <p>To book a time, email <a className="org-text-link" href="mailto:orgs@DeftBrain.com">orgs@DeftBrain.com</a>.</p>}
      <ol className="px-agenda">
        <li>What DeftBrain is, and what it isn’t: guidance, not decisions (5 minutes)</li>
        <li>Your page and your tools, opened live (10 minutes)</li>
        <li>What to say at the desk, with the staff script (10 minutes)</li>
        <li>Privacy questions, and where your help line appears (5 minutes)</li>
      </ol></>);
    default: return null;
  }
}

export default function PartnerExamples({ allTools = [] }) {
  const partner = resolvePartner(SAMPLE);
  const { isDark, toggleTheme } = useTheme();
  const byId = useMemo(() => Object.fromEntries(allTools.map(t => [t.id, t])), [allTools]);
  useDocumentHead({ title: 'What a pilot includes, shown finished', description: 'Every item in a DeftBrain pilot, filled in for a sample credit union.', canonicalPath: '/partners/examples' });
  useNoindex();
  useEffect(() => {
    document.body.classList.add('db-sand-page');
    return () => { document.body.classList.remove('db-sand-page'); };
  }, []);

  const pkg = CENTER.packages.find(p => p.title === partner.packageTitle) || CENTER.packages[0];
  const firstPhone = partner.contacts.find(c => c.phone);
  const k = kitTexts({ pkg, name: partner.name, slug: SAMPLE, helpText: firstPhone?.label, phone: firstPhone?.phone, byId, sample: true });

  return (
    <main className={`org-page partner-page${partner.accent ? ' has-accent' : ''}`} style={partner.accent ? { '--partner': partner.accent, '--partner2': partner.accent2 || partner.accent } : undefined}>
      <PartnerBar partner={partner} isDark={isDark} toggleTheme={toggleTheme} />

      <section className="org-shell partner-main px-main">
        <p className="partner-sample">Sample — the organization and phone number are fictional.</p>
        <h1>What {partner.name} gets in a pilot</h1>
        <p className="partner-intro">Every item, finished, for a made-up credit union and its package, “{pkg.title}”. <Link className="org-text-link" to="/organizations#pilot">Back to the pilot →</Link></p>

        {ITEM_IDS.map(id => <PilotItem key={id} id={id} partner={partner} pkg={pkg} k={k} />)}

        <p className="partner-foot"><Link className="org-text-link" to="/organizations#pilot">Back to the pilot →</Link></p>
      </section>

      <PartnerFooter partner={partner} />
    </main>
  );
}
