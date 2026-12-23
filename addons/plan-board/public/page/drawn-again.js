import { held } from './state.js';

// The page loaded anew when what it was drawn for no longer holds (#4242): the person's role on the board changed, its
// Company editing did, or it was closed or reopened. It waits while something would be lost with the page: a change
// still being saved, or words the person is writing.
const lookEvery = 1000;
let asked = false;
// The fields the person has typed in on this page: one still shown with words in it may hold what is not saved yet.
const typed = new Set();
document.addEventListener('input', event => typed.add(event.target));
const written = () => Boolean(held.describing) || [...typed].some(field => {
  if (!field.isConnected) typed.delete(field);
  return field.isConnected && Boolean(field.value?.trim?.()) && field.getClientRects().length > 0;
});
export function drawAgain() {
  if (asked) return;
  asked = true;
  const look = () => { if (held.waiting > 0 || written()) setTimeout(look, lookEvery); else location.reload(); };
  look();
}
