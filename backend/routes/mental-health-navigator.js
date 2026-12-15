// mental-health-navigator.js
const express = require('express');
const router = express.Router();
const { callClaudeWithRetry, withLanguage, withLocaleContext } = require('../lib/claude');
const { MODELS } = require('../lib/models');
const { rateLimit, DEFAULT_LIMITS } = require('../lib/rateLimiter');

const { checkConsistency, stringFields } = require('../lib/outputGuard');
const { researchFacts, checkWorldFacts } = require('../lib/worldFacts');
const { answer, onlyKeys, planFirst, planNote } = require('../lib/progressive');
const AREA_LABELS = {
  anxiety:      'anxiety / excessive worry',
  mood:         'low mood / depression',
  stress:       'stress / burnout',
  trauma:       'trauma / difficult past events',
  grief:        'grief / loss',
  addiction:    'addiction / compulsive habits',
  eating:       'eating or body image concerns',
  sleep:        'sleep problems',
  work:         'work / career stress',
  relationship: 'relationship difficulties',
  identity:     'identity / life direction / purpose',
  parenting:    'parenting / family challenges',
  medication:   'seeking diagnosis or medication support',
  general:      'general or unclear',
};

const TRIED_LABELS = {
  nothing:    'nothing yet',
  therapy:    'therapy or counseling',
  gp:         'GP / primary care doctor',
  medication: 'psychiatric medication',
  self_help:  'self-help books, apps, or online resources',
  crisis:     'crisis services',
};

const BARRIER_LABELS = {
  cost:       'cost / affordability',
  waitlists:  'long waitlists',
  stigma:     'stigma or privacy concerns',
  access:     'access or location barriers',
  language:   'language or cultural fit',
  unsure:     'not knowing where to start',
  none:       '',
};

router.post('/mental-health-navigator/stream', rateLimit(DEFAULT_LIMITS), async (req, res) => {
  const { situationAreas, freeform, triedBefore, barriers, country, userLanguage, userLocale, userCurrency, userRegion } = req.body;

  const areaList    = Array.isArray(situationAreas) && situationAreas.length
    ? situationAreas.map(a => AREA_LABELS[a] ?? a).join(', ')
    : null;

  if (!areaList && !freeform?.trim()) {
    return res.status(400).json({ error: 'Please select at least one area or describe your situation.' });
  }

  const triedList   = Array.isArray(triedBefore) && triedBefore.length
    ? triedBefore.map(t => TRIED_LABELS[t] ?? t).filter(t => t !== 'nothing yet').join(', ')
    : null;

  const barrierList = Array.isArray(barriers) && barriers.length
    ? barriers.map(b => BARRIER_LABELS[b] ?? b).filter(Boolean).join(', ')
    : null;

  const systemPrompt = withLanguage(
    `You are a knowledgeable and compassionate mental health navigator — not a therapist or diagnostician, but an informed guide who helps people understand what types of professional support exist, which might fit their situation, and how to access it. You are warm, non-judgmental, and practical. You never diagnose, never prescribe, and never minimize what someone is going through. You always return only valid JSON with no markdown, no code blocks, and no explanation outside the JSON object.`,
    userLanguage
  );

  const context = [
    areaList                      ? `Areas of concern: ${areaList}` : null,
    freeform?.trim()              ? `Person's description: ${freeform.trim()}` : null,
    triedList                     ? `Previously tried: ${triedList}` : null,
    barrierList                   ? `Barriers to access: ${barrierList}` : null,
    country?.trim()               ? `Country: ${country.trim()}` : null,
  ].filter(Boolean).join('\n');

  const prompt = `Help this person navigate toward the right mental health support based on their situation:

${context}

Never reference JSON field names (like what_to_say) in user-facing prose — the reader sees rendered cards, not your schema. Return ONLY valid JSON with this exact structure:
{
  "crisis_support": <null, unless the SAFETY rule below applies: then 1-2 short, warm sentences urging them to reach a real person right now. If they described something at hand that could be used for harm, say to put distance from it first. If it is about someone else, speak to them about reaching that person. NO phone numbers, service names or links: the page shows the confirmed ones right beside this>,
  "what_you_described": <1-2 sentence warm, non-clinical reflection of what they've shared — help them feel heard>,
  "deftbrain_next": [
    {
      "tool": "One id copied exactly from this list and NOTHING else — no description, no brackets, no spaces. What each is actually for is in the guideline below; don't guess from the name. Options: ChaosPilot | GriefGuide | SleepArchitect | BrainStateDeejay | BeforeTheCrash | SocialBatteryAdvisor | NerveCheck. The value builds a link, so anything extra makes it dead.",
      "why": "What it would help with while they arrange the real support — one sentence, addressed to them."
    }
  ],
  "recommended_support": [
    {
      "badge": "EXACTLY one of these words and nothing else: best_fit | fastest | lowest_cost. Not every option needs one — use null where none applies. best_fit is a clinical judgement about what suits the situation; fastest and lowest_cost are about ACCESS and belong on things like an employer assistance programme or a sliding-scale service, which are not clinical recommendations at all.",
      "type_name": <professional or support type — e.g. "Licensed therapist (CBT-focused)", "Psychiatrist", "GP / Primary care doctor", "Peer support group", "Crisis line">,
      "why": <1-2 sentence explanation of why this fits their specific situation — cite what they shared>,
      "what_to_expect": <brief description of what working with this type of support is actually like>,
      "how_to_find": <ONE concrete place to start and what to do when they get there — a single named directory, service or phone number, specific to their country. One. Naming six is how someone who is already struggling ends up doing nothing.>,
      "other_options": <a single short string naming at most 2 alternatives, or null if the one above is enough. A string, not a list — two real services from their country and the reason, e.g. "X or Y, both free". Names and a handful of words each; anything longer turns this back into a menu.>,
      "cost_note": <brief note on typical cost range or insurance — country-specific if possible, null if unknown>
    }
  ],
  "what_to_say": [<specific sentence or phrase to say when first contacting a professional — removes the intimidation of not knowing what to say — max 3>],
  "barriers_addressed": [<specific, practical response to one of their stated barriers — e.g. "For cost: many therapists offer sliding scale fees" — only include if they stated barriers — max 3>],
  "immediate_steps": [<specific action to take in the next 48 hours — ordered by ease of access — max 4>]
}

Guidelines:
- SAFETY (overrides the rest): if the person hints at suicidal thoughts, wanting to die, self-harm, or immediate danger, or fear that for someone else, write crisis_support (null in every other case, including ordinary stress or sadness), keep what_you_described warm and free of phone numbers, leave deftbrain_next empty, and make the FIRST recommended_support a crisis line (name a concrete number: 988 in the US/Canada, Samaritans 116 123 in the UK/Ireland, or the local crisis/emergency number). Do not route a person in crisis into ordinary find-a-therapist steps.
- deftbrain_next — what each id is for: ChaosPilot (too many urgent things at once), GriefGuide (loss), SleepArchitect (not sleeping), BrainStateDeejay (cannot settle or focus), BeforeTheCrash (heading for burnout), SocialBatteryAdvisor (people are draining), NerveCheck (one specific dreaded event).
- deftbrain_next: AT MOST 2. Include one where it clearly matches something they described — someone who cannot sleep should be pointed at SleepArchitect, someone grieving at GriefGuide. These are companions for the wait, not stand-ins: name them alongside the real support above, never instead of it. Leave the array out when nothing genuinely matches.
- recommended_support: list 2-3 options, ordered by best fit. First option should be primary recommendation.
- Be specific to their country when provided — name actual resources, directories, or services where possible
- Never suggest anything that requires diagnosis to access (e.g. don't say "take medication") — stay in navigation/access territory
- what_to_say: these are actual words they can use — "Hi, I'm looking for support with anxiety that's been affecting my sleep and work" is better than "ask about their approach"
- immediate_steps: think about what someone can do TODAY, not eventually — searching a directory, calling a GP, downloading an app, calling a warmline
- Never characterise what they described as a pattern, presentation or picture — no "a classic picture of", "this presentation", "textbook". You are reading a few sentences from a stranger, not recognising a condition. Say who tends to find a given approach useful instead: "many people dealing with persistent worry and broken sleep find CBT and ACT helpful" carries the same information without telling them what they have.
- Tone: warm, practical, not clinical. This person is probably nervous about reaching out.
- CRITICAL JSON RULE: never place a double-quote (") character inside any string value — it breaks the JSON. If you need to quote an example phrase (e.g. in what_to_say), write it without surrounding quotation marks.
- Return ONLY the JSON object`;

  try {
    // T1: crisis lines and services from a cached web search — a wrong number here is the worst error this tool can make.
    const research = country ? researchFacts({ topic: ['mental-health', 'v2', country], label: 'mental-health-navigator', brief: `Mental health support in ${country}: national crisis and suicide-prevention lines and treatment-referral helplines (exact numbers, hours, and whether each takes calls, texts or chat, with the number for each), how to see a therapist or psychiatrist (referral needed or not, public vs private, typical costs or coverage), free and low-cost options, and online services available there.` }) : null;
    
    // Progressive, plan first (2026-10-18, lib/progressive.js, T11): the
    // reflection and the DeftBrain pointers show first. The support options
    // and the steps are written alongside, handed it, and each is checked
    // against the researched services BEFORE it shows — a wrong crisis number
    // must never be on screen, even briefly (T1). The consistency check runs
    // after everything is on screen.
    const system = systemPrompt + withLocaleContext(userLocale, userCurrency, userRegion);
    const call = (content, maxTokens, tag) => callClaudeWithRetry({
      model: MODELS.SMART,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content }],
    }, { label: tag });
    const PLAN = ['crisis_support', 'what_you_described', 'deftbrain_next'];
    // T14: the crisis box is code, not prose. Its numbers come from the page's
    // confirmed table, so a sentence of the model's that carries one is dropped.
    const crisisText = d => (typeof d.crisis_support === 'string' && d.crisis_support.trim().length > 8 ? d.crisis_support.trim() : null);
    const noNumbers = s => s.split(/(?<=[.!?。！？।])\s*/).filter(x => !/\p{Nd}{3,}/u.test(x)).join(' ').trim();
    const facts = async (out) => {
      if (research && out) await checkWorldFacts(out, research, { label: 'mental-health-navigator', fields: stringFields(out).filter(([, v]) => v.length > 15), subject: `mental health support in ${country}`, userLanguage });
      return out;
    };
    const ARRAYS = ['what_to_say', 'barriers_addressed', 'immediate_steps', 'deftbrain_next'];
    return await answer(req, res, {
      label: 'mental-health-navigator',
      parts: planFirst(PLAN, () => call(onlyKeys(prompt, PLAN), 1200, 'mental-health-navigator'), [
        ['recommended_support'],
        ['what_to_say', 'barriers_addressed', 'immediate_steps'],
      ], async (keys, i, plan) => facts(await call(onlyKeys(prompt, keys) + planNote(plan, PLAN), 3000, `mental-health-navigator-${i + 2}`))),
      finish: d => {
        const crisis = crisisText(d);
        const support = Array.isArray(d.recommended_support) ? d.recommended_support : [];
        return {
          in_crisis: Boolean(crisis),
          crisis_support: crisis ? noNumbers(crisis) : null,
          what_you_described: d.what_you_described,
          // In a crisis nothing is labelled a better fit than the crisis line,
          // and no DeftBrain tool is offered.
          recommended_support: crisis ? support.map(s => ({ ...s, badge: null })) : support,
          ...Object.fromEntries(ARRAYS.map(k => [k, Array.isArray(d[k]) ? d[k] : []])),
          ...(crisis ? { deftbrain_next: [] } : {}),
        };
      },
      ready: d => Boolean(d.what_you_described),
      complete: d => Boolean(d.what_you_described && Array.isArray(d.recommended_support) && d.recommended_support.length),
      // T3/T7 (audit/DEFECT-TYPES.md): contradictions and ignored choices.
      // Not in a crisis: that text is never rewritten after it shows (as in Grief Guide).
      check: async d => (crisisText(d) ? d : checkConsistency(d, { label: 'mental-health-navigator', userLanguage: req.body?.userLanguage })),
    });
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({ error: 'Navigation failed. Please try again.' });
    }
  }
});

module.exports = router;
