// The wording of the pilot's messages, filled in for one partner: the Admin
// pages (PartnerAdmin.js → PilotItem in PartnerExamples.js) for real partners
// and for the example partner site.
export const SITE = 'deftbrain.com';

export function kitTexts({ pkg, name, slug, helpText = '', phone = '', byId, sample = false }) {
  const page = `${SITE}/for/${slug}`;
  const link = ch => `https://${page}?ref=${slug}-${ch}`;
  const help = [helpText.trim() || `For decisions, talk to ${name}.`, phone.trim()].filter(Boolean).join(' ');
  const tools = pkg.tools.map(id => byId[id]).filter(Boolean);
  const toolLines = tools.map(t => `• ${t.title}: ${t.tagline || t.description}`).join('\n');

  const shortEmail = `${pkg.intro}\n\n${name} now offers free, private guidance from DeftBrain. No account needed, and we never see what you type.\n\nStart here: ${link('email')}\n\n${help}`;
  const longEmail = `Subject: New from ${name}: ${pkg.title}\n\n${pkg.intro}\n\n${name} now offers free, private guidance from DeftBrain. It takes a few minutes, there's no account to create, and ${name} never sees what you type.\n\nWhat's included:\n${toolLines}\n\nStart here: ${link('email')}\n\nIt's a starting point, not a decision. ${help}`;
  const reminder = `A reminder from ${name}: ${pkg.title}.\n\n${pkg.intro} It's free and private, with no account needed.\n\n${link('reminder')}`;
  const script = `"If you're not sure about this, there's a free guide on our website called '${pkg.title}'. It asks a few questions and helps you see your options, and we never see what you type."\n\nThen point them to ${page}.`;
  const social = `${pkg.intro} ${name} now offers free, private guidance from DeftBrain, with no account needed. ${link('social')}`;
  // One short blurb a month, one tool each, for a newsletter or e-statement message.
  const blurbs = tools.map((t, i) => `Month ${i + 1}: ${t.title}\n${t.tagline || t.description} Free and private from ${name}, with no account needed. ${link('newsletter')}`).join('\n\n');
  // The finished example fills in what a real launch would: an owner for each step and where it goes.
  const timeline = sample
    ? `Week 0, Monday: member communications lead approves all copy and where each piece will appear, after compliance signs off on the help line sentence\nWeek 0, Thursday: DeftBrain checks the final wording and the tracked links\nLaunch day (Tuesday, week 1): newsletter goes out with the long email; website card goes live on the Help & Security page; handouts at every branch teller line and drive-through\nWeek 1: branch managers brief tellers and the call center with the staff script at the morning huddle\nWeek 2: social post on the credit union's usual channels\nWeek 4: reminder in the e-statement message area\nEach month, from the 1st: member communications lead opens the monthly Usage Summary\nDay 45 (pilot): midpoint check with DeftBrain; move a handout or swap a tool if the numbers say so\nDay 75 (pilot): renewal conversation, with the usage so far\nDay 90 (pilot): final report; keep, change or stop`
    : `Week 0: approve all copy and where each piece will appear (owner: ____, approved on: ____)\nLaunch day: send the email, publish the website card, put out handouts\nWeek 1: brief front-line staff with the staff script\nWeek 4: send the reminder\nEach month, from the 1st: open your monthly Usage Summary\nDay 45 (pilot): midpoint check with DeftBrain; change where something appears or swap a tool if the numbers say so\nDay 75 (pilot): renewal conversation, with the usage so far\nDay 90 (pilot): final report; keep, change or stop`;
  // The website card's three editable lines; the link, logo and "free and private" line are fixed.
  return { page, link, help, tools, shortEmail, longEmail, reminder, cardTitle: pkg.title, cardSentence: pkg.intro, cardButton: 'Get started', script, social, blurbs, timeline };
}

// The website card as HTML to paste into a website, portal or email (owner,
// 2026-12-03: one "Copy embed code" button in place of the text and iframe).
// Inline styles only, so it looks the same wherever it lands; the partner's
// words are escaped.
const esc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// large: a wide, short banner with the button at the end (owner, 2026-12-03).
export function cardEmbed(partner, k, large = false) {
  const accent = partner.accent || '#165b9a';
  // An upload the Admin page holds inline is served from its own address; embed code needs that.
  const src = /^data:/.test(partner.logo || '') ? `/api/partner-logo?partner=${encodeURIComponent(partner.id)}` : partner.logo;
  const logo = size => (src ? `<img src="https://${SITE}${src.replace(/&/g, '&amp;')}" alt="" width="${size}" height="${size}" style="flex:none;display:block">` : '');
  const button = pad => `<a href="${k.link('website')}" style="display:inline-block;padding:${pad};border-radius:999px;background:${accent};color:#fff;font-weight:800;text-decoration:none;white-space:nowrap">${esc(k.cardButton)} →</a>`;
  const fine = `<p style="margin:10px 0 0;font-size:13px;color:#5c5650">Free and private, from ${esc(partner.name)} and DeftBrain</p>`;
  const box = w => `display:flex;flex-wrap:wrap;align-items:center;max-width:${w}px;border:2px solid ${accent};border-radius:16px;background:#fff;color:#1f2a33;font-family:system-ui,-apple-system,'Segoe UI',sans-serif`;
  if (large) {
    return `<div style="${box(1000)};gap:16px 28px;padding:16px 28px">${logo(72)}<div style="flex:1 1 320px">`
      + `<p style="margin:0 0 4px;font-size:22px;font-weight:800;line-height:1.2">${esc(k.cardTitle)}</p>`
      + `<p style="margin:0;font-size:16px;line-height:1.45">${esc(k.cardSentence)}</p>${fine}</div>${button('12px 24px')}</div>`;
  }
  return `<div style="${box(520)};gap:16px;padding:18px">${logo(64)}<div style="flex:1 1 220px">`
    + `<p style="margin:0 0 8px;font-size:19px;font-weight:800;line-height:1.2">${esc(k.cardTitle)}</p>`
    + `<p style="margin:0 0 14px;font-size:15px;line-height:1.5">${esc(k.cardSentence)}</p>${button('8px 16px')}${fine}</div></div>`;
}
