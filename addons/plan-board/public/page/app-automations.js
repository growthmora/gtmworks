import { el, t } from './shared.js';
import { icon } from '../auto-icons.mjs';

/** gtmworks's Connect apps, outside the frame: the Company's apps in Settings. */
const connectApps = () => new URL('../../settings?section=apps', document.baseURI).href;

// App automations (#2595, spec #2350; decided on #2449): the Automation panel's "View apps". An outside service is a
// Hermes App, connected in gtmworks's Connect apps, so this view is the empty state the reference draws and a link there:
// the Plan board keeps no catalogue of apps of its own, and none adds a trigger or an action to its rules.
/** The empty state's drawing: the reference's rings with a plug in them, in the Plan board's own colours. */
function art() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [key, value] of Object.entries({ class: 'art', viewBox: '0 0 160 152', width: '160', height: '152', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(key, value);
  svg.innerHTML = '<circle cx="80" cy="76" r="64" fill="none" stroke="var(--pb-divider)" stroke-width="10"/>'
    + '<circle cx="80" cy="76" r="40" fill="var(--pb-surface-sunken)" stroke="var(--pb-divider)" stroke-width="4"/>'
    + '<rect x="66" y="62" width="28" height="28" rx="7" fill="var(--pb-acc-purple-3)"/>'
    + '<path d="M76 70v4M84 70v4M73 74h14v2a7 7 0 0 1-14 0zM80 83v3" fill="none" stroke="var(--pb-acc-on-bold)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>';
  return svg;
}

/** The view: its title and lede, and the empty state with its way to Connect apps. */
export function drawApps(main) {
  main.append(el('div', { class: 'au-head' }, el('h1', { id: 'automation-title', tabindex: '-1', text: t('appsTitle') })),
    el('p', { class: 'st-lede', text: t('appsSaid') }),
    el('div', { class: 'au-empty', 'data-empty': 'apps' }, art(), el('div', {},
      el('strong', { text: t('appsNone') }),
      el('a', { class: 'au-link', id: 'automation-connect-apps', href: connectApps(), target: '_top' }, el('span', { text: t('appsConnect') }), icon('external')))));
}
