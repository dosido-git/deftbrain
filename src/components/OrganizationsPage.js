import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { revealSection } from '../utils/revealSection';
import SiteHeader from './SiteHeader';
import { useTheme } from '../hooks/useTheme';
import { useDocumentHead } from '../hooks/useDocumentHead';
import { TOOL_COUNT_LABEL } from '../data/toolCount';
import { SCRAMBLE_COLORS, SCRAMBLE_SCALE, SCRAMBLE_TILT } from './HomeIntro';
import { usePricingAccess, PricingGate, PricingResult } from './OrgPricingPage';
import './OrganizationsPage.css';

const MOMENTS = [
  "I don't understand this lease.",
  'How do I fight this parking ticket?',
  'I have to give a toast on Saturday.',
  'I need to have a difficult conversation.',
  'Am I paying too much?',
  "What am I supposed to do next?",
];

// Starts with the situations in the paragraph above it (bill, conversation,
// message, purchase), then a few more.
const SHOWCASE_IDS = ['MarkupDetective','ConflictCoach','DecoderRing','UpsellShield','DoctorVisitTranslator','ComplaintEscalationWriter','TripRecon','Mend'];

// Each `key` is also the section's id, so outreach can link straight to it
// (deftbrain.com/organizations#libraries). Owner copy 2026-11-29; the libraries text is a draft awaiting owner review,
// as are health care and unions (added 2026-12-03 from the consortia shortlist).
const AUDIENCES = [
  { key:'credit-unions', icon:'🏦', eyebrow:'Banks and credit unions',
    paras:['Important financial decisions are usually made far from the branch: weighing dealer add-ons, comparing repair quotes, wondering why an alert says an account is locked.',
      'Give members practical help with money questions and the everyday problems around them.',
      'DeftBrain guides them through these situations and many others. Help is always available and, when they need a person, your service line is too.'],
    tools:['ScamRadar','BillRescue','BuyWise','UpsellShield','QuoteCheck','MarkupDetective','MoneyDiplomat','ContractDecoder','FakeReviewDetective'] },
  { key:'libraries', icon:'📚', eyebrow:'Libraries',
    paras:['Patrons bring questions the catalog can’t answer: a dense letter from an insurer, a standoff with a roommate, a word on the tip of the tongue, a story that won’t get started.',
      'DeftBrain carries the spirit of the reference desk into the hours and places it can’t reach, with practical guidance for everyday puzzles.',
      'It’s there after closing time, with your library a click or a call away.'],
    tools:['ResearchDecoder','PlainTalk','TipOfTongue','DocumentDetective','Bookmark','SignalVsNoise','RoommateCourt','HistoryToday','NameStorm'] },
  { key:'education', icon:'🎓', eyebrow:'Higher education',
    paras:['Faculty, staff and students carry a lot outside the classroom and office: a roommate standoff, a hard conversation with an advisor, a first lease, a week of bad sleep.',
      'DeftBrain supports academic communities in the places that are easy to overlook: time, relationships, home and daily life, and much more.',
      'Offer students, faculty and staff practical guidance for life’s awkward, confusing and curious moments, with your counseling center or help desk a click away.'],
    tools:['LeaseTrapDetector','ConceptCoach','MentalHealthNavigator','RoommateCourt','TaskAvalancheBreaker','FocusPocus','SkillGapMap','ArgueSmarter','LaundroMat'] },
  { key:'health', icon:'🏥', eyebrow:'Health care',
    paras:['A visit raises questions that keep coming after the patient leaves: what the doctor meant, what to ask next time, how to read a bill or a benefits statement.',
      'DeftBrain helps patients and members get ready for appointments, understand what they were told and sort out the paperwork around their care. It’s guidance for the conversation, not medical advice.',
      'Hospitals, health centers and health plans can offer it with your nurse line or member services a click or a call away.'],
    tools:['DoctorVisitPrep','DoctorVisitTranslator','ProcedureProbe','MentalHealthNavigator','BillRescue','PlainTalk','ResearchDecoder','GriefGuide','SleepArchitect'] },
  { key:'community', icon:'🏘️', eyebrow:'Community organizations',
    paras:['Community organizations are often expected to do everything.',
      `Few can do it all. DeftBrain fills the gaps with ${TOOL_COUNT_LABEL} ways to work through everyday situations: a confusing bill, a lease to sign, a scam that looks real, a doctor’s visit to get ready for.`,
      'DeftBrain is there whenever it’s needed, with your organization’s helpline close by.'],
    tools:['PaperworkPath','RentersDepositSaver','TicketTackler','ScamRadar','WhatsThatMean','DoctorVisitTranslator','ComplaintEscalationWriter','BillRescue','PlainTalk'] },
  { key:'unions', icon:'🤝', eyebrow:'Unions',
    paras:['Members turn to their union for more than the contract: a raise to ask for, a hard conversation at work, a lease to sign, a bill that doesn’t add up.',
      'DeftBrain gives members a private place to think things through first, so they arrive at the conversation, the purchase or the form knowing their options.',
      'Your union’s name is on it, so members know who provided it, with your steward or member hotline close by.'],
    tools:['DifficultTalkCoach','ConflictCoach','ContractDecoder','MoneyDiplomat','BillRescue','LeaseTrapDetector','PaperworkPath','ScamRadar','SkillGapMap'] },
  { key:'employers', icon:'🏢', eyebrow:'Employers',
    paras:['Unresolved challenges at home can have an outsize effect on work.',
      'DeftBrain is an always-available resource you can offer alongside existing benefits. It helps employees smooth out the wrinkles in their lives, so they can bring more focus to work.',
      'Your company’s name is on it, so employees know who provided it, with your EAP or HR contact close by.'],
    tools:['DifficultTalkCoach','MoneyDiplomat','BragSheetBuilder','ConflictCoach','MeetingHijackStopper','EmailUrgencyTriager','SocialBatteryAdvisor','DoctorVisitPrep','VelvetHammer'] },
];

// The 90-day pilot (owner copy, 2026-11-29). No links in the list (owner,
// 2026-12-03): a prospect reads what a partnership is first, then opens the
// example partner site under it (EXAMPLE), where every item is finished.
// Keep the prospect handout in step (docs/marketing/organizations).
const EXAMPLE = '/for/example-cu/admin';
const PILOT_GROUPS = [
  ['Create', [
    'A partner home page at DeftBrain.com/for/your-name with your branding & contact info, featuring your selection of up to 10 tools that best fit your community’s needs',
    'Website cards to display on your sites, posts, emails and newsletters',
    'A Usage Summary with monthly totals of visits and tools used',
    'For consortia, a combined Usage Summary across all members',
  ]],
  ['Add', [
    'Your help line details at the end of every DeftBrain result for anyone who arrives through your page',
    "Extra bandwidth for your IP ranges to ensure the best experience for your community",
  ]],
  ['Prepare', [
    'Custom emails, social media and newsletter posts for you to send',
    'Scripts for your staff to use',
    'Week-4 email reminders, newsletter copy',
    'A rollout timeline',
  ]],
  ['Send you', [
    'Handouts (8½" × 11" or your custom size)',
    'Large-print handouts',
    'Posters (suggested 11" × 17")',
    'DeftBrain business cards with a QR code to your partner page',
  ]],
  ['Schedule', [
    'A 30-minute walkthrough with your staff',
  ]],
];

// Posts to /api/pricing-request (backend/routes/pricing-request.js), which mails
// orgs@ with Reply-To set to the visitor. Keep ORG_TYPES in step with its TYPES.
const ORG_TYPES = ['Credit union or bank', 'Library', 'College or university', 'Hospital or health center', 'Health plan or insurer', 'Government agency', 'Community organization', 'Employer', 'Union', 'Consortium or network', 'Other'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function PricingForm() {
  const [types, setTypes] = useState([]);
  const toggle = t => setTypes(v => (v.includes(t) ? v.filter(x => x !== t) : [...v, t]));
  const [count, setCount] = useState('');
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState('idle'); // idle | sending | sent | bademail | nocount | failed
  const thanksRef = useRef(null);
  const submit = async e => {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim())) { setStatus('bademail'); return; }
    if (!(Math.floor(Number(count)) >= 1)) { setStatus('nocount'); return; }
    setStatus('sending');
    try {
      const res = await fetch('/api/pricing-request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ types, count, email: email.trim() }),
      });
      if (!res.ok) { setStatus(res.status === 400 ? ((await res.json().catch(() => ({}))).error === 'count' ? 'nocount' : 'bademail') : 'failed'); return; }
      setStatus('sent');
      setTimeout(() => thanksRef.current?.focus(), 120);
    } catch (_) {
      setStatus('failed');
    }
  };
  if (status === 'sent') return <p className="org-quote org-quote-thanks" ref={thanksRef} tabIndex={-1} role="status">Thank you. We’ll be in touch soon.</p>;
  return (
    <form className="org-quote" onSubmit={submit} noValidate aria-labelledby="org-pricing-title">
      <label className="org-quote-wide org-quote-email">Professional email<input type="email" value={email} onChange={e => { setEmail(e.target.value); if (status === 'bademail') setStatus('idle'); }} autoComplete="email" placeholder="name@yourorganization.org" aria-invalid={status === 'bademail'} /></label>
      <fieldset className="org-quote-wide org-quote-types"><legend>Organization type (choose all that apply)</legend>
        {ORG_TYPES.map(t => <label key={t}><input type="checkbox" checked={types.includes(t)} onChange={() => toggle(t)} />{t}</label>)}
      </fieldset>
      <label className="org-quote-wide org-quote-count">How many organizations or branches?<input type="number" min="1" inputMode="numeric" value={count} onChange={e => { setCount(e.target.value); if (status === 'nocount') setStatus('idle'); }} placeholder="1" required aria-required="true" aria-invalid={status === 'nocount'} /></label>
      {status === 'bademail' && <p className="org-quote-wide org-quote-error" role="alert">Enter your professional email address.</p>}
      {status === 'nocount' && <p className="org-quote-wide org-quote-error" role="alert">Enter how many organizations or branches.</p>}
      {status === 'failed' && <p className="org-quote-wide org-quote-error" role="alert">That didn’t go through. Try again, or write to <a href="mailto:orgs@deftbrain.com">orgs@DeftBrain.com</a>.</p>}
      <div className="org-quote-wide org-quote-send">
        <button type="submit" className="org-btn org-btn-primary" disabled={status === 'sending'}>{status === 'sending' ? 'Sending…' : 'Submit'}</button>
      </div>
    </form>
  );
}

export function ToolMiniCard({ tool }) {
  if (!tool) return null;
  return (
    <Link className="org-tool-card" to={`/${tool.id}`}>
      <img src={`/scramble/${tool.id}.webp`} alt="" loading="lazy" />
      <div><h3>{tool.title}</h3><p>{tool.tagline || tool.description}</p><span>Try this tool →</span></div>
    </Link>
  );
}

export default function OrganizationsPage({ allTools = [] }) {
  const byId = useMemo(() => Object.fromEntries(allTools.map(t => [t.id, t])), [allTools]);
  const showcase = SHOWCASE_IDS.map(id => byId[id]).filter(Boolean);

  // Arriving on a #section (and Back to where you were) is RouteFocus's job.

  // The audience tab: from #<key> in the address, else the first.
  const keyOf = h => (AUDIENCES.some(a => a.key === h) ? h : null);
  const [aud, setAud] = useState(() => (typeof window !== 'undefined' && keyOf(window.location.hash.slice(1))) || AUDIENCES[0].key);
  const tabRefs = useRef([]);
  useEffect(() => {
    const onHash = () => { const k = keyOf(window.location.hash.slice(1)); if (k) setAud(k); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const pick = (key, reveal = true) => {
    setAud(key);
    window.history.replaceState(window.history.state, '', `#${key}`);
    // The panel starts right under the tabs: when its top is already on screen,
    // move focus there without scrolling, so the tabs stay in view for the next pick.
    if (reveal) setTimeout(() => {
      const el = document.getElementById(`org-panel-${key}`);
      if (!el) return;
      const top = el.getBoundingClientRect().top;
      if (top >= 0 && top < window.innerHeight * 0.6) el.focus({ preventScroll: true });
      else revealSection(el);
    }, 120);
  };
  // ←/→ (mirrored right-to-left), Home and End move along the tabs.
  const onTabKey = (e, i) => {
    const rtl = document.documentElement.dir === 'rtl';
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[e.key];
    const next = step ? (i + step + AUDIENCES.length) % AUDIENCES.length : e.key === 'Home' ? 0 : e.key === 'End' ? AUDIENCES.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    pick(AUDIENCES[next].key, false);
    tabRefs.current[next]?.focus();
  };

  const { isDark, toggleTheme } = useTheme();
  const pricing = usePricingAccess();
  // Same head as scripts/prerender.js STATIC_PAGES.organizations — keep in sync.
  useDocumentHead({
    title: 'For Organizations — Practical Everyday Guidance',
    description: 'Practical guidance for the people you serve, whenever they’re unsure where to start: a contract to sign, a conflict at work, a parking ticket.',
    canonicalPath: '/organizations',
  });
  // The sand page color reaches the body (and overscroll) through a class;
  // src/styles/index.css gives it its light and dark values.
  useEffect(() => {
    document.body.classList.add('db-sand-page');
    return () => { document.body.classList.remove('db-sand-page'); };
  }, []);

  return (
    <main className="org-page">
      {/* The shared site header (SiteHeader.js, 2026-10-04). */}
      <SiteHeader isDark={isDark} onToggleTheme={toggleTheme} showCurrency={false} />

      <section className="org-hero org-shell">
        <div className="org-signin"><Link to="/partners/sign-in">Partner sign-in →</Link></div>
        <div className="org-kicker">DEFTBRAIN FOR ORGANIZATIONS</div>
        <h1>Practical guidance for the people you serve, wherever they seek direction.</h1>
        <div className="org-actions"><span>No AI expertise required.</span></div>
        <div className="org-moments" aria-label="Examples of everyday questions">
          {MOMENTS.map((m,i) => <div key={m} className={`org-moment m${i+1}`}>“{m}”</div>)}
        </div>
        <h2 className="org-moments-caption">These are the types of moments DeftBrain was built for.</h2>
      </section>

      <section className="org-section org-shell org-intro">
        <div className="org-section-heading wide"><div className="org-kicker">EVERYDAY ASSISTANCE</div><h2>Help that doesn't fit neatly into a benefits category.</h2><p>People bring the rest of their lives with them—to work, to school, to the library, and everywhere else. A confusing bill. A difficult conversation. A suspicious message. A major purchase. DeftBrain guides them through such moments.</p></div>
        <div className="org-tool-grid">{showcase.map(t => <ToolMiniCard key={t.id} tool={t} />)}</div>
      </section>

      <section className="org-section org-soft">
        <div className="org-shell">
          <div className="org-section-heading centered"><h2>Simple and diverse enough for <em>everyone</em> to use.</h2></div>
          <div className="org-steps">
            <article><b>1</b><h3>Select a tool to fit the situation.</h3><p>No prompt writing. No figuring out what to ask.</p></article>
            <article><b>2</b><h3>Answer a few thoughtful questions.</h3><p>DeftBrain asks for the information that matters.</p></article>
            <article><b>3</b><h3>Done!</h3><p>Clear thinking, useful questions, and real options to weigh.</p></article>
          </div>
        </div>
      </section>

      <section className="org-section org-soft" aria-labelledby="org-who-title">
        <div className="org-shell">
          <div className="org-section-heading centered"><h2 id="org-who-title">Built for organizations that help people.</h2></div>
          {/* Tabs, one description at a time (owner, 2026-12-03): with all five in a
              row, everyone but employers scrolled past the others to reach the pilot.
              #<key> in the address opens that tab and lands on the tab itself
              (the tab carries the id; its description is org-panel-<key>). */}
          <div className="org-tabs" role="tablist" aria-label="Kinds of organization">{AUDIENCES.map((a, i) => (
            <button key={a.key} ref={el => { tabRefs.current[i] = el; }} type="button" role="tab" id={a.key} aria-controls={`org-panel-${a.key}`}
              aria-selected={a.key === aud} tabIndex={a.key === aud ? 0 : -1} onClick={() => pick(a.key)} onKeyDown={e => onTabKey(e, i)}>
              <span aria-hidden="true">{a.icon}</span>{a.eyebrow}
            </button>
          ))}</div>
        </div>
      </section>

      {AUDIENCES.map(a => {
        return (
          <section key={a.key} id={`org-panel-${a.key}`} tabIndex={-1} hidden={a.key !== aud} role="tabpanel" className="org-section org-aud" aria-labelledby={a.key}>
            <div className="org-shell">
              <span className="org-aud-icon" aria-hidden="true">{a.icon}</span>
              <h2 className="org-kicker" id={`org-aud-${a.key}`}>{a.eyebrow.toUpperCase()}</h2>
              <div className="org-aud-paras">{a.paras.map((t, k) => <p key={k}>{t}</p>)}</div>
              {/* The home page's Tool Scramble look, smaller; picture preview on hover or keyboard focus only, a tap just opens the tool. */}
              <p className="org-scramble-label">Suggested tools for your community:</p>
              <div className="org-scramble">{a.tools.map(id => byId[id]).filter(Boolean).map((t, j) => (
                <Link key={t.id} to={`/${t.id}`} className="org-scramble-item" style={{ '--accent': SCRAMBLE_COLORS[j % SCRAMBLE_COLORS.length], '--scale': SCRAMBLE_SCALE[j % SCRAMBLE_SCALE.length], '--tilt': `${SCRAMBLE_TILT[j % SCRAMBLE_TILT.length]}deg` }}>
                  <span className="org-scramble-name">{t.title}</span>
                  <span className="org-scramble-pop" aria-hidden="true"><img src={`/scramble/${t.id}.webp`} alt="" loading="lazy" onError={e => { e.currentTarget.parentElement.style.display = 'none'; }} /><b>{t.tagline}</b></span>
                </Link>
              ))}</div>
              <p className="org-list-link"><a className="org-btn org-btn-primary org-btn-catalog" href="/all-tools">View the catalog</a></p>
            </div>
          </section>
        );
      })}

      <section className="org-section org-shell org-privacy">
        <div className="org-section-heading"><div className="org-kicker">PRIVACY BY DESIGN</div><h2>Private for them. Informative for you.</h2><p className="org-privacy-lead">What someone asks DeftBrain is their business.</p></div>
        <div className="org-privacy-table"><div><h3>Individual</h3><p>Questions <strong>Private</strong></p><p>Answers <strong>Private</strong></p><p>Tool results <strong>Private</strong></p></div><div><h3>Organization</h3><p>Overall adoption <strong>Aggregate</strong></p><p>Popular categories <strong>Aggregate</strong></p><p>Usage trends <strong>Aggregate</strong></p></div></div>
      </section>

      <section className="org-section org-shell org-pilot org-pilot-single" id="pilot">
        <div className="org-pilot-center"><h2>Try a 90-day pilot.</h2>
          <div className="org-pilot-body">
            <p className="org-pilot-we">For each organization, or each member of a consortium, we:</p>
            <dl className="org-pilot-groups">{PILOT_GROUPS.map(([verb, items]) => (
              <React.Fragment key={verb}>
                <dt>{verb}:</dt>
                <dd><ul>{items.map(text => <li key={text}>{text}</li>)}</ul></dd>
              </React.Fragment>
            ))}</dl>
            <p className="org-pilot-credit">The pilot fee counts in full toward your first full year.</p>
            {/* Opens in a new tab, so the visitor keeps their place here (owner, 2026-11-29). */}
            <p className="org-pilot-example"><a className="org-btn org-btn-primary" href={EXAMPLE} target="_blank" rel="noopener noreferrer">See an example partner site →<span className="sr-only"> (opens in a new tab)</span></a></p>
          </div>
        </div>
      </section>


      <section className="org-section org-soft org-pricing" id="pricing" aria-labelledby="org-pricing-title">
        <div className="org-shell">
          {/* Prices are not public (owner, 2026-11-26): they open in this section with an access code (OrgPricingPage.js). */}
          <div className="org-section-heading wide"><h2 id="org-pricing-title">Pricing</h2><div className="org-pricing-intro"><p>Please complete the form using your professional address. We will send you an access code to view pricing information.</p>{pricing.pricing && <PricingGate access={pricing} />}</div></div>
          <PricingResult access={pricing} />
          {!pricing.pricing && <PricingForm />}
          {/* The code box comes after the form: you fill in the form first, the code arrives later (owner, 2026-11-30). */}
          {!pricing.pricing && <div className="org-code-below"><PricingGate access={pricing} /></div>}
        </div>
      </section>

      <section className="org-final"><div className="org-shell"><h2>There's almost always more than one way forward.</h2><p>DeftBrain helps people discover possibilities.</p><a className="org-btn org-btn-light" href="mailto:Org@deftbrain.com?subject=DeftBrain%20for%20Organizations">Bring DeftBrain to your organization →</a></div></section>
    </main>
  );
}
