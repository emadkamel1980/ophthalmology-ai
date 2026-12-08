// Logo elements for the AI tool and manufacturer choices, used by the survey and the admin dashboard.
import { h, icon } from './ui.js';
import { AI_TOOL_LOGOS, AI_TOOL_ICONS, MAKER_LOGOS, MAKER_ICONS } from './tool-logos.js';

const MAKER_SIZES = { plate: '', 'plate-sm': ' is-sm', inline: ' is-inline' };

/**
 * Manufacturer wordmark on a light plate (or a neutral icon when there is no logo).
 * @param {'plate'|'plate-sm'|'inline'} variant  survey chips, admin charts, or tags
 */
export function makerLogo(key, variant = 'plate') {
  const file = MAKER_LOGOS[key];
  const generic = icon(MAKER_ICONS[key] || 'factory');
  if (!file && variant === 'inline') return h('span', { class: 'tool-mark is-generic', 'aria-hidden': 'true' }, generic);
  const size = MAKER_SIZES[variant] ?? '';
  if (!file) return h('span', { class: `maker-logo is-generic${size}`, 'aria-hidden': 'true' }, generic);
  return h(
    'span',
    { class: `maker-logo${size}`, 'aria-hidden': 'true' },
    h('img', { src: `/img/makers/${file}`, alt: '', class: 'maker-img', decoding: 'async', draggable: 'false' }),
  );
}

function graphic(tool) {
  const logo = AI_TOOL_LOGOS[tool];
  if (!logo) return icon(AI_TOOL_ICONS[tool] || 'plus');
  const kind = logo.mono ? ' is-mono' : logo.appIcon ? ' is-app-icon' : '';
  return h('img', { src: `/img/ai/${logo.file}`, alt: '', class: `tool-img${kind}`, decoding: 'async', draggable: 'false' });
}

/**
 * Decorative logo for an AI tool (the tool's name is always shown next to it).
 * @param {string} tool  key from AI_TOOLS
 * @param {'tile'|'tile-sm'|'inline'} variant  framed tile (survey chips, stats), smaller tile (charts), or bare (tags)
 */
export function toolLogo(tool, variant = 'tile') {
  const generic = !AI_TOOL_LOGOS[tool] ? ' is-generic' : '';
  const cls = variant === 'inline' ? 'tool-mark' : `tool-logo${variant === 'tile-sm' ? ' is-sm' : ''}`;
  return h('span', { class: cls + generic, 'aria-hidden': 'true' }, graphic(tool));
}
