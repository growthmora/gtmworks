import { el, t } from './shared.js';
import { icon } from '../auto-icons.mjs';
import { ruleOverviewVideo } from '../rule-video.mjs';

/** The overview's address, from where this install says its guides are. */
const address = () => ruleOverviewVideo(document.getElementById('board')?.dataset.docs);

// The overview of rules (#2595, spec #2350; the Automation guide since #3704): the picture and its caption on a view with no rules yet, a link that
// opens the guide in a new tab, and the note that says so (read by a screen reader as the link's description). The
// editor's link is the same one.
let noted = 0;
/** The overview's picture, caption and note, drawn beside the examples of a view with no rules. */
export function drawVideo() {
  const note = `rule-video-note-${noted++}`;
  return el('div', { class: 'au-video' },
    el('a', { class: 'au-video-play', href: address() ?? undefined, target: '_blank', rel: 'noopener noreferrer', 'aria-describedby': note, 'aria-label': t('ruleVideoWatch') },
      el('span', { class: 'cap', text: t('ruleVideoCaption') }), el('span', { class: 'play' }, icon('play', 24))),
    el('span', { id: note, class: 'au-video-note', text: t('ruleVideoNote') }));
}
/** The editor's link to the same video. */
export const watchLink = () => el('a', { class: 'link-btn au-watch', href: address() ?? undefined, target: '_blank', rel: 'noopener noreferrer', title: t('ruleVideoNote') }, icon('video'), el('span', { text: t('ruleVideoWatch') }));
