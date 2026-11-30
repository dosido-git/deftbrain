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

        <section id="partner-page" className="px-item" tabIndex={-1}>
          <h2>Your partner home page</h2>
          <p>Your name, logo, colors and contact details, with the tools you chose.</p>
          <p><Link className="org-btn org-btn-primary" to={`/for/${SAMPLE}`}>Open {partner.name}’s page →</Link></p>
        </section>

        <section id="website-cards" className="px-item" tabIndex={-1}>
          <h2>Website cards</h2>
          <p>A ready-made box for your website, member portal, posts or emails. Your web team adds a photo you have rights to.</p>
          <div className="px-card" style={{ borderColor: 'var(--partner, var(--line))' }}>
            <div className="px-card-art" aria-hidden="true">
              {partner.logo ? <img src={partner.logo} alt="" width="56" height="56" /> : <span>{partner.initials}</span>}
            </div>
            <div className="px-card-body">
              <h3>{pkg.title}</h3>
              <p>{pkg.intro}</p>
              <span className="px-card-btn">Get started →</span>
              <p className="px-card-fine">Free and private, from {partner.name} and DeftBrain</p>
            </div>
          </div>
          <Text text={k.card} />
        </section>

        <section id="metrics" className="px-item" tabIndex={-1}>
          <h2>Your metrics page</h2>
          <p>Monthly totals of visits and tools used, opened with your own report code. Totals only: nobody’s questions or answers.</p>
          <p><a className="org-btn org-btn-primary" href={`/api/partner-report/sample?partner=${SAMPLE}`} target="_blank" rel="noopener noreferrer">See a sample report ↗</a></p>
        </section>

        <section id="help-line" className="px-item" tabIndex={-1}>
          <h2>Your help line at the end of every result</h2>
          <p>Anyone who arrives through your page sees this under every result, on screen and in print.</p>
          <aside className="px-help" aria-label={`Example: talk it through with someone at ${partner.name}`}>
            <p className="px-help-title">Want to talk it through with someone at {partner.name}?</p>
            <ul>{partner.contacts.map(ct => (
              <li key={`${ct.label}${ct.phone || ''}${ct.url || ''}`}>
                <span aria-hidden="true">{ct.url && !ct.phone ? '🔗 ' : '📞 '}</span>{ct.label}
                {ct.phone && <> <b>{ct.phone}</b></>}{ct.url && <> <b>{ct.urlText || ct.url.replace(/^https?:\/\//, '')}</b></>}{ct.hours && <> · {ct.hours}</>}
              </li>
            ))}</ul>
          </aside>
        </section>

        <section id="emails" className="px-item" tabIndex={-1}>
          <h2>Custom emails</h2>
          <Text text={k.longEmail} />
          <h3 className="px-sub">The short version</h3>
          <Text text={k.shortEmail} />
        </section>

        <section id="scripts" className="px-item" tabIndex={-1}>
          <h2>Staff scripts</h2>
          <p>Two sentences a teller, librarian or front-desk colleague can say out loud.</p>
          <Text text={k.script} />
        </section>

        <section id="social" className="px-item" tabIndex={-1}>
          <h2>Social media posts</h2>
          <Text text={k.social} />
        </section>

        <section id="reminder" className="px-item" tabIndex={-1}>
          <h2>Week-4 reminder</h2>
          <p>A second message about a month after launch, for anyone who missed the first.</p>
          <Text text={k.reminder} />
        </section>

        <section id="newsletter" className="px-item" tabIndex={-1}>
          <h2>Newsletter copy</h2>
          <p>A short item for each month after launch, one tool at a time.</p>
          <Text text={k.blurbs} />
        </section>

        <section id="timeline" className="px-item" tabIndex={-1}>
          <h2>A timeline</h2>
          <Text text={k.timeline} />
        </section>

        {MAILED.map(([id, label, note]) => (
          <section key={id} id={id} className="px-item" tabIndex={-1}>
            <h2>{label}</h2>
            <p>{note}. Printed by DeftBrain and mailed to you.</p>
            <Photo id={id} label={label} />
          </section>
        ))}

        <section id="walkthrough" className="px-item" tabIndex={-1}>
          <h2>A 30-minute walkthrough with your staff</h2>
          <ol className="px-agenda">
            <li>What DeftBrain is, and what it isn’t: guidance, not decisions (5 minutes)</li>
            <li>Your page and your tools, opened live (10 minutes)</li>
            <li>What to say at the desk, with the staff script (10 minutes)</li>
            <li>Privacy questions, and where your help line appears (5 minutes)</li>
          </ol>
        </section>

        <p className="partner-foot"><Link className="org-text-link" to="/organizations#pilot">Back to the pilot →</Link></p>
      </section>

      <PartnerFooter partner={partner} />
    </main>
  );
}
