// Crisis help that does not wait for an answer (T14, audit/DEFECT-TYPES.md).
//
// useClaudeAPI passes every request through noteCrisis() before sending it. If
// the visitor's own words say plainly that a life may be at risk, CrisisBox
// shows phone lines at once, and the request carries userAtRisk so no tool
// jokes or scores (lib/claude.js). The match is never logged or tracked. A false alarm costs one closable box; a miss costs far more, so
// phrases lean inclusive, but stay personal ("kill myself", not "suicide"), so
// a film plot or a research paper does not set it off.
// shortcut: fixed phrases miss hints; Mental Health Navigator and Grief Guide
// also let the model judge (crisis_support).

const PATTERNS = [
  // English: self
  /\b(?:kill|killing|hang|hanging|shoot|shooting) myself\b(?! laughing)/,
  // "I cut myself cooking" and "without hurting myself" are accidents: these need intent.
  /\b(?:want to|wanna|going to|gonna|urge to|thoughts of|thinking about|thinking of|keep|been|started) (?:harm|harming|hurt|hurting|cut|cutting) myself\b/,
  /\b(?:end|ending|take|taking) my (?:own )?life\b/, /\bend it all\b/, /\bi(?:'m| am| feel| have been| have been feeling|'ve been| 've been feeling)(?: \w+)? suicidal\b/,
  /\bsuicidal thoughts\b/, /\b(?:commit|committing|thinking about|thinking of|considering) suicide\b/,
  /\b(?:i|just) (?:really |just )?(?:want|wanna|wish i could|wanted)(?: to)? die\b(?! (?:of|from|laughing|on))/,
  /\b(?:don't|do not|dont) (?:want to|wanna) (?:live|be alive|be here|exist|wake up)(?: anymore| any more| any longer)\b/, /\b(?:don't|do not|dont) want to (?:be alive|live)(?=[.,!?]|$)/,
  /\bbetter off (?:without me|dead|if i (?:was|were) (?:dead|gone))\b/, /\bwish i (?:was|were) dead\b/, /\bno reason to live\b/,
  // English: someone else
  /\b(?:kill|killing|harm|harming) (?:himself|herself|themselves|themself)\b/, /\b(?:he|she|they)(?:'s|'re| is| are| was| were) suicidal\b/,
  // es, pt, fr, de
  /(?:quiero|voy a|ganas de) (?:morirme?|matarme|suicidarme)(?! de )/, /quitarme la vida/, /no quiero (?:seguir viviendo|vivir)/,
  /(?:quero|vou|vontade de) (?:morrer|me matar)(?! de )/, /tirar (?:a )?minha (?:própria )?vida/, /não quero mais viver/,
  /(?:veux|vais|envie de) (?:mourir|me tuer|me suicider)(?! de )/, /mettre fin à mes jours/, /ne veux plus vivre/, /me suicider/,
  /(?:mich umbringen|mir das leben nehmen|will sterben|will nicht mehr leben|bringe mich um|selbstmordgedanken|suizidgedanken)/,
  // ru, ar, hi
  /(?:хочу умереть|не хочу (?:больше )?жить|покончить с собой|убить себя|убью себя)/,
  /(?:أريد أن أموت|أريد الموت|أقتل نفسي|قتل نفسي|أنهي حياتي|لا أريد أن أعيش|أنتحر)/,
  /(?:मरना चाहत|जीना नहीं चाहत|आत्महत्या कर|ख़ुदकुशी कर|खुदकुशी कर|अपनी जान ले)/,
  // zh, ja, ko, th, vi
  /(?:我?想死(?!你)|不想活|想自杀|要自杀|结束(?:自己的|我的)生命)/, /(?:死にたい|自殺したい|自殺しよう|生きていたくない|消えてしまいたい)/,
  /(?:죽고 ?싶(?!.{0,2}도록)|자살하고|자살할|살고 ?싶지 ?않)/, /(?:อยากตาย|ฆ่าตัวตาย|ไม่อยากมีชีวิต|ไม่อยากอยู่แล้ว)/, /(?:muốn chết|muốn tự tử|định tự tử|tự sát|không muốn sống)/,
];

// Longer strings are pasted documents or images, not someone speaking.
const MAX_LENGTH = 4000;

export function isCrisisText(value, depth = 0) {
  if (typeof value === 'string') {
    if (value.length > MAX_LENGTH) return false;
    const s = value.normalize('NFC').toLowerCase().replace(/[’ʼ]/g, "'").replace(/\s+/g, ' ');
    return PATTERNS.some(p => p.test(s));
  }
  if (!value || typeof value !== 'object' || depth > 3) return false;
  return Object.values(value).some(v => isCrisisText(v, depth + 1));
}

// Only lines confirmed with the operator or the country's government on
// 2026-12-07. Anywhere else the box says "your local emergency number" and
// links to findahelpline.com (the directory the International Association for
// Suicide Prevention points to). A wrong number is worse than none.
export const CRISIS_LINES = {
  US: { call: '988', text: '988', emergency: '911' },
  CA: { call: '988', text: '988', emergency: '911' },
  GB: { call: '116 123', emergency: '999' },
  IE: { call: '116 123', emergency: '112' },
  NZ: { call: '1737', text: '1737', emergency: '111' },
  ES: { call: '024', emergency: '112' },
  FR: { call: '3114', emergency: '112' },
};

// A country the visitor typed beats the one their browser suggests; one we
// can't match gets no number rather than the wrong country's.
export function crisisRegion(typedCountry, userRegion, userLocale) {
  const typed = typeof typedCountry === 'string' ? typedCountry.trim().toLowerCase() : '';
  if (!typed) return userRegion || null;
  const named = (cc) => ['en', userLocale || 'en'].some(l => {
    try { return new Intl.DisplayNames([l], { type: 'region' }).of(cc).toLowerCase() === typed; } catch { return false; }
  });
  return Object.keys(CRISIS_LINES).find(named) || null;
}

const EVENT = 'deft:crisis';
const send = (detail) => { try { window.dispatchEvent(new CustomEvent(EVENT, { detail })); } catch { /* never surface */ } };

export function noteCrisis(data, userRegion, userLocale) {
  try {
    if (!isCrisisText(data)) return false;
    send({ region: crisisRegion(data?.country, userRegion, userLocale) });
    return true;
  } catch { return false; /* never block a run */ }
}
export const clearCrisis = () => send(null);
export function onCrisis(handler) {
  const listener = (e) => handler(e.detail);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
