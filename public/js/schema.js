// Shared between the browser and the Node server (ES module).
// Option keys are stored in the database; labels live in i18n.js.

export const SPECIALTY = 'ophthalmology';

export const SUBSPECIALTIES = [
  'general',
  'cataract',
  'cornea',
  'refractive',
  'glaucoma',
  'medical_retina',
  'vitreoretinal',
  'uveitis',
  'pediatric',
  'neuro',
  'oculoplastics',
  'oncology',
  'pathology',
  'low_vision',
  'genetics',
  'trauma',
  'other',
];

// Grouped for display. Brand names are not translated.
export const AI_TOOL_GROUPS = [
  {
    key: 'general',
    tools: ['chatgpt', 'claude', 'gemini', 'copilot', 'perplexity', 'deepseek', 'grok', 'meta', 'mistral'],
  },
  {
    key: 'clinical',
    tools: ['openevidence', 'scribe'],
  },
  {
    key: 'ophthalmic',
    tools: ['lumineticscore', 'eyeart', 'aeye', 'device_ai'],
  },
  {
    key: 'misc',
    tools: ['none', 'other'],
  },
];

export const AI_TOOLS = AI_TOOL_GROUPS.flatMap((g) => g.tools);

// Examination and pre-operative devices. Device names are shown in English in every language.
export const DEVICE_GROUPS = [
  { key: 'exam', items: ['autoref', 'nct', 'lensmeter', 'slitlamp', 'phoropter', 'applanation'] },
  {
    key: 'imaging',
    items: ['pentacam', 'biometer', 'oct', 'dryeye', 'fundus', 'perimeter', 'topographer', 'specular', 'ultrasound'],
  },
  // Visual electrophysiology
  { key: 'electro', items: ['erg', 'vep', 'eog'] },
  { key: 'misc', items: ['other'] },
];
export const DEVICES = DEVICE_GROUPS.flatMap((g) => g.items);

// Device manufacturers ("unsure" is exclusive, like "none" for AI tools).
export const MANUFACTURER_GROUPS = [
  {
    key: 'brands',
    items: [
      'zeiss',
      'topcon',
      'nidek',
      'haagstreit',
      'oculus',
      'heidelberg',
      'canon',
      'tomey',
      'reichert',
      'huvitz',
      'visionix',
      'keeler',
      'optopol',
      'cso',
      'alcon',
    ],
  },
  // Makers of visual electrophysiology systems (ERG, VEP, EOG)
  { key: 'electro', items: ['diagnosys', 'lkc', 'metrovision', 'roland'] },
  { key: 'misc', items: ['unsure', 'other'] },
];
export const MANUFACTURERS = MANUFACTURER_GROUPS.flatMap((g) => g.items);

/** Multi-select fields: key, allowed options, exclusive option (if any) and translation prefix. */
export const MULTI_FIELDS = [
  { key: 'aiTools', options: AI_TOOLS, exclusive: 'none', prefix: 'ai' },
  { key: 'devices', options: DEVICES, exclusive: null, prefix: 'dev' },
  { key: 'manufacturers', options: MANUFACTURERS, exclusive: 'unsure', prefix: 'mfr' },
];

/** "Would you use the first trial version for free and send us suggestions?" (labels: beta.yes / beta.no) */
export const BETA_OPTIONS = ['yes', 'no'];

export const LIMITS = {
  name: 120,
  email: 160,
  phone: 24,
  other: 120,
  longText: 3000,
  minLongText: 3,
};

export const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
// Digits, spaces, dashes, dots, parentheses and an optional leading +; 7–15 digits in total.
export const PHONE_RE = /^\+?[0-9\s\-().]{7,24}$/;

export function phoneDigits(phone) {
  return String(phone || '').replace(/\D/g, '').length;
}

/**
 * Validates and normalises a survey submission. Used by both client and server.
 * Returns { ok, errors: {field: code}, value }.
 */
export function validateSubmission(input) {
  const src = input && typeof input === 'object' ? input : {};
  const str = (v) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim() : '');
  const errors = {};

  const name = str(src.name).replace(/\s+/g, ' ');
  if (!name) errors.name = 'required';
  else if (name.length < 3) errors.name = 'tooShort';
  else if (name.length > LIMITS.name) errors.name = 'tooLong';

  const subspecialty = str(src.subspecialty);
  if (!subspecialty) errors.subspecialty = 'required';
  else if (!SUBSPECIALTIES.includes(subspecialty)) errors.subspecialty = 'invalid';

  const subspecialtyOther = subspecialty === 'other' ? str(src.subspecialtyOther).slice(0, LIMITS.other) : '';
  if (subspecialty === 'other' && !subspecialtyOther) errors.subspecialtyOther = 'required';

  const email = str(src.email).toLowerCase();
  if (!email) errors.email = 'required';
  else if (email.length > LIMITS.email || !EMAIL_RE.test(email)) errors.email = 'invalidEmail';

  const phone = str(src.phone).replace(/\s+/g, ' ');
  const digits = phoneDigits(phone);
  if (!phone) errors.phone = 'required';
  else if (!PHONE_RE.test(phone) || digits < 7 || digits > 15) errors.phone = 'invalidPhone';

  // Multi-select questions (AI tools, devices, manufacturers), each with an optional "Other" text.
  const multi = {};
  for (const { key, options, exclusive } of MULTI_FIELDS) {
    let picked = Array.isArray(src[key]) ? src[key].filter((v) => typeof v === 'string') : [];
    picked = [...new Set(picked)].filter((v) => options.includes(v));
    if (exclusive && picked.includes(exclusive)) picked = [exclusive];
    if (!picked.length) errors[key] = 'pickOne';
    const other = picked.includes('other') ? str(src[`${key}Other`]).slice(0, LIMITS.other) : '';
    if (picked.includes('other') && !other) errors[`${key}Other`] = 'required';
    multi[key] = picked;
    multi[`${key}Other`] = other;
  }

  const currentNeeds = str(src.currentNeeds);
  if (!currentNeeds) errors.currentNeeds = 'required';
  else if (currentNeeds.length < LIMITS.minLongText) errors.currentNeeds = 'tooShort';
  else if (currentNeeds.length > LIMITS.longText) errors.currentNeeds = 'tooLong';

  const desiredFeatures = str(src.desiredFeatures);
  if (!desiredFeatures) errors.desiredFeatures = 'required';
  else if (desiredFeatures.length < LIMITS.minLongText) errors.desiredFeatures = 'tooShort';
  else if (desiredFeatures.length > LIMITS.longText) errors.desiredFeatures = 'tooLong';

  const betaTrial = BETA_OPTIONS.includes(src.betaTrial) ? src.betaTrial : '';
  if (!betaTrial) errors.betaTrial = 'choose';

  if (src.consent !== true) errors.consent = 'consent';

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    value: {
      name,
      specialty: SPECIALTY,
      subspecialty,
      subspecialtyOther,
      email,
      phone,
      aiTools: multi.aiTools,
      aiToolsOther: multi.aiToolsOther,
      devices: multi.devices,
      devicesOther: multi.devicesOther,
      manufacturers: multi.manufacturers,
      manufacturersOther: multi.manufacturersOther,
      currentNeeds,
      desiredFeatures,
      betaTrial,
      consent: src.consent === true,
    },
  };
}
