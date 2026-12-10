import { el, t } from './shared.js';
import { boardId, write } from './board.js';
import { draw } from './lists.js';
import { closed, drawBoardMenu, drawHead, morePanels, showPanel } from './board-menu.js';
import { isAdmin } from './who.js';
import { held } from './state.js';
import { featureWord, featureWords } from './activity-words.js';

/** When this area starts: its panel is in the board menu before the menu is first drawn (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels' };

// The board features panel (#1386, spec #1365 story 20), from the board menu: Custom Fields, Voting, Card aging, Calendar
// sync and the Map, each built into the board and turned on or off for it by its Admins; everyone else reads which are
// on. A feature that is off is offered nowhere on the board (each area asks `featureOn`). Nothing else can be added to a
// board: the panel lists these five and no catalogue.
// The same five, in the same order, as `boardFeatures` in ../../contract.mjs, which the page cannot import: change both.
export const features = ['customFields', 'voting', 'cardAging', 'calendarSync', 'map'];
/** Whether the board has a feature on. */
export const featureOn = feature => Boolean(held.board?.features?.[feature]);

/** A feature turned on or off by one of the board's Admins: drawn at once, put back when the store refuses it. */
async function turn(feature, on) {
  const before = held.board.features[feature], aging = held.board.settings.cardAging;
  // A style chosen in Settings while this write is on its way is newer than its answer (board-menu.js counts them).
  const styles = held.agingChoices ?? 0;
  held.board.features[feature] = on;
  if (feature === 'cardAging') held.board.settings.cardAging = on ? 'fade' : 'off';
  held.menuSaid = '';
  drawHead(); draw(); drawBoardMenu();
  const made = await write('PATCH', `boards/${boardId}/features`, { feature, on });
  if (!made) { held.board.features[feature] = before; held.board.settings.cardAging = aging; held.menuSaid = t('saveFailed'); }
  else {
    // Card aging comes back in the style the store kept for it, which may be another Admin's since this page read it.
    if (made.cardAging && (held.agingChoices ?? 0) === styles) held.board.settings.cardAging = made.cardAging;
    held.menuSaid = t(on ? 'featureTurnedOn' : 'featureTurnedOff', featureWord(feature));
  }
  drawHead(); draw(); drawBoardMenu();
  document.getElementById(`feature-${feature}`)?.focus();
}
function drawFeatures(body) {
  body.classList.add('board-features');
  const changes = isAdmin && !closed;
  if (!changes) body.append(el('p', { class: 'note', text: t(closed ? 'boardClosedSaid' : 'featuresAdminsOnly') }));
  body.append(el('ul', { class: 'features' }, features.map(feature => {
    const on = featureOn(feature);
    return el('li', { class: 'feature' },
      el('div', {}, el('strong', { id: `feature-${feature}-name`, text: featureWord(feature) }), el('p', { class: 'note', text: t(featureWords[feature][1]) })),
      el('button', { type: 'button', role: 'switch', class: 'check', id: `feature-${feature}`, 'aria-checked': String(on), 'aria-labelledby': `feature-${feature}-name`,
        disabled: !changes, text: t(on ? 'featureOn' : 'featureOff'), onclick: () => turn(feature, !on) }));
  })), el('p', { class: 'note', text: t('featuresBuiltIn') }));
}

/** The panel added to the board menu, before it is first drawn (start.js): this module is read deep in the page's imports. */
export const start = () => morePanels.push({
  name: 'features', title: 'boardFeatures', draw: drawFeatures, live: () => true,
  item: () => el('button', { type: 'button', id: 'menu-features', text: t('boardFeatures'), onclick: () => showPanel('features') }),
});
