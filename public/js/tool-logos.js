// Which logo or icon each AI tool choice uses. Shared by the browser (logos.js)
// and the PDF export (src/export/tool-logos.js). Files live in /img/ai/,
// with sources and trademark notes in /img/ai/NOTICE.txt.

/** key -> { file, mono?: single-colour dark mark (inverted in dark mode), appIcon?: full-bleed square icon } */
export const AI_TOOL_LOGOS = {
  chatgpt: { file: 'chatgpt.svg', mono: true },
  claude: { file: 'claude.svg' },
  gemini: { file: 'gemini.svg' },
  copilot: { file: 'copilot.svg' },
  perplexity: { file: 'perplexity.svg' },
  deepseek: { file: 'deepseek.svg' },
  grok: { file: 'grok.svg', mono: true },
  meta: { file: 'meta.svg' },
  mistral: { file: 'mistral.svg' },
  openevidence: { file: 'openevidence.png', appIcon: true },
  lumineticscore: { file: 'lumineticscore.png' },
  eyeart: { file: 'eyeart.svg', mono: true },
  aeye: { file: 'aeye.svg' },
};

/** Neutral stroke icons (names from icons.js) for choices that are not a single product. */
export const AI_TOOL_ICONS = {
  scribe: 'mic',
  device_ai: 'scan',
  none: 'ban',
  other: 'plus',
};

/**
 * Device manufacturer logos in /img/makers/ (key -> PNG file, trimmed, transparent background).
 * Shown on a light plate in both themes. Sources in /img/makers/NOTICE.txt.
 */
export const MAKER_LOGOS = {
  zeiss: 'zeiss.png',
  topcon: 'topcon.png',
  nidek: 'nidek.png',
  haagstreit: 'haagstreit.png',
  oculus: 'oculus.png',
  heidelberg: 'heidelberg.png',
  canon: 'canon.png',
  tomey: 'tomey.png',
  reichert: 'reichert.png',
  huvitz: 'huvitz.png',
  visionix: 'visionix.png',
  keeler: 'keeler.png',
  optopol: 'optopol.png',
  cso: 'cso.png',
  alcon: 'alcon.png',
  diagnosys: 'diagnosys.png',
  lkc: 'lkc.png',
  metrovision: 'metrovision.png',
  roland: 'roland.png',
};

/** Icons for manufacturer answers without a logo. */
export const MAKER_ICONS = {
  unsure: 'help',
  other: 'plus',
};
