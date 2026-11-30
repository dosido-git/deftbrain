// The launch kit's wording, filled in for one partner. Shared by the Partner
// Center's launch kit and the branded examples page (PartnerExamples.js), so the
// two never say different things.
export const SITE = 'deftbrain.com';

export function kitTexts({ pkg, name, slug, helpText = '', phone = '', byId, sample = false }) {
  const page = `${SITE}/for/${slug}`;
  const link = ch => `https://${page}?ref=${slug}-${ch}`;
  const help = [helpText.trim() || `For decisions, talk to ${name}.`, phone.trim()].filter(Boolean).join(' ');
  const tools = pkg.tools.map(id => byId[id]).filter(Boolean);
  const toolLines = tools.map(t => `• ${t.title}: ${t.tagline || t.description}`).join('\n');

  const shortEmail = `${pkg.intro}\n\n${name} now offers free, private guidance from DeftBrain. No account needed, and we never see what you type.\n\nStart here: ${link('email')}\n\n${help}`;
  const longEmail = `Subject: New from ${name}: ${pkg.title}\n\n${pkg.intro}\n\n${name} now offers free, private guidance from DeftBrain. You answer a few questions and see what matters, what your options are and what to ask next. It takes a few minutes, there's no account to create, and ${name} never sees what you type.\n\nWhat's included:\n${toolLines}\n\nStart here: ${link('email')}\n\nIt's a starting point, not a decision. ${help}`;
  const reminder = `A reminder from ${name}: ${pkg.title}.\n\n${pkg.intro} It's free and private, with no account needed.\n\n${link('reminder')}`;
  const card = `Title: ${pkg.title}\nSentence: ${pkg.intro}\nButton: Get started\nLink: ${link('website')}\nImage alt text: ${pkg.title}, free guidance from ${name} and DeftBrain`;
  const script = `"If you're not sure about this, there's a free guide on our website called '${pkg.title}'. It asks a few questions and helps you see your options, and we never see what you type."\n\nThen point them to ${page}.`;
  const social = `${pkg.intro} ${name} now offers free, private guidance from DeftBrain, with no account needed. ${link('social')}`;
  // The link under the frame is the fallback: if the frame is blocked (an
  // address not switched on yet, a strict browser) or cramped on a phone,
  // people still reach the page.
  const embed = `<iframe src="${link('embed')}" title="${pkg.title}, from ${name}" loading="lazy" style="width:100%;height:900px;border:0"></iframe>\n<p><a href="${link('embed')}" target="_blank" rel="noopener">Open ${pkg.title} in a new tab</a></p>`;
  // One short blurb a month, one tool each, for a newsletter or e-statement message.
  const blurbs = tools.map((t, i) => `Month ${i + 1}: ${t.title}\n${t.tagline || t.description} Free and private from ${name}, with no account needed. ${link('newsletter')}`).join('\n\n');
  // The finished example fills in what a real launch would: an owner for each step and where it goes.
  const timeline = sample
    ? `Week 0, Monday: member communications lead approves all copy and where each piece will appear, after compliance signs off on the help line sentence\nWeek 0, Thursday: DeftBrain checks the final wording and the tracked links\nLaunch day (Tuesday, week 1): newsletter goes out with the long email; website card goes live on the Help & Security page; handouts at every branch teller line and drive-through\nWeek 1: branch managers brief tellers and the call center with the staff script at the morning huddle\nWeek 2: social post on the credit union's usual channels\nWeek 4: reminder in the e-statement message area\nEach month, from the 1st: member communications lead opens the monthly usage report\nDay 45 (pilot): midpoint check with DeftBrain; move a handout or swap a tool if the numbers say so\nDay 75 (pilot): renewal conversation, with the usage so far\nDay 90 (pilot): final report; keep, change or stop`
    : `Week 0: approve all copy and where each piece will appear (owner: ____, approved on: ____)\nLaunch day: send the email, publish the website card, put out handouts\nWeek 1: brief front-line staff with the staff script\nWeek 4: send the reminder\nEach month, from the 1st: open your monthly usage report\nDay 45 (pilot): midpoint check with DeftBrain; change where something appears or swap a tool if the numbers say so\nDay 75 (pilot): renewal conversation, with the usage so far\nDay 90 (pilot): final report; keep, change or stop`;
  return { page, link, help, tools, shortEmail, longEmail, reminder, card, script, social, embed, blurbs, timeline };
}
