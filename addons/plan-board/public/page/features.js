import { el, showHere, t } from './shared.js';
import { boardId, refresh, write } from './board.js';
import { draw } from './lists.js';
import { closeBoardMenu, closed, drawBoardMenu, drawHead, heads, menuGraphic, morePanels, showPanel } from './board-menu.js';
import { isAdmin } from './who.js';
import { held } from './state.js';
import { featureWord, featureWords } from './activity-words.js';
import { icon } from '../auto-icons.mjs';

/** When this area starts: its menu item is in the board menu before it is first drawn (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels' };

// The board's Power-Ups (#1386, spec #1365 story 20; the Trello look #2361), from the board's head (its plug) and its
// menu: Custom Fields, Voting, Card aging, Calendar sync, the Map and List Limits (#2449), each built into the board and
// turned on or off for it by its Admins; everyone else reads which are on. A feature that is off is offered nowhere on
// the board (each area asks `featureOn`). Voting has its settings (who may vote, whether the count shows before a person
// votes), saved as the board's own. The outside services of the reference's catalogue are links to gtmworks's Connect
// apps (Omar, 2026-12-11): none is installed, stored or run by the Plan board, and none is added or removed here.
// The same six, in the same order, as `boardFeatures` in ../../contract.mjs, which the page cannot import: change both.
export const features = ['customFields', 'voting', 'cardAging', 'calendarSync', 'map', 'listLimits'];
/** Whether the board has a feature on. */
export const featureOn = feature => Boolean(held.board?.features?.[feature]);

/** Each Power-Up's own icon, category and hue, as the approved directory draws it. */
const looks = {
  customFields: { icon: 'textField', category: 'powerUpsCategoryBoard', colour: 'purple' },
  voting: { icon: 'star', category: 'powerUpsCategoryComm', colour: 'green' },
  cardAging: { icon: 'clock', category: 'powerUpsCategoryBoard', colour: 'orange' },
  calendarSync: { icon: 'calendar', category: 'powerUpsCategoryBoard', colour: 'blue' },
  map: { icon: 'pin', category: 'powerUpsCategoryBoard', colour: 'sky' },
  listLimits: { icon: 'sort', category: 'powerUpsCategoryBoard', colour: 'red' },
};
/** A Power-Up as the directory reads it: its feature, name and what it does. */
const catalogue = () => features.map(feature => ({ feature, ...looks[feature] }));
/**
 * The outside services of the reference's directory (#2449): each a tile with its maker's initials and a link to
 * gtmworks's Connect apps, where the Company's apps are connected through Hermes (ADR 0033, ADR 0039). Their names are
 * the services' own, said alike in both languages; what each is for is in the catalogues.
 */
const outside = [
  ['googleDrive', 'Google Drive', 'Google', 'GD', 'yellow', 'powerUpsCategoryFiles'], ['slack', 'Slack', 'Slack', 'S', 'purple', 'powerUpsCategoryComm'],
  ['dropbox', 'Dropbox', 'Dropbox', 'DB', 'blue', 'powerUpsCategoryFiles'], ['miro', 'Miro', 'Miro', 'M', 'yellow', 'powerUpsCategoryProduct'],
  ['figma', 'Figma', 'Figma', 'F', 'pink', 'powerUpsCategoryProduct'], ['github', 'GitHub', 'GitHub', 'GH', 'black', 'powerUpsCategoryDev'],
  ['zapier', 'Zapier', 'Zapier', 'Z', 'orange', 'powerUpsCategoryAutomation'], ['hubspot', 'HubSpot', 'HubSpot', 'H', 'orange', 'powerUpsCategorySales'],
  ['googleCalendar', 'Google Calendar', 'Google', 'GC', 'blue', 'powerUpsCategoryIt'], ['canva', 'Canva', 'Canva', 'C', 'sky', 'powerUpsCategoryMarketing'],
  ['buffer', 'Buffer', 'Buffer', 'B', 'black', 'powerUpsCategoryMarketing'], ['bambooHr', 'BambooHR', 'BambooHR', 'BH', 'lime', 'powerUpsCategoryHr'],
  ['googleSheets', 'Google Sheets', 'Google', 'GS', 'green', 'powerUpsCategoryAnalytics'],
].map(([id, name, maker, initials, colour, category]) => ({ id, name, maker, initials, colour, category, said: `powerUpsOutside${id[0].toUpperCase()}${id.slice(1)}` }));
/** gtmworks's Connect apps, in Settings, outside the Plan board's frame. */
const connectApps = () => new URL('../../settings?section=apps', document.baseURI).href;
const nameOf = feature => featureWord(feature);
const saidOf = feature => t(featureWords[feature][1]);
Object.assign(held, { puOpen: false, puDirectory: false, puView: 'featured', puQuery: '', puDetail: null, puSettings: null, puSaid: '', puAnchor: null });

/** A feature turned on or off by one of the board's Admins: drawn at once, put back when the store refuses it. */
async function turn(feature, on) {
  const before = held.board.features[feature], aging = held.board.settings.cardAging;
  // A style chosen in Settings while this write is on its way is newer than its answer (board-menu.js counts them).
  const styles = held.agingChoices ?? 0;
  held.board.features[feature] = on;
  if (feature === 'cardAging') held.board.settings.cardAging = on ? 'fade' : 'off';
  held.puSaid = '';
  drawHead(); draw(); drawBoardMenu(); drawPowerUps();
  const made = await write('PATCH', `boards/${boardId}/features`, { feature, on });
  if (!made) { held.board.features[feature] = before; held.board.settings.cardAging = aging; held.puSaid = t('saveFailed'); }
  else {
    // Card aging comes back in the style the store kept for it, which may be another Admin's since this page read it.
    if (made.cardAging && (held.agingChoices ?? 0) === styles) held.board.settings.cardAging = made.cardAging;
    held.puSaid = t(on ? 'powerUpsEnabledFlag' : 'powerUpsDisabledFlag', nameOf(feature));
  }
  drawHead(); draw(); drawBoardMenu(); drawPowerUps();
  document.getElementById(`feature-${feature}`)?.focus();
}
/** A card aging style chosen in a Power-Up's settings: saved as the board's, drawn on its cards at once. */
async function saveAging(style) {
  held.agingChoices = (held.agingChoices ?? 0) + 1;
  const before = held.board.settings.cardAging;
  held.board.settings.cardAging = style;
  held.puSaid = '';
  draw();
  const made = await write('PATCH', `boards/${boardId}`, { cardAging: style });
  if (!made) { held.board.settings.cardAging = before; held.puSaid = t('saveFailed'); }
  else held.puSaid = t('powerUpsSaved');
  draw();
  drawPowerUps();
  document.getElementById(`pu-aging-${style}`)?.focus();
}
const mayChange = () => isAdmin && !closed;
/** One of Voting's settings chosen in its Power-Up's settings (#2449): saved as the board's, drawn on its cards at once. */
async function saveSetting(name, value, focus) {
  const before = held.board.settings[name];
  held.board.settings[name] = value;
  held.puSaid = '';
  draw();
  const made = await write('PATCH', `boards/${boardId}`, { [name]: value });
  if (!made) { held.board.settings[name] = before; held.puSaid = t('saveFailed'); }
  else held.puSaid = t('powerUpsSaved');
  // Which voters each card's read sends the person follows Hide votes (#2825): the board is read again for them.
  if (made && name === 'votesHidden') refresh();
  draw();
  drawPowerUps();
  document.getElementById(focus)?.focus();
}

/** The empty popover's illustration: the reference's own drawing, its rings and four small tiles (#2361). */
function popArt() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [key, value] of Object.entries({ class: 'art', viewBox: '0 0 160 152', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(key, value);
  svg.innerHTML = '<circle cx="80" cy="76" r="64" fill="none" stroke="var(--pu-ring)" stroke-width="10"/>'
    + '<circle cx="80" cy="76" r="40" fill="var(--pb-surface-sunken)" stroke="var(--pu-ring)" stroke-width="4"/>'
    + '<rect x="66" y="62" width="28" height="28" rx="7" fill="var(--pb-acc-purple-3)"/>'
    + '<path d="M73 80h5v-5h5v-5h5" fill="none" stroke="var(--pb-acc-on-bold)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<rect x="16" y="56" width="26" height="26" rx="13" fill="var(--pb-surface-overlay)" stroke="var(--pb-divider)"/><rect x="23" y="63" width="12" height="12" rx="3" fill="var(--pb-acc-green-3)"/>'
    + '<rect x="118" y="38" width="26" height="26" rx="13" fill="var(--pb-surface-overlay)" stroke="var(--pb-divider)"/><rect x="125" y="45" width="12" height="12" rx="3" fill="var(--pb-acc-blue-3)"/>'
    + '<rect x="66" y="2" width="26" height="26" rx="13" fill="var(--pb-surface-overlay)" stroke="var(--pb-divider)"/><rect x="73" y="9" width="12" height="12" rx="3" fill="var(--pb-acc-orange-3)"/>'
    + '<rect x="96" y="118" width="26" height="26" rx="13" fill="var(--pb-surface-overlay)" stroke="var(--pb-divider)"/><rect x="103" y="125" width="12" height="12" rx="3" fill="var(--pb-acc-pink-3)"/>'
    + '<rect x="34" y="110" width="22" height="22" rx="11" fill="var(--pb-surface-overlay)" stroke="var(--pb-divider)"/><rect x="40" y="116" width="10" height="10" rx="2" fill="var(--pb-acc-sky-3)"/>';
  return svg;
}

/** A Power-Up's icon tile, its hue and its own glyph. */
const tile = (power, size) => el('span', { class: `pu-ico${size ? ` s${size}` : ''}`, style: `--pu-bg: var(--pb-acc-${power.colour}-3); color: var(--pb-acc-on-bold)`, 'aria-hidden': 'true' },
  icon(power.icon, size === 64 ? 32 : size === 24 ? 14 : 20));

/**
 * What a Power-Up leaves on the board when it is turned off (#3704, Hermes's answer on #3704): the cards holding its
 * fields, votes or places and the lists with a card limit, said in a line; none when the board does not use it.
 */
function leftBy(feature) {
  const cards = [...held.board.lists.flatMap(list => list.cards)];
  const count = feature === 'customFields' ? cards.filter(card => Object.keys(card.fields ?? {}).length).length
    : feature === 'voting' ? cards.filter(card => card.voters?.length).length
    : feature === 'map' ? cards.filter(card => card.location).length
    : feature === 'listLimits' ? held.board.lists.filter(list => list.cardLimit != null).length : 0;
  return count ? t(`powerUpsLeaves_${feature}`, String(count)) : null;
}
/** The Power-Up whose turning off waits for its Admin to say yes, and from where: the directory's card or its settings. */
let asking = null;
/** Turns a Power-Up off, asking first when the board uses it (#3704). @param {string} feature @param {string} from */
function turnOff(feature, from, after = () => {}) {
  if (asking?.feature !== feature && leftBy(feature)) { asking = { feature, from }; drawPowerUps(); document.getElementById('pu-off-confirm')?.focus(); return; }
  asking = null;
  return turn(feature, false).then(after);
}
/** The question asked before a used Power-Up is turned off: what it leaves, Turn off and Cancel. */
const askOff = (power, after) => el('div', { class: 'pu-off-ask', role: 'group', 'aria-labelledby': 'pu-off-said' },
  el('p', { id: 'pu-off-said', text: `${t('powerUpsTurnOffAsk', nameOf(power.feature))} ${leftBy(power.feature) ?? ''}` }),
  el('div', { class: 'pu-off-row' }, el('button', { type: 'button', class: 'btn btn-danger', id: 'pu-off-confirm', text: t('powerUpsTurnOff'), onclick: () => turnOff(power.feature, asking.from, after) }),
    el('button', { type: 'button', class: 'btn', id: 'pu-off-cancel', text: t('cancel'), onclick: () => { asking = null; drawPowerUps(); (document.getElementById(`feature-${power.feature}`) ?? document.getElementById('power-ups-disable'))?.focus(); } })));
/** A Power-Up's Add or Remove button: on, it is removed; off, it is added. Its id keeps the feature's own. */
const toggleButton = power => {
  const on = featureOn(power.feature);
  if (on && asking?.feature === power.feature && asking.from === 'directory') return askOff(power);
  return el('button', { type: 'button', class: on ? 'btn' : 'btn btn-primary', id: `feature-${power.feature}`, 'data-ptoggle': power.feature,
    'aria-pressed': String(on), disabled: !mayChange(), text: t(on ? 'powerUpsRemove' : 'powerUpsAddOne'),
    onclick: () => on ? turnOff(power.feature, 'directory') : turn(power.feature, true) });
};

/** One Power-Up's card in the directory: its icon, name, maker, what it does, its category and Add or Remove. */
const card = power => el('article', { class: 'pu-card', 'data-power-up': power.feature, 'aria-labelledby': `pu-name-${power.feature}` }, el('div', { class: 'hd' }, tile(power),
    el('button', { type: 'button', class: 'pu-name-btn', 'data-pdetail': power.feature, onclick: () => { held.puDetail = power.feature; drawPowerUps(); document.querySelector('#power-ups-directory [data-x="back"]')?.focus(); } },
      el('strong', { id: `pu-name-${power.feature}`, text: nameOf(power.feature) }), el('span', { text: t('powerUpsBy', 'gtmworks') }))),
  el('p', { text: saidOf(power.feature) }),
  el('div', { class: 'ft' }, el('span', { class: 'stat' }, icon('tag', 12), el('span', { text: t(power.category) })), el('span', { class: 'grow' }), toggleButton(power)));

/** An outside service's tile: its maker's initials on its hue, as the reference draws a third party's. */
const outsideTile = (service, size) => el('span', { class: `pu-ico pu-mono${size ? ` s${size}` : ''}`, style: `--pu-bg: var(--pb-acc-${service.colour}-3); color: var(--pb-acc-on-bold)`, 'aria-hidden': 'true', text: service.initials });
/** An outside service's card: what it is for, and the way to it, which is Connect apps; nothing is added to the board. */
const outsideCard = service => el('article', { class: 'pu-card pu-outside', 'data-outside': service.id }, el('div', { class: 'hd' }, outsideTile(service),
    el('span', { class: 'pu-name-btn' }, el('strong', { dir: 'ltr', text: service.name }), el('span', { text: t('powerUpsBy', service.maker) }))),
  el('p', { text: t(service.said) }),
  el('div', { class: 'ft' }, el('span', { class: 'stat' }, icon('tag', 12), el('span', { text: t(service.category) })), el('span', { class: 'grow' }),
    el('a', { class: 'btn', href: connectApps(), target: '_top', id: `outside-${service.id}`, 'aria-label': t('powerUpsConnectNamed', service.name) }, icon('external', 12), el('span', { text: t('powerUpsConnect') }))));
/** The categories, in the reference's order, of the board's own and the outside ones. */
const categories = () => [...new Set([...catalogue().map(power => power.category), ...outside.map(service => service.category)])];

/** The directory's side menu: Featured, Made by gtmworks, Enabled and Custom, then the categories. */
function drawNav() {
  const enabled = catalogue().filter(power => featureOn(power.feature)).length;
  // The search heads the side menu, as design-reference-layout's Power-Ups page draws it (#3704).
  const search = el('input', { class: 'input', type: 'search', id: 'pu-search', placeholder: t('powerUpsSearch'), 'aria-label': t('powerUpsSearch'), value: held.puQuery });
  search.addEventListener('input', () => { held.puQuery = search.value; held.puDetail = null; drawPowerUps(); const again = document.getElementById('pu-search'); again.focus(); again.setSelectionRange(again.value.length, again.value.length); });
  const nav = el('nav', { class: 'pu-nav', 'aria-label': t('powerUps') }, el('h2', {}, icon('plug', 20), el('span', { text: t('powerUps') })),
    el('label', { class: 'pu-search' }, icon('search', 16), search));
  for (const [view, said] of [['featured', 'powerUpsFeatured'], ['made', 'powerUpsMade'], ['enabled', 'powerUpsEnabledNav'], ['custom', 'powerUpsCustom']]) {
    nav.append(el('button', { type: 'button', 'data-pv': view, 'aria-current': !held.puQuery && held.puView === view ? 'true' : undefined, onclick: () => {
      held.puView = view; held.puQuery = ''; held.puDetail = null; drawPowerUps(); document.querySelector(`#power-ups-directory [data-pv="${view}"]`)?.focus(); } },
    el('span', { text: t(said) }), view === 'enabled' ? el('span', { class: 'count-pill', text: String(enabled) }) : null));
  }
  nav.append(el('h3', { text: t('powerUpsCategories') }));
  for (const category of categories()) nav.append(el('button', { type: 'button', 'data-pv': category,
    'aria-current': !held.puQuery && held.puView === category ? 'true' : undefined, text: t(category), onclick: () => {
      held.puView = category; held.puQuery = ''; held.puDetail = null; drawPowerUps(); document.querySelector(`#power-ups-directory [data-pv="${category}"]`)?.focus(); } }));
  if (!held.puQuery) queueMicrotask(() => showHere(nav));
  return nav;
}
/** The directory's body: its search, its title, its cards or its one Power-Up opened. */
function drawDirectoryBody() {
  const all = catalogue();
  const body = el('div', { class: 'pu-body', id: 'pu-body' });
  if (held.puDetail) {
    const power = all.find(one => one.feature === held.puDetail);
    body.append(el('button', { type: 'button', class: 'pu-back', 'data-x': 'back', onclick: () => { const was = held.puDetail; held.puDetail = null; drawPowerUps(); document.querySelector(`#power-ups-directory [data-pdetail="${was}"]`)?.focus(); } },
      icon('chevLeft', 16), el('span', { text: t('powerUpsBack') })),
    el('div', { class: 'pu-detail-h' }, tile(power, 64), el('span', { class: 'field' }, el('strong', { text: nameOf(power.feature) }), el('span', { text: t('powerUpsBy', 'gtmworks') })), toggleButton(power)),
    el('div', { class: 'pu-detail' }, el('h2', { text: t('powerUpsOverview') }), el('p', { text: saidOf(power.feature) }),
      el('ul', {}, el('li', { text: t(power.category) }), el('li', { text: t('powerUpsBy', 'gtmworks') }))));
  } else {
    const query = held.puQuery.trim().toLocaleLowerCase();
    let shown = all, services = outside, title = t('powerUpsFeatured'), lede = t('featuresBuiltIn');
    if (held.puView === 'made') { shown = all; services = []; title = t('powerUpsMade'); lede = ''; }
    else if (held.puView === 'enabled') { shown = all.filter(power => featureOn(power.feature)); services = []; title = t('powerUpsEnabledNav'); lede = shown.length ? '' : t('powerUpsNone'); }
    else if (held.puView === 'custom') { shown = []; services = []; title = t('powerUpsCustom'); lede = t('powerUpsCustomNone'); }
    else if (held.puView !== 'featured') { shown = all.filter(power => power.category === held.puView); services = outside.filter(service => service.category === held.puView); title = t(held.puView); lede = ''; }
    if (query) {
      shown = shown.filter(power => `${nameOf(power.feature)} ${saidOf(power.feature)}`.toLocaleLowerCase().includes(query));
      services = services.filter(service => `${service.name} ${service.maker} ${t(service.said)}`.toLocaleLowerCase().includes(query));
      title = t('powerUpsSearch'); lede = shown.length || services.length ? '' : t('powerUpsNoMatch', held.puQuery);
    }
    body.append(el('h2', { text: title }), lede ? el('p', { class: 'lede', text: lede }) : el('div', { class: 'lede-gap' }),
      el('div', { class: 'pu-grid' }, shown.map(card), services.map(outsideCard)));
    if (services.length) body.append(el('p', { class: 'lede pu-outside-note', text: t('powerUpsOutsideNote') }));
  }
  if (held.puSaid) body.append(el('p', { class: 'pu-said', role: 'status', text: held.puSaid }));
  return body;
}
/** The directory, a wide dialog over the board. */
export function drawDirectory() {
  if (!held.puDirectory || !held.board) { document.getElementById('power-ups-backdrop')?.remove(); return; }
  let backdrop = document.getElementById('power-ups-backdrop');
  if (!backdrop) {
    backdrop = el('div', { class: 'pu-backdrop', id: 'power-ups-backdrop', onclick: event => { if (event.target === backdrop) closePowerUps(); } });
    document.getElementById('board')?.append(backdrop);
  }
  const focused = document.activeElement?.id || null;
  // A page in the shared frame (#3704, design-reference-layout's Power-Ups): its head row is Back to the board, the plug
  // and "Power-Ups · <board>"; under it the side menu and the directory. Esc steps back from a Power-Up opened, then leaves.
  const back = t('automationBackTo', held.board.name);
  const pageHead = el('header', { class: 'au-pagehead pu-pagehead' },
    el('button', { type: 'button', class: 'ibtn', id: 'power-ups-close', 'aria-label': back, title: back, onclick: closePowerUps }, icon('chevLeft', 16)),
    icon('plug', 16), el('p', { class: 'au-pagetitle' }, el('strong', { text: t('powerUps') }), el('span', { class: 'au-pageboard', dir: 'auto', text: ` · ${held.board.name}` })),
    mayChange() ? null : el('span', { class: 'au-viewonly', text: t('automationViewOnly') }));
  const dir = el('section', { class: 'pu-dir', id: 'power-ups-directory', role: 'dialog', 'aria-label': t('powerUps') }, pageHead, el('div', { class: 'pu-page' }, drawNav(), drawDirectoryBody()));
  dir.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    if (held.puDetail) { const was = held.puDetail; held.puDetail = null; drawPowerUps(); document.querySelector(`#power-ups-directory [data-pdetail="${was}"]`)?.focus(); }
    else closePowerUps();
  });
  backdrop.replaceChildren(dir);
  if (focused) document.getElementById(focused)?.focus();
}

/** A Power-Up's settings in the popover: what the App draws, and its way to be removed. */
function settingsPanel(power) {
  const box = el('div', { class: 'pu-settings' }, el('div', { class: 'sec-h' }, el('button', { type: 'button', class: 'ibtn', id: 'power-ups-settings-back', 'aria-label': t('back'), title: t('back'),
    onclick: () => { held.puSettings = null; drawPowerUps(); document.querySelector(`[data-pset="${power.feature}"]`)?.focus(); } }, icon('chevLeft', 16)),
  el('strong', { text: nameOf(power.feature) })));
  if (power.feature === 'cardAging') {
    const radios = [['fade', 'agingFade'], ['wear', 'agingWear']].map(([style, said]) => el('label', { class: 'check' },
      el('input', { type: 'radio', id: `pu-aging-${style}`, name: 'pu-aging', value: style, checked: held.board.settings.cardAging === style, disabled: !mayChange(), onchange: () => saveAging(style) }),
      el('span', { text: t(said) })));
    box.append(el('div', { class: 'sec-h', text: t('powerUpsAgingMode') }), el('div', { role: 'radiogroup', class: 'pu-radios', 'aria-label': t('powerUpsAgingMode') }, radios));
  } else if (power.feature === 'voting') {
    const from = held.board.settings.votingFrom ?? 'members';
    const radios = [['members', 'powerUpsVotesMembers'], ['company', 'powerUpsVotesCompany']].map(([value, said]) => el('label', { class: 'check' },
      el('input', { type: 'radio', id: `pu-votes-${value}`, name: 'pu-votes', value, checked: from === value, disabled: !mayChange(), onchange: () => saveSetting('votingFrom', value, `pu-votes-${value}`) }),
      el('span', { text: t(said) })));
    box.append(el('div', { class: 'sec-h', text: t('powerUpsVotesFrom') }), el('div', { role: 'radiogroup', class: 'pu-radios', 'aria-label': t('powerUpsVotesFrom') }, radios),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', id: 'pu-votes-hidden', checked: Boolean(held.board.settings.votesHidden), disabled: !mayChange(),
        onchange: event => saveSetting('votesHidden', event.target.checked, 'pu-votes-hidden') }), el('span', { text: t('powerUpsHideVotes') })));
  } else if (power.feature === 'listLimits') box.append(el('p', { class: 'pop-note', text: t('powerUpsListLimitManage') }));
  else if (power.feature === 'customFields') box.append(el('p', { class: 'pop-note', text: t('powerUpsManageFields') }),
    el('button', { type: 'button', class: 'btn', id: 'power-ups-open-fields', text: t('powerUpsOpen'), onclick: () => { closePowerUps(); showPanel('fields'); } }));
  else if (power.feature === 'calendarSync') box.append(el('p', { class: 'pop-note', text: t('powerUpsCalendarManage') }),
    el('button', { type: 'button', class: 'btn', id: 'power-ups-open-calendar', text: t('powerUpsCalendarLink'), onclick: () => { closePowerUps(); showPanel('calendar'); } }));
  else box.append(el('p', { class: 'pop-note', text: saidOf(power.feature) }));
  const settled = () => { held.puSettings = null; drawPowerUps(); };
  box.append(el('div', { class: 'sep' }), asking?.feature === power.feature && asking.from === 'settings' ? askOff(power, settled)
    : el('button', { type: 'button', class: 'mi danger', id: 'power-ups-disable', disabled: !mayChange(), text: t('powerUpsDisable'), onclick: () => turnOff(power.feature, 'settings', settled) }));
  return box;
}

/** The popover the board's plug opens: the enabled Power-Ups, or the way to add one. */
export function drawPopover() {
  if (!held.puOpen || !held.board) { document.getElementById('power-ups-popover')?.remove(); document.getElementById('power-ups-popover-backdrop')?.remove(); return; }
  let backdrop = document.getElementById('power-ups-popover-backdrop');
  if (!backdrop) {
    backdrop = el('div', { class: 'pu-pop-backdrop', id: 'power-ups-popover-backdrop', onclick: event => { if (event.target === backdrop) closePowerUps(); } });
    document.getElementById('board')?.append(backdrop);
  }
  const enabled = catalogue().filter(power => featureOn(power.feature));
  const anchor = held.puAnchor, rect = anchor?.getBoundingClientRect();
  const box = el('section', { class: 'pu-popover', id: 'power-ups-popover', role: 'dialog', 'aria-label': t('powerUps') });
  if (rect) {
    box.style.top = `${Math.round(rect.bottom + 4)}px`;
    box.style.left = `${Math.round(Math.max(8, Math.min(rect.left, window.innerWidth - 312)))}px`;
  }
  const focused = document.activeElement?.id || null;
  const said = held.puSaid ? el('p', { class: 'pu-said', role: 'status', text: held.puSaid }) : '';
  const addButton = el('div', { class: 'pu-pop-foot' }, el('button', { type: 'button', class: 'btn btn-primary btn-block', id: 'power-ups-add', text: t('powerUpsAdd'), onclick: openDirectory }));
  if (held.puSettings) {
    const power = catalogue().find(one => one.feature === held.puSettings);
    box.append(el('div', { class: 'pu-pop' }, settingsPanel(power)), said);
  } else if (enabled.length) {
    const rows = enabled.map(power => el('div', { class: 'pu-en' }, tile(power, 24), el('span', { class: 'fill', text: nameOf(power.feature) }),
      el('button', { type: 'button', class: 'ibtn', 'data-pset': power.feature, 'aria-label': `${t('powerUpsSettings')}: ${nameOf(power.feature)}`, 'aria-haspopup': 'dialog', title: t('powerUpsSettings'),
        disabled: !mayChange(), onclick: () => { held.puSettings = power.feature; drawPowerUps(); document.getElementById('power-ups-settings-back')?.focus(); } }, icon('gear', 16))));
    box.append(el('div', { class: 'sec-h', text: t('powerUpsEnabled') }), el('div', { class: 'pu-enabled' }, rows), said, addButton);
  } else {
    box.append(el('div', { class: 'pu-pop' }, popArt(), el('p', { text: t('powerUpsPop') }), said), addButton);
  }
  box.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); closePowerUps(); } });
  backdrop.replaceChildren(box);
  if (focused) document.getElementById(focused)?.focus();
}

/** Whichever of the two is open, drawn again. */
export function drawPowerUps() {
  if (held.puDirectory) drawDirectory();
  if (held.puOpen) drawPopover();
}

/** The Power-Ups directory opened, its popover closed. */
export function openDirectory() {
  held.puOpen = false; held.puSettings = null; held.puDirectory = true; held.puView = 'featured'; held.puQuery = ''; held.puDetail = null; held.puSaid = '';
  document.getElementById('power-ups-popover')?.remove();
  document.getElementById('power-ups-popover-backdrop')?.remove();
  document.getElementById('power-ups-button')?.setAttribute('aria-expanded', 'false');
  if (held.menuOpen) closeBoardMenu();
  drawPowerUps();
  document.getElementById('pu-search')?.focus();
}
/** Both closed. */
export function closePowerUps() {
  held.puOpen = false; held.puDirectory = false; held.puSettings = null; held.puDetail = null; held.puSaid = '';
  document.getElementById('power-ups-popover')?.remove();
  document.getElementById('power-ups-popover-backdrop')?.remove();
  document.getElementById('power-ups-backdrop')?.remove();
  document.getElementById('power-ups-button')?.setAttribute('aria-expanded', 'false');
  document.getElementById('power-ups-button')?.focus();
}
/** The popover opened under the plug. */
export function openPowerUps(anchor) {
  if (held.puOpen) { closePowerUps(); return; }
  if (held.puDirectory) { held.puDirectory = false; document.getElementById('power-ups-backdrop')?.remove(); }
  held.puOpen = true; held.puSettings = null; held.puSaid = ''; held.puAnchor = anchor;
  drawPowerUps();
  plugButton.setAttribute('aria-expanded', 'true');
  document.querySelector('#power-ups-popover .pu-en .ibtn, #power-ups-popover .btn')?.focus();
}

/** Power-Ups in the board's head, beside Automation: the plug and its popover. */
const plugButton = el('button', { type: 'button', class: 'board-menu-button', id: 'power-ups-button', 'aria-haspopup': 'dialog', 'aria-controls': 'power-ups-popover',
  'aria-expanded': 'false', 'aria-label': t('powerUps'), title: t('powerUps') }, icon('plug'));
plugButton.addEventListener('click', () => openPowerUps(plugButton));
// Escape from the plug closes its popover too: a person who may not change the board's Power-Ups has nothing in it to focus (#3702).
plugButton.addEventListener('keydown', event => { if (event.key === 'Escape' && held.puOpen) { event.stopPropagation(); closePowerUps(); } });

/**
 * Whether the board's address asked for the directory (#2584): Applications' Power-Up admin portal opens `b/<board>?power-ups`.
 * It opens once the board is first drawn, and the request leaves the address, so a reload does not open it again.
 */
let directoryAsked = new URLSearchParams(location.search).has('power-ups');

/** The plug in the board's head, before Automation (the reference's order). */
heads.push(() => {
  const menu = document.getElementById('board-menu-button');
  if (!menu) return;
  if (directoryAsked && held.board) {
    directoryAsked = false;
    const query = new URLSearchParams(location.search); query.delete('power-ups');
    history.replaceState(history.state, '', `${location.pathname}${query.size ? `?${query}` : ''}${location.hash}`);
    queueMicrotask(openDirectory);
  }
  if (!plugButton.isConnected) menu.before(plugButton);
  const automation = document.getElementById('automation-button');
  if (automation && plugButton.nextElementSibling !== automation) automation.before(plugButton);
});

/** The board menu's item: the directory (#2361), with how many Power-Ups the board has on, as the reference draws it (#2449). */
export const start = () => morePanels.push({
  name: 'powerUps', title: 'powerUps', draw: body => body.append(),
  item: () => {
    const on = catalogue().filter(power => featureOn(power.feature)).length;
    const row = el('button', { type: 'button', id: 'menu-features', 'aria-label': `${t('powerUps')} (${t('powerUpsOnCount', String(on))})`, onclick: openDirectory },
      menuGraphic('grid'), el('span', { class: 'menu-label', text: t('powerUps') }));
    if (on) row.append(el('span', { class: 'menu-end' }, el('span', { class: 'count-pill', id: 'menu-features-count', text: String(on) })));
    return row;
  },
});
