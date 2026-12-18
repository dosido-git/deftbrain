const express = require('express');
const router = express.Router();
const { anthropic, withLanguage, withLocaleContext, callClaudeWithRetry } = require('../lib/claude');
const { MODELS } = require('../lib/models');
const { checkAgainstSupplied, withNumberCheck } = require('../lib/factCheck');
const { isSurging } = require('../lib/surge');
const { rateLimit, DEFAULT_LIMITS } = require('../lib/rateLimiter');

const { checkConsistency } = require('../lib/outputGuard');
const { allChecks } = require('../lib/bothChecks');
const { calibrateClaims } = require('../lib/certaintyCheck');
const { checkWorldFacts } = require('../lib/worldFacts');
const { stringFields } = require('../lib/outputGuard');
const { answer, keyGroups, onlyKeys } = require('../lib/progressive');
// Defense-in-depth strip of the model-generated diagram markup. The frontend
// also runs DOMPurify; this ensures the API itself never emits <script>,
// event-handler attributes, <foreignObject>, or js:/external resource URLs.
function stripUnsafeMarkup(html) {
  return String(html)
    .replace(/<\s*(script|foreignObject|iframe|object|embed|style|link|meta)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|link|meta)\b[^>]*\/?\s*>/gi, '')
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href|src)\s*=\s*(?:"\s*(?:javascript|data|vbscript):[^"]*"|'\s*(?:javascript|data|vbscript):[^']*')/gi, '$1="#"');
}

router.post('/doctor-visit-translator', rateLimit(DEFAULT_LIMITS), async (req, res) => {
  try {
    const { doctorNotes, visitType, concerns, currentMedications,
      language, documentType, knownMedications, pdfData, userLanguage } = req.body;

    // Validation — require either notes or a PDF
    if ((!doctorNotes || !doctorNotes.trim()) && !pdfData) {
      return res.status(400).json({ error: 'Doctor notes or a PDF document is required' });
    }

    const concernsContext = concerns ? `\n\nPATIENT'S MAIN CONCERNS: ${concerns}` : '';
    const medsContext = currentMedications ? `\n\nCURRENT MEDICATIONS (user-entered): ${currentMedications}` : '';
    // F3: Auto-injected from persistent medication list
    const knownMedsContext = knownMedications?.length
      ? `\n\nKNOWN MEDICATION HISTORY (from patient's tracked list):\n${knownMedications.map(m => `- ${m.name}: ${m.purpose} (since ${m.prescribedDate})`).join('\n')}\n\nIMPORTANT: Cross-reference ALL known medications with any new prescriptions for potential interactions.`
      : '';

    // F6: Document-type-specific context
    const docTypeContext = {
      'prescription-label': '\n\nDOCUMENT TYPE: Prescription Label / Medication Instructions\nFocus especially on: medication details, dosage, timing, side effects, interactions, storage, and pharmacist questions.',
      'lab-report': '\n\nDOCUMENT TYPE: Laboratory / Test Results\nFocus especially on: test result explanations, normal ranges, what values mean, trends, and whether results are concerning.',
      'insurance-eob': '\n\nDOCUMENT TYPE: Insurance Explanation of Benefits / Medical Bill\nFocus especially on: what was covered, what the patient owes, appeal options, billing codes explained, and cost-reduction resources.',
      'discharge': '\n\nDOCUMENT TYPE: Hospital Discharge Summary\nFocus especially on: recovery instructions, medication changes, activity restrictions, warning signs, and follow-up scheduling.',
    };
    const documentContext = docTypeContext[documentType] || '';

    // F2: Language instructions
    const langName = {
      es: 'Spanish', zh: 'Mandarin Chinese', vi: 'Vietnamese',
      tl: 'Tagalog', ko: 'Korean', fr: 'French', ar: 'Arabic',
      pt: 'Portuguese', ru: 'Russian', ht: 'Haitian Creole',
    };
    const bilingualInstructions = language && language !== 'en' && langName[language]
      ? `\n\nBILINGUAL OUTPUT: For the following fields, provide BOTH English AND ${langName[language]} translations. Format each as "English text ||| ${langName[language]} translation":\n- plain_english_summary.diagnosis\n- plain_english_summary.treatment_plan\n- plain_english_summary.prognosis\n- plain_english_summary.timeline\n- Each action in action_checklist (the "action" and "how" fields)\n- Each medication's "purpose" and "how_to_take" fields\n- follow_up_requirements.next_appointment\n- All items in follow_up_requirements.when_to_call_doctor and warning_signs_immediate\n\nKeep all other fields in English only. Use the ||| separator so the app can split and display both languages.`
      : '';

    // Build the notes/document section of the prompt
    let notesSection = '';
    if (pdfData && doctorNotes?.trim()) {
      // Both PDF and notes provided — tell Claude to read both
      notesSection = `ATTACHED DOCUMENT: A PDF has been uploaded. Read it in full and use its contents as the primary source of medical information to translate.\n\nADDITIONAL CONTEXT FROM PATIENT:\n${doctorNotes}`;
    } else if (pdfData) {
      // PDF only — instruct Claude to read it as the sole source
      notesSection = `ATTACHED DOCUMENT: A PDF has been uploaded (${documentType !== 'visit' ? (docTypeContext[documentType] ? documentType.replace('-', ' ') : 'medical document') : 'medical document'}). Read it in full. Extract and translate ALL medical information it contains — diagnoses, test results, medications, instructions, billing codes, or whatever is present. Do not say the document is unavailable or unreadable; use everything you can see in it.`;
    } else {
      notesSection = `DOCTOR'S NOTES/VISIT SUMMARY:\n${doctorNotes}`;
    }

    const prompt = `You are helping someone understand paperwork from their own medical care. Put the jargon into clear, plain language WITHOUT oversimplifying or losing important details.

HOW TO REFER TO WHAT YOU ARE DOING. Never in the output. "Here's the
translation" and "here's what this means" both put you in the chair of the
person who knows — you are reading a document written by someone who examined
this patient, and you did not. Write instead:

  "Here's a plain-English summary."
  "Here's what your doctor may have been communicating."
  "Here's what might be worth asking about at your next visit."

Do not use the words translate, translation, or interpretation anywhere a
patient reads. Restating what the document says is where you start, not where you stop: the
reader already has the document. Explaining what each finding measures, why it
matters and what commonly explains it is the job; claiming to have decoded a
hidden meaning, or to know the cause in this person, is not.

VISIT TYPE: ${visitType}
${notesSection}${concernsContext}${medsContext}${knownMedsContext}${documentContext}${bilingualInstructions}

CRITICAL RULES:
1. Use clear, plain English but maintain medical accuracy
2. Never contradict the doctor's instructions
3. Include ALL important details
4. Identify red flags and urgent action items
5. Empower the patient to ask good questions
6. Provide medication safety information
7. Include second opinion guidance when appropriate
8. Focus on what patient needs to DO and UNDERSTAND
9. If known medications are provided, ACTIVELY check for interactions with any newly prescribed medications
10. For action_checklist items, include a "due_in_days" field (integer estimate) for scheduling reminders
11. VISUAL-AID DESCRIPTIONS: For every visual_aid_suggestion and every visual_aids_recommended field, name the EXACT structure/concept and embed the exact measured value(s) and normal range verbatim — e.g. "left ventricle INTERNAL CHAMBER diameter 4.0 cm vs normal 4.2–5.9 cm" or "aortic root 4.2 cm and ascending aorta 4.0 cm vs normal <4.0 cm", NOT "left ventricle measurement". A diagram is generated from this text using ONLY the numbers and labels you write here, so include the real figures, name the precise anatomy (do not let it be confused with a related concept such as wall thickness), and never imply a value you did not state.

ENUMS: flag is exactly "normal", "high" or "low" and how_common is exactly "common" or "less common", in English, whatever language the rest is in. A value is "high" or "low" only when it is outside the printed range.

CONCISENESS: Keep each field to 1-2 sentences max. For arrays, include only items actually present in the notes — do not pad with generic advice. Omit empty arrays entirely (use []).

THE THREE-THINGS TEST. Before you write an array, ask: if this person remembers
only three things tomorrow, is this one of them? A report that lists everything
stops reducing what someone has to carry and starts adding to it. These are
ceilings, not targets — fewer is better, and an empty array beats a padded one:

  medical_terms_explained     AT MOST 3
  action_checklist            AT MOST 5
  questions_for_next_visit    AT MOST 4
  test_results_explained      AT MOST 4
  lab_values                  EVERY value on the report — the one list
                              this test does not shorten, kept short per line
  lab_findings.flagged        AT MOST 4 (the out-of-range values; [] if none)
  common_explanations         AT MOST 5 per value
  what_to_monitor             AT MOST 3
  warning_signs_immediate     AT MOST 3
  warning_signs_soon          AT MOST 3
  what_to_bring_next_time     AT MOST 3
  health_literacy_tips        AT MOST 2
  side_effects_to_watch       AT MOST 3 per medication

EXPLAIN THE RELEVANCE, NOT THE WORD. A term earns a slot because knowing it
changes what this person does or worries about, never because it looked
technical. Do not write a dictionary. "A GLP-1 agonist is a class of injectable
medication that mimics an incretin hormone" is an encyclopedia entry; "your
doctor mentioned another medication that might be considered if your blood
sugar doesn't improve enough over the next three months" is the same term, made
useful. If a term cannot be turned into something that matters to this person,
leave it out — that is a slot saved, not a gap.

A DEFINITION ALONE CAN FRIGHTEN. "Sessile: flat-based growths" answers what the
word means but leaves the reader wondering whether to worry. Every term gets
in_perspective: how common the finding generally is, what it usually means, and
what would make it matter more — general knowledge about the finding, never a
verdict on this person. Say "commonly", "usually", "often"; never "you are fine"
or "this is not cancer". Never repeat a number the notes did not give.

LAB VALUES ARE EXPLAINED, NOT RECITED (owner, 2026-12-17). When the document
lists lab results, lab_values and lab_findings carry them: every value on the
report, grouped by what it belongs to, each with what it measures; then, for
each value outside its printed range, what it measures and why doctors check
it, how far out it is, what commonly explains a result like that, how the
person's OTHER values on the same report narrow it down, what would make it
matter more, and questions to ask. Explanations are general medical knowledge,
never a diagnosis of this person: "low B12 is a common reason for larger red
cells", never "you have low B12". Name only explanations well established in
medical references, most common first; leave out rare ones unless the other
values point to them. Values come from the document exactly as printed.

NOTHING HERE MEANS LEAVE IT OUT. medication_safety, second_opinion_guidance,
patient_advocacy and insurance_navigation are null when the document gives
them nothing specific to say. A lab report, a routine result, or anything with
no decision to weigh, no disagreement, no bill and no claim needs none of them. Never fill a section with "nothing here" or generic reminders.

ONE MAP, NOT FOUR. body_diagram_description is the single anatomy map: every
finding with its location and count, on one connected drawing of the organ.
A term's visual_aid_suggestion is "" unless it shows something that map cannot —
a shape compared with its alternative, how something works, or the steps of a
procedure (one numbered step per tool or stage). Never ask a term to redraw
anatomy the map already shows.

Return ONLY this JSON structure (NO markdown):

{
  "plain_english_summary": {
    "diagnosis": "In simple terms, what condition or issue (or 'No specific diagnosis mentioned') — 1-2 sentences",
    "treatment_plan": "What patient needs to do - specific and actionable — one sentence",
    "prognosis": "What to expect - realistic but not scary — one sentence",
    "timeline": "When to see improvement or next steps — one sentence"
  },
  
  "medical_terms_explained": [
    {
      "term": "Medical term — 3-6 words",
      "definition": "The shortest honest gloss — a clause, not a paragraph. Skip it entirely if what_it_means_for_you already carries it.",
      "in_perspective": "1-2 calm, general sentences: how common this finding is, what it usually means, and what would make it matter more. E.g. 'Trace leakage at a heart valve shows up on many normal scans and usually needs no treatment; it matters if it grows or causes symptoms.' Never a diagnosis of this person.",
      "what_it_means_for_you": "The reason this term is here at all: what it changes for this person, in their situation. This is the main field; the definition serves it.",
      "visual_aid_suggestion": "Leave empty unless a picture shows what the body map cannot: a shape vs its alternative, a mechanism, or procedure steps — one sentence"
    }
  ],
  
  "visual_aids_recommended": {
    "body_diagram_description": "ONE map of the affected organ or body area carrying EVERY finding in the notes — each with its location and count — plus what the legend should list — 1-2 sentences",
    "treatment_timeline": "Step-by-step timeline visualization: Week 1: X, Week 2-4: Y, Month 2-3: Z — one sentence",
    "medication_schedule": "Daily schedule if multiple meds (e.g., 'Morning: X, Afternoon: Y, Evening: Z with food') — one sentence",
    "test_results_visualization": "How to visualize test results (e.g., 'Your cholesterol 240 on scale from 0-300, normal is <200') — one sentence"
  },
  
  "action_checklist": [
    {
      "action": "Specific task — one sentence",
      "why": "Why this matters — one sentence",
      "when": "Specific timing — one sentence",
      "how": "Step-by-step instructions — one sentence",
      "what_if_you_dont": "What actually happens if this slides — the practical, near-term consequence, one sentence. Not the worst case. Fear can support a decision; it must not be what makes it. 'You will likely still be dealing with this at your next appointment instead of moving past it' does the job; 'this can become a medical emergency' is a threat, and belongs only in warning_signs_immediate where acting fast is the entire point. If nothing much happens, say that honestly.",
      "priority": "high" | "medium" | "low",
      "due_in_days": 7
    }
  ],
  
  "medications": [
    {
      "name": "Medication name and dose — 3-6 words",
      "purpose": "What it does in plain English — one sentence",
      "how_to_take": "Exact instructions with timing — one sentence",
      "side_effects_to_watch": ["Important side effects"],
      "interactions_to_check": ["What to ask pharmacist about interactions"],
      "generic_available": "Yes or No, followed by the generic name when one exists. Nothing else",
      "cost_considerations": "Typical cost range or 'Ask pharmacist about generic/discount programs' — one sentence",
      "questions_to_ask_pharmacist": ["Specific questions"]
    }
  ],
  
  "medication_safety": null or {
    "interaction_warnings": "If current medications mentioned, check for potential interactions. If none mentioned, say 'Make sure to tell your pharmacist about ALL medications, supplements, and vitamins you take' — one sentence",
    "timing_conflicts": "If multiple meds, note any timing issues (e.g., 'Take thyroid med 30 min before other meds') — one sentence",
    "food_interactions": "Foods or drinks to avoid with these medications — one sentence",
    "when_to_call_pharmacist": ["Specific scenarios requiring pharmacist consultation"],
    "known_med_interactions": "If known medications were provided, note what is worth raising with a pharmacist — framed as a question to ask, never as an interaction you have found. You are reading a list of names, not the patient's kidney function or the rest of their chart. Write 'Worth asking your pharmacist how lisinopril and metformin sit together, since both are things they will want to keep an eye on' — NOT 'Lisinopril + Metformin: both affect kidney function - ensure regular kidney monitoring', which is a clinical finding you are not in a position to make. If there is nothing worth raising, say 'Nothing here that stands out — still worth confirming with your pharmacist' — one sentence"
  },
  
  "lab_values": [
    {
      "group": "What these values belong to, e.g. Red blood cells, White blood cells, Platelets, Kidney, Liver — 1-4 words. [] (empty array) when the document lists no lab results",
      "what_it_tells_you": "What this group of values says as a whole for this person, plainly — one sentence",
      "values": [
        {
          "test": "Test name as printed. Nothing else.",
          "result": "Value and unit exactly as printed",
          "range": "Printed range exactly, or empty string",
          "flag": "normal" | "high" | "low",
          "measures": "What this test measures, in plain words — at most 12 words",
          "why_it_matters": "Why doctors look at it: what a value outside its range can point to, in general terms — at most 15 words. Never a verdict on this person"
        }
      ]
    }
  ],

  "lab_findings": {
    "big_picture": "null when the document lists no lab results. Otherwise 2-3 sentences: what the panel checks, how many values are in range and which are not, and what the pattern as a whole suggests in general terms",
    "flagged": [
      {
        "test": "Test name. Nothing else.",
        "measures_and_why": "What it measures and why doctors check it — 1-2 sentences",
        "how_far": "Value against the printed range, how far outside it, and that ranges differ between labs — one sentence",
        "common_explanations": [
          { "explanation": "A well-established general reason for a result like this — one short sentence", "how_common": "common" | "less common" }
        ],
        "how_your_other_results_fit": "Which other values on THIS report make some explanations more or less likely, naming them with their values — 1-2 sentences",
        "what_would_matter_more": "What would make this more important: a trend, another value changing, symptoms — one sentence",
        "questions_to_ask": ["A question for the doctor about this value — at most 3"]
      }
    ]
  },

  "test_results_explained": [
    {
      "test": "Test name. Nothing else.",
      "your_result": "Patient's value — one sentence",
      "normal_range": "Normal range — one sentence",
      "what_it_means": "Interpretation — one sentence",
      "trend": "If applicable: improving, stable, or worsening — one sentence",
      "next_steps": "What happens based on this result — one sentence"
    }
  ],
  
  "follow_up_requirements": {
    "next_appointment": "When to schedule — one sentence",
    "what_to_monitor": ["Symptoms to track"],
    "warning_signs_immediate": ["Call doctor immediately if..."],
    "warning_signs_soon": ["Call within 24-48 hours if..."],
    "expected_results_timeline": "When you should see improvement (and when to worry if you don't) — one sentence",
    "what_to_bring_next_time": ["Items or information to bring to follow-up"]
  },
  
  "questions_for_next_visit": [
    "Specific questions based on this visit",
    "Focus on gaps in understanding or next steps"
  ],
  
  "second_opinion_guidance": null or {
    "when_appropriate": "Situations where second opinion is reasonable or 'Not applicable for routine care' — one sentence",
    "how_to_request_records": "Steps to request medical records — one sentence",
    "what_to_say": "Exact phrase to use when requesting second opinion — one sentence",
    "not_offensive": "Reassurance that good doctors support second opinions — one sentence"
  },
  
  "patient_advocacy": null or {
    "if_you_disagree": "How to respectfully disagree — one sentence",
    "ask_for_clarification": "How to ask for simpler explanation — one sentence",
    "bring_support": "Encouragement to bring support person — one sentence",
    "get_it_in_writing": "What to ask for in writing — one sentence"
  },
  
  "insurance_navigation": null or {
    "likely_coverage": "Based on visit type, what insurance typically covers — one sentence",
    "prior_authorization": "If applicable, prior authorization guidance — one sentence",
    "appeal_process": "Steps if claim is denied — one sentence",
    "cost_resources": ["GoodRx for medications", "Ask about payment plans", "Hospital financial assistance programs", "Generic medication options"]
  },
  
  "health_literacy_tips": [
    "How to advocate for yourself",
    "What to ask if you don't understand",
    "How to prepare for appointments"
  ]
}

TONE GUIDELINES:
- Empowering, not condescending
- Reassuring but realistic
- Focus on actionability
- Acknowledge if something is concerning but provide next steps
- Use "you" language

MEDICAL ACCURACY:
- Don't change dosages or instructions
- Don't add medical advice beyond what doctor said
- Don't downplay serious conditions
- Don't promise outcomes doctor didn't promise

SECOND OPINION GUIDANCE:
- Appropriate for: major surgery, unclear diagnosis, not improving, major treatment change
- Not needed for: routine care, minor issues, clear straightforward treatment
- Frame as "getting more information" not "doctor shopping"

INSURANCE GUIDANCE:
- General guidance only - patient must verify with their insurance
- Focus on what questions to ask
- Provide resources for cost investigation
- Never guarantee coverage

Return ONLY the JSON object.`;

    // Apply language + locale to the prompt STRING. Do NOT wrap the content array:
    // `array + string` coerces the array to "[object Object],…", destroying the
    // prompt AND the document block (this broke every PDF upload).
    const augmentedPrompt = withLanguage(prompt, userLanguage)
      + withLocaleContext(req.body.userLocale, req.body.userCurrency, req.body.userRegion);

    // When a PDF is present, send the prompt text first, then the native document block.
    const contentFor = (text) => (pdfData
      ? [
          { type: 'text', text },
          {
            type: 'document',
            source: { type: 'base64', media_type: 'application/pdf', data: pdfData },
          },
        ]
      : text);

    // Progressive (2026-10-16, lib/progressive.js): one large call became
    // four section passes at once — the plain-English summary first — and
    // the supplied-facts, number and consistency checks run after display.
    // Four, not more: each pass re-reads the notes or PDF, which is paid input.
    // Lab passes (2026-12-17): only when the input can hold lab values — a
    // PDF, the lab-report type, or notes with units/ranges. Each pass re-reads
    // the document, so plain visit notes don't pay for two empty ones.
    const maybeLabs = Boolean(pdfData) || documentType === 'lab-report'
      || /\b(range|reference|mg\/dL|g\/dL|K\/uL|M\/uL|mmol\/L|U\/L|fL|pg|mEq)\b/i.test(doctorNotes || '');
    const KEYS = ['plain_english_summary', 'lab_findings', 'lab_values', 'medical_terms_explained', 'visual_aids_recommended', 'action_checklist', 'medications', 'medication_safety', 'test_results_explained', 'follow_up_requirements', 'questions_for_next_visit', 'second_opinion_guidance', 'patient_advocacy', 'insurance_navigation', 'health_literacy_tips'];
    return await answer(req, res, {
      label: 'doctor-visit-translator',
      // With labs, lab_findings takes test_results_explained's place (it would
      // repeat them) and lab_values is one extra pass — an extraction with
      // short glosses, so SMART: a fifth of DEEP's price on a ~15k-token PDF.
      parts: keyGroups([
        ['plain_english_summary'],
        ['medical_terms_explained', 'visual_aids_recommended', maybeLabs ? 'lab_findings' : 'test_results_explained'],
        ['action_checklist', 'medications', 'medication_safety', 'follow_up_requirements'],
        ['questions_for_next_visit', 'second_opinion_guidance', 'patient_advocacy', 'insurance_navigation', 'health_literacy_tips'],
        ...(maybeLabs ? [['lab_values']] : []),
      ], (keys, i) => callClaudeWithRetry({
        model: keys[0] === 'lab_values' ? MODELS.SMART : MODELS.DEEP,
        // The whole schema needed 8000 (2500 truncated); a pass writes a part.
        max_tokens: 4000,
        messages: [{ role: 'user', content: contentFor(onlyKeys(augmentedPrompt, keys)) }],
      }, { label: `doctor-visit-translator-${i + 1}` })),
      finish: d => Object.fromEntries(KEYS.filter(k => d[k] !== undefined && d[k] !== null).map(k => [k, d[k]])),
      ready: d => Boolean(d.plain_english_summary),
      complete: d => Boolean(d.plain_english_summary),
      check: async (results) => {
        // Checks (2026-10-07) — this tool had none. A medical explanation that
        // invents a dose, a test value or an instruction the notes never gave is
        // the worst error the catalog can make. Both checks are the shared,
        // proven ones (lib/factCheck.js) and both fail open.
        //   1. Supplied facts: anything patient-specific must come from the notes.
        //      Text notes only — a PDF's text isn't available to the checker.
        //   2. Number check: doses, values and dates must agree everywhere.
        const notes = (doctorNotes || '').trim();
        const suppliedCheck = async (results) => {
          if (!notes || isSurging()) return;
          try {
            const fields = [];
            const add = (path, v) => { if (typeof v === 'string' && v.trim()) fields.push([path, v]); };
            Object.entries(results.plain_english_summary || {}).forEach(([k, v]) => add(`plain_english_summary.${k}`, v));
            (results.action_checklist || []).forEach((a, i) => { add(`action_checklist[${i}].action`, a?.action); add(`action_checklist[${i}].how`, a?.how); add(`action_checklist[${i}].when`, a?.when); });
            (results.medications || []).forEach((m, i) => { add(`medications[${i}].name`, m?.name); add(`medications[${i}].how_to_take`, m?.how_to_take); });
            (results.test_results_explained || []).forEach((t, i) => { add(`test_results_explained[${i}].your_result`, t?.your_result); add(`test_results_explained[${i}].trend`, t?.trend); });
            (results.lab_values || []).forEach((g, i) => (g?.values || []).forEach((v, j) => add(`lab_values[${i}].values[${j}].result`, v?.result)));
            add('lab_findings.big_picture', results.lab_findings?.big_picture);
            const fu = results.follow_up_requirements || {};
            add('follow_up_requirements.next_appointment', fu.next_appointment);
            await checkAgainstSupplied(results, {
              label: 'doctor-visit-translator',
              supplied: `THE DOCTOR'S NOTES / DOCUMENT:\n${notes.slice(0, 6000)}${concerns ? `\n\nPATIENT'S CONCERNS: ${concerns}` : ''}${currentMedications ? `\n\nMEDICATIONS THE PATIENT LISTED: ${currentMedications}` : ''}`,
              fields,
              lookFor: `- a dose, frequency, timing, test value, date, diagnosis or instruction about THIS patient that the notes do not state, or state differently
    - a medication the notes do not mention presented as part of this patient's plan
    General medical explanation — what a test measures, what a drug class does, typical side effects, common target ranges — is NOT a violation.`,
              repairNote: 'Keep the plain-language explanation. Remove or correct only the patient-specific detail the notes do not support; if the notes are unclear, say to confirm it with the doctor or pharmacist.',
              userLanguage,
            });
          } catch (e) { console.error('doctor-visit-translator supplied-facts check:', e.message); }
        };
        // T3/T7 (audit/DEFECT-TYPES.md): contradictions and ignored choices.
        // All three side by side (lib/bothChecks.js, speed 2026-10-27): the
        // supplied-facts check wins a shared field, consistency last.
        await allChecks(results, [
          suppliedCheck,
          d => withNumberCheck(d, { label: 'doctor-visit-translator', context: notes.slice(0, 4000), userLanguage }),
          // T5 (overreach): in_perspective states general medical context
          // ("usually harmless"). Calibrate the terms only — the rest restates
          // the doctor's own instructions, which must not be softened.
          d => calibrateClaims(d, { label: 'doctor-visit-translator', userLanguage, skip: KEYS.filter(k => k !== 'medical_terms_explained' && k !== 'lab_findings') }),
          // T1 (memory facts): "what commonly explains this" is a claim about
          // medicine, checked against searched sources (cached per question).
          d => d.lab_findings?.flagged?.length && checkWorldFacts(d, null, {
            label: 'doctor-visit-translator',
            fields: stringFields({ lab_findings: d.lab_findings }).filter(([, v]) => v.length > 15),
            subject: 'what lab test results measure and what commonly causes abnormal values',
            kinds: 'what a lab test measures, or a cause, condition, medicine or habit that commonly raises or lowers a lab value',
            userLanguage,
          }),
          d => checkConsistency(d, { label: 'doctor-visit-translator', userLanguage: req.body?.userLanguage }),
        ], { label: 'doctor-visit-translator' });
      },
    });

  } catch (error) {
    console.error('Doctor Visit Translator error:', error);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

// ── Diagram generator ─────────────────────────────────────────────────────────
router.post('/generate-diagram', rateLimit(DEFAULT_LIMITS), async (req, res) => {
  try {
    const { description, diagramType, userLanguage } = req.body;
    if (!description?.trim()) {
      return res.status(400).json({ error: 'Description is required' });
    }

    const isDataViz = ['treatment_timeline', 'medication_schedule', 'test_results_visualization'].includes(diagramType);

    const prompt = isDataViz
      ? `Create a polished HTML visual for a patient based on this description:

"${description}"

Rules:
- ACCURACY (critical): use ONLY the exact numbers, units, and structure/label names that appear in the description above — never invent, round, or change a value, and never add a number the description did not state. If no specific number is given, show the relationship qualitatively rather than guessing one. Draw exactly the measurement/structure named; do not substitute a related concept.
- Output ONLY a single self-contained <div> element — no explanation, no markdown, no code fences
- No <html>, <body>, <head>, or <script> tags. No external resources. Inline styles only.
- Width 100%, height auto. Clean sans-serif font, 13px base.
- Color palette: #1565c0 dark blue, #1e88e5 mid blue, #42a5f5 light blue, #43a047 green, #ef5350 red, #ffb74d amber, #546e7a gray, #37474f dark text, #eceff1 very light bg, white
- For timelines: a vertical timeline — large numbered circles (32px, filled #1e88e5, white number) connected by a 2px #90caf9 line, each step has a bold title and 1-2 lines of description. Good whitespace.
- For medication schedules: a styled table or card grid grouped by time of day. Each row has a time label badge on the left and medication name(s) on the right. Use light color backgrounds per row.
- For test result scales: a horizontal gradient bar (green→amber→red) 400px wide, with a triangle marker showing patient value, numeric ticks below, "Normal range" bracketed, and a clear "Your result" callout above the marker.
- Every element must be clearly readable by a non-medical patient.
- Start your response with <div and end with </div>`

      : `Create a clean, patient-friendly SVG medical illustration for: "${description}"

Rules:
- ACCURACY (critical): use ONLY the exact numbers, units, and structure/label names in the description above — never invent, round, or change a value, and never add a number the description did not state. Draw exactly the structure/measurement named; do NOT substitute or relabel it as a related concept (e.g., never draw "wall thickness" when the description is a chamber's internal diameter). If no number is given, show it qualitatively.
- Output ONLY the raw SVG, starting with <svg and ending with </svg>. No markdown, no code fences, no prose.
- viewBox="0 0 520 340" width="100%" height="auto"
- KEEP IT COMPACT — aim for a clear, readable brochure-style figure, NOT an exhaustively detailed one. Use simple shapes and smooth <path> curves. You do NOT need a gradient on every element — one or two <linearGradient> defs are plenty. Favor clarity over realism, and keep the whole SVG well under 3000 tokens so it is never cut off.
- Draw and label every structure named in the description. Thin leader lines (1px #546e7a) to labels placed in clear space so they don't overlap structures; font-weight="600", font-size 11-12 for names.
- LABELS: every label sits wholly inside x 12–508 and y 12–332 — measure ~6.5px per character at 11px. A leader line runs from the structure to the NEAREST EDGE of its label and stops there; it never crosses any text. No two labels overlap. Draw all <text> after all shapes and lines.
- ANATOMY: draw an organ as ONE continuous, connected shape in its true order and orientation (as seen facing the patient: the patient's right on the viewer's left). Every segment touches its neighbours — nothing floats detached. Draw recognisable anatomy, never an abstract wedge or blob standing in for it.
- FINDINGS: mark each finding at its location with a distinct symbol per kind (e.g. dot = polyp, small open circle = pouch, cluster = hemorrhoids) and its count in the label.
- LEGEND: if you use more than one symbol, add a legend in its own row along the bottom of the figure, inside the viewBox, one entry per symbol with its full text.
- PROCEDURES: when the description names more than one tool or step, draw separate side-by-side panels numbered 1, 2, … — one tool or step per panel, each with a one-line caption. Never draw two tools acting on the same spot at once.
- Highlight any injury/problem area with a dashed red outline (#ef5350) and a light red fill (#ef535033).
- Palette: #cfd8dc/#b0bec5 bone, #a5d6a7/#66bb6a muscle, #ef5350 injury, #1e88e5/#42a5f5 fluid/joint, #ffcc80 cartilage, #37474f text, #546e7a secondary.
- Short <text> title top-left (font-size 13, font-weight 700, #37474f). All styles inline — no CSS classes, no <style> blocks.`;

    let text = '';
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const msg = await anthropic.messages.create({
          model: MODELS.DEEP,
          // SVG/HTML output: 1500 truncated it (no closing tag → regex failed).
          // 8000 gives ample headroom; the prompts above are bounded to stay well under.
          max_tokens: 8000,
          messages: [{ role: 'user', content: withLanguage(prompt, userLanguage) + withLocaleContext(req.body.userLocale, req.body.userCurrency, req.body.userRegion) }],
        });
        text = (msg.content.find(i => i.type === 'text')?.text || '').trim();
        break;
      } catch (retryErr) {
        if (attempt === 3) throw retryErr;
        await new Promise(r => setTimeout(r, 1000 * attempt));
      }
    }

    if (isDataViz) {
      const match = text.match(/<div[\s\S]*<\/div>/i);
      if (!match) throw new Error('Model did not return a <div> element');
      res.json({ html: stripUnsafeMarkup(match[0]), type: 'html' });
    } else {
      const match = text.match(/<svg[\s\S]*<\/svg>/i);
      if (!match) throw new Error('Model did not return an <svg> element');
      res.json({ html: stripUnsafeMarkup(match[0]), type: 'svg' });
    }

  } catch (error) {
    console.error('Diagram generation error:', error);
    res.status(500).json({ error: 'Could not generate diagram. Please try again.' });
  }
});

module.exports = router;
