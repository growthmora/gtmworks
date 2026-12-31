// What a person is writing on a Plan card and has not saved, kept in their own browser as gtmworks keeps an unsent message
// (lib/unsent-draft.ts): a phone that takes a call, or needs the room, throws the page away and asks nobody, and a
// description or a comment half written went with it. Nothing of it reaches the Add-on or another device. The entry names
// the person it is for: somebody else signing in on the same browser finds none of it, and it is emptied as their page
// opens. With storage blocked nothing is kept and nothing breaks.
const entry = 'plan-board-unsent', most = 50;
const person = document.body.dataset.person ?? '';
function all() {
  try {
    const kept = JSON.parse(localStorage.getItem(entry) || 'null');
    if (!kept) return {};
    if (person && kept.person === person && kept.words && typeof kept.words === 'object') return kept.words;
    if (person) localStorage.removeItem(entry);
  } catch { /* none is kept */ }
  return {};
}
all();
/** What was kept for a place (`description:<card>`, `comment:<card>`), or null. @param {string} place */
export const keptWords = place => { const words = all()[place]; return typeof words?.text === 'string' ? words : null; };
/** Every place kept whose name begins so, with what is kept there. @param {string} start @returns {[string,any][]} */
export const keptUnder = start => Object.entries(all()).filter(([place, words]) => place.startsWith(start) && typeof words?.text === 'string');
/** Keeps what is written in a place, or lets it go: saved, left, or nothing written. @param {string} place @param {{text:string}|null} words */
export function keepWords(place, words) {
  if (!person) return;
  const kept = all();
  if (!words && !(place in kept)) return;
  // Last written, last in the entry: past the most it holds, the places written in longest ago go.
  delete kept[place];
  if (words) kept[place] = words;
  try { localStorage.setItem(entry, JSON.stringify({ person, words: Object.fromEntries(Object.entries(kept).slice(-most)) })); } catch { /* not kept */ }
}
