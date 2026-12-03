import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { QrCode } from './PartnerCenter';
import './OrganizationsPage.css';
import './PartnerPage.css';
import './PartnerCenter.css';

// Every item in the pilot, one page each. The Admin pages show them
// (PartnerAdmin.js): a real partner's, and the example partner site that the
// Organizations page links to (/for/example-cu/admin, owner 2026-12-03), where
// every item is shown finished for a made-up credit union. The words come from
// partnerKitTexts.js. (The one-page /partners/examples and the launch kit were
// folded into that example on 2026-12-03; both addresses redirect to it.)

// The printed pieces we mail, shown as page previews built from the same
// design we print. A photo of the real piece, once dropped at
// public/partners/examples/<id>.webp, shows under the preview.
const MAILED = [
  ['handouts', 'Handout', '8½" × 11", or your custom size'],
  ['large-print', 'Large-print handout', 'Every word at 18 points or more'],
  ['posters', 'Poster', 'Suggested 11" × 17"'],
  ['cards', 'Business cards', 'DeftBrain on the front; your name and a QR code to your page on the back'],
];
const FORMAT = { handouts: 'handout', 'large-print': 'large', posters: 'poster' };
// Where each tracked link goes; each place gets its own, so the report shows which worked.
const CHANNELS = [['Email', 'email'], ['Reminder', 'reminder'], ['Monthly newsletter', 'newsletter'], ['Website card', 'website'], ['Social posts', 'social'], ['Printed handout', 'print'], ['Poster or flier', 'poster'], ['Staff referrals', 'staff']];

function Photo({ id, label }) {
  const [shown, setShown] = useState(false);
  return <img className="px-photo" style={shown ? undefined : { display: 'none' }} src={`/partners/examples/${id}.webp`} alt={`The printed ${label.toLowerCase()}`} loading="lazy" onLoad={() => setShown(true)} />;
}

function Text({ text }) {
  return <pre className="px-copy">{text}</pre>;
}

// Each message drawn as it lands (an email, a post, a newsletter item), above
// the words to copy (owner, 2026-12-03: every item shows the finished piece).
// Addresses show as link-coloured text, not links: the preview goes nowhere.
const URL_RE = /(https?:\/\/\S+)/;
function Para({ text }) {
  return <p>{text.split(URL_RE).map((bit, i) => (i % 2 ? <span key={bit} className="px-mock-link">{bit.replace(/^https?:\/\//, '')}</span> : bit))}</p>;
}
function Mark({ partner, size }) {
  return partner.logo ? <img src={partner.logo} alt="" width={size} height={size} /> : <span className="px-mock-badge">{partner.initials}</span>;
}
// An organization's own email: its colour band, logo and name at the top; at the
// foot its logo, buttons on a colour band, and the address and unsubscribe line
// every mailing list adds (inspired by a library's newsletter, owner 2026-12-03).
function Letter({ partner, label, kicker, children }) {
  const domain = partner.website ? partner.website.replace(/^https?:\/\//, '') : '';
  const month = new Date().toLocaleDateString([], { month: 'long', year: 'numeric' });
  return (
    <article className="px-mock px-letter" aria-label={label}>
      <p className="px-letter-from"><b>{partner.name}</b>{domain && <> &lt;news@{domain}&gt;</>} · To: Members</p>
      <div className="px-letter-band" />
      <header className="px-letter-head">
        <span className="px-letter-brand"><Mark partner={partner} size={64} /><b>{partner.name}</b></span>
        <span className="px-letter-kicker">{kicker}<br /><span>{month}</span></span>
      </header>
      <div className="px-letter-body">{children}</div>
      <footer className="px-letter-foot">
        <div className="px-letter-rule" />
        <div className="px-letter-buttons">
          {partner.website && <span>Visit our website</span>}
          <span>Try it free →</span>
        </div>
        <p className="px-letter-legal">{[partner.name, ...(partner.address || [])].join(' | ')}</p>
        <p className="px-letter-legal"><u>Unsubscribe</u> | <u>Update profile</u></p>
      </footer>
    </article>
  );
}
function Mail({ partner, subject, body, kicker = 'Member news' }) {
  return (
    <Letter partner={partner} label="How the email looks" kicker={kicker}>
      <h3>{subject}</h3>
      {body.split('\n\n').map(t => <Para key={t} text={t} />)}
    </Letter>
  );
}
function Post({ partner, text, pkg }) {
  return (
    <article className="px-mock px-post" aria-label="How the post looks">
      <div className="px-mail-head"><Mark partner={partner} size={40} /><div><p><b>{partner.name}</b></p><p>Just now</p></div></div>
      <Para text={text.replace(URL_RE, '').trim()} />
      <div className="px-post-card"><div className="px-post-band" /><p className="px-post-site">deftbrain.com</p><p className="px-post-title">{pkg.title}</p><p>{pkg.intro}</p></div>
    </article>
  );
}
function NewsItem({ partner, k }) {
  const t = k.tools[0];
  if (!t) return null;
  return (
    <Letter partner={partner} label="How the newsletter item looks" kicker="Member news">
      <p className="px-news-kicker">New this month</p>
      <h3>{t.title}</h3>
      <p>{t.tagline || t.description} Free and private from {partner.name}, with no account needed.</p>
    </Letter>
  );
}
// Left to right, numbered, wrapping into rows (owner, 2026-12-03).
function Timeline({ text }) {
  return (
    <ol className="px-steps">{text.split('\n').map((line, i) => {
      const at = line.indexOf(': ');
      return <li key={line}><span className="px-step-n" aria-hidden="true">{i + 1}</span><b>{line.slice(0, at)}</b><span>{line.charAt(at + 2).toUpperCase()}{line.slice(at + 3)}</span></li>;
    })}</ol>
  );
}
const shortDate = d => new Date(`${d}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });

// A handout, large-print handout or poster, as it prints.
function PrintPreview({ format, partner, pkg, k }) {
  const poster = format === 'poster';
  return (
    <article className={`pc-handout pc-handout-${format} px-paper`} aria-label={`${poster ? 'Poster' : 'Handout'} preview`}>
      <header><b className="pc-handout-name">{partner.logo && <img src={partner.logo} alt="" width={poster ? 88 : 64} height={poster ? 88 : 64} />}{partner.name}</b><span>by DeftBrain</span></header>
      <h2>{pkg.title}</h2>
      <p className="pc-handout-intro">{pkg.intro}</p>
      {!poster && <>
        <h3>How it works</h3>
        <ol><li>Go to the address below.</li><li>Pick the tool that fits your situation and answer a few questions.</li><li>Get guidance for your situation and options to consider.</li></ol>
        <h3>What’s included</h3>
        <ul>{k.tools.map(t => <li key={t.id}><b>{t.title}</b> — {t.tagline || t.description}</li>)}</ul>
      </>}
      <div className="pc-handout-go">
        <QrCode value={k.link(poster ? 'poster' : 'print')} label={`QR code that opens ${k.page}`} download={false} />
        <p className="pc-handout-url">{k.page}</p>
      </div>
      <p>Free and private. No account needed. {partner.name} never sees what you type.</p>
      <p className="pc-handout-help">{k.help}</p>
      <footer>Guidance to widen your view, not a verdict.</footer>
    </article>
  );
}

// Business cards: DeftBrain on the front, the organization and its QR code on the back.
function CardPreview({ partner, k }) {
  return (
    <div className="px-bizcards">
      <div className="px-bizcard px-bizcard-front" aria-label="Front of the card">
        <img src="/pBrain-r.png" alt="" width="44" height="44" />
        <p className="px-bizcard-word">Deft<span>Brain</span></p>
        <p className="px-bizcard-tag">Free, private guidance for everyday situations</p>
      </div>
      <div className="px-bizcard px-bizcard-back" aria-label="Back of the card">
        <div>
          {partner.logo && <img className="px-bizcard-logo" src={partner.logo} alt="" width="40" height="40" />}
          <p className="px-bizcard-name">{partner.name}</p>
          <p className="px-bizcard-url">{k.page}</p>
          <p className="px-bizcard-help">{k.help}</p>
        </div>
        <QrCode value={k.link('print')} label={`QR code that opens ${k.page}`} download={false} />
      </div>
    </div>
  );
}

// Every pilot item, in the order of the Organizations page's list. The example
// partner (partner.sample) gets a few words of its own where a real partner's
// page would say "book" or "open yours".
export const ITEM_IDS = ['partner-page', 'website-cards', 'metrics', 'help-line', 'bandwidth', 'emails', 'scripts', 'social', 'reminder', 'newsletter', 'timeline', ...MAILED.map(m => m[0]), 'walkthrough'];
export const ITEM_TITLES = {
  'partner-page': 'Your partner home page', 'website-cards': 'Website cards', metrics: 'Your Usage Summary', 'help-line': 'Your help line at the end of every result',
  bandwidth: 'Extra bandwidth for your IP ranges', emails: 'Custom emails', scripts: 'Staff scripts', social: 'Social media posts', reminder: 'Week-4 reminder',
  newsletter: 'Newsletter copy', timeline: 'A timeline', ...Object.fromEntries(MAILED.map(m => [m[0], m[1]])), walkthrough: 'A 30-minute walkthrough with your staff',
};

// side: Edit and the copy buttons, beside the standard website card.
export function PilotItem({ id, partner, pkg, k, side }) {
  const home = `/for/${partner.id}`;
  const mailed = MAILED.find(m => m[0] === id);
  const wrap = inner => <section className="px-item">{inner}</section>;
  if (mailed) return wrap(<>
    <p>{mailed[2]}. Printed by DeftBrain and mailed to you.</p>
    {id === 'cards' ? <CardPreview partner={partner} k={k} /> : <PrintPreview format={FORMAT[id]} partner={partner} pkg={pkg} k={k} />}
    <Photo id={id} label={mailed[1]} /></>);
  switch (id) {
    case 'partner-page': return wrap(<><p>Your name, logo, colors and contact details, with the tools you chose.</p><p><Link className="org-btn org-btn-primary" to={home}>Open {partner.name}’s page →</Link></p></>);
    case 'website-cards': return wrap(<>
      <p>Ready-made cards for your website, member portal, newsletter, emails, etc.</p>
      <h3 className="px-sub">Standard</h3>
      <div className="px-card-row">
        <div className="px-card" style={{ borderColor: 'var(--partner, var(--line))' }}>
          <div className="px-card-art" aria-hidden="true">{partner.logo ? <img src={partner.logo} alt="" width="64" height="64" /> : <span>{partner.initials}</span>}</div>
          <div className="px-card-body"><h3>{k.cardTitle}</h3><p>{k.cardSentence}</p><span className="px-card-btn">{k.cardButton} →</span><p className="px-card-fine">Free and private, from {partner.name} and DeftBrain</p></div>
        </div>
        {side}
      </div>
      {/* Large: a wide, short banner (owner, 2026-12-03). */}
      <h3 className="px-sub">Large</h3>
      <div className="px-card px-card-banner" style={{ borderColor: 'var(--partner, var(--line))' }}>
        <div className="px-card-art" aria-hidden="true">{partner.logo ? <img src={partner.logo} alt="" width="72" height="72" /> : <span>{partner.initials}</span>}</div>
        <div className="px-card-body"><h3>{k.cardTitle}</h3><p>{k.cardSentence}</p><p className="px-card-fine">Free and private, from {partner.name} and DeftBrain</p></div>
        <div className="px-card-go"><span className="px-card-btn">{k.cardButton} →</span></div>
      </div></>);
    case 'metrics': return wrap(<>
      <p>Monthly totals of visits and tools used. Totals only: nobody’s questions or answers.</p>
      <p><Link className="org-btn org-btn-primary" to={`${home}/metrics`}>{partner.sample ? 'See the example Usage Summary →' : 'Open your Usage Summary →'}</Link></p>
      {partner.sample && <p>A consortium also gets one report across all its members: <Link className="org-text-link" to="/for/example-union/metrics">see the example consortium’s report →</Link></p>}
      <h3 className="px-sub">Your tracked links</h3>
      <p>Each place gets its own link, so the report shows which one worked. Nothing in these links identifies a person.</p>
      <Text text={CHANNELS.map(([label, ch]) => `${label}: ${k.link(ch)}`).join('\n')} /></>);
    case 'help-line': return wrap(<>
      <p>Anyone who arrives through your page sees this under every result, on screen and in print.</p>
      <div className="px-card-row">
      <aside className="px-help" aria-label={`Example: talk it through with someone at ${partner.name}`}>
        <p className="px-help-title">Want to talk it through with someone at {partner.name}?</p>
        <ul>{partner.contacts.map(ct => (
          <li key={`${ct.label}${ct.phone || ''}${ct.url || ''}`}>
            <span aria-hidden="true">{ct.url && !ct.phone ? '🔗 ' : '📞 '}</span>{ct.label}
            {ct.phone && <> <b>{ct.phone}</b></>}{ct.url && <> <b>{ct.urlText || ct.url.replace(/^https?:\/\//, '')}</b></>}{ct.hours && <> · {ct.hours}</>}
          </li>
        ))}</ul>
      </aside>
      {side}
      </div></>);
    case 'bandwidth': return wrap(<>{partner.sampleNetworks ? <>
      <p>Visits from these networks get extra capacity, so staff and members on {partner.name}’s computers never wait in a queue.</p>
      <table className="px-table"><thead><tr><th scope="col">Network</th><th scope="col">IP range</th><th scope="col">Status</th></tr></thead>
        <tbody>{partner.sampleNetworks.map(([where, range, since]) => <tr key={range}><th scope="row">{where}</th><td><code>{range}</code></td><td>✅ Active since {shortDate(since)}</td></tr>)}</tbody></table>
    </> : <p>Visits from your organization’s own networks get extra capacity, so staff and anyone using your computers never wait in a queue. We set it up with your IT team: send your public IP ranges to <a className="org-text-link" href="mailto:orgs@DeftBrain.com">orgs@DeftBrain.com</a>.</p>}</>);
    case 'emails': return wrap(<><Mail partner={partner} subject={k.longEmail.split('\n')[0].replace(/^Subject: /, '')} body={k.longEmail.split('\n\n').slice(1).join('\n\n')} /><h3 className="px-sub">The words, to copy</h3><Text text={k.longEmail} /><h3 className="px-sub">The short version</h3><Text text={k.shortEmail} /></>);
    case 'scripts': return wrap(<><p>Two sentences your front-line staff can say out loud.</p><Text text={k.script} /></>);
    case 'social': return wrap(<><Post partner={partner} text={k.social} pkg={pkg} /><h3 className="px-sub">The words, to copy</h3><Text text={k.social} /></>);
    case 'reminder': return wrap(<><p>A second message about a month after launch, for anyone who missed the first.</p><Mail partner={partner} subject={`Reminder: ${pkg.title}`} body={k.reminder} kicker="A reminder" /><h3 className="px-sub">The words, to copy</h3><Text text={k.reminder} /></>);
    case 'newsletter': return wrap(<><p>A short item for each month after launch, one tool at a time.</p><NewsItem partner={partner} k={k} /><h3 className="px-sub">Every month’s item, to copy</h3><Text text={k.blurbs} /></>);
    case 'timeline': return wrap(<><Timeline text={k.timeline} /><h3 className="px-sub">The words, to copy</h3><Text text={k.timeline} /></>);
    case 'walkthrough': return wrap(<>
      {partner.sampleWalkthrough
        ? <div className="px-booked"><p className="px-booked-tag">✅ Booked</p>{partner.sampleWalkthrough.map(line => <p key={line}>{line}</p>)}</div>
        : <p>To book a time, email <a className="org-text-link" href="mailto:orgs@DeftBrain.com">orgs@DeftBrain.com</a>.</p>}
      <h3 className="px-sub">Agenda</h3>
      <ol className="px-agenda">
        <li>What DeftBrain is, and what it isn’t: guidance, not decisions (5 minutes)</li>
        <li>Your page and your tools, opened live (10 minutes)</li>
        <li>What to say at the desk, with the staff script (10 minutes)</li>
        <li>Privacy questions, and where your help line appears (5 minutes)</li>
      </ol></>);
    default: return null;
  }
}
