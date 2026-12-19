import { held } from './state.js';
import { upload } from './attachments.js';
import { drawCard } from './card.js';

// Files dragged onto the open card, or pasted while it is open, are attached to it (#1375), split from card.js (#3703).
/** The open card's window `box` takes files dropped or pasted on it for `card`. */
export function takeFiles(box, card) {
  // Files dragged onto the open card are attached to it, and so is a file pasted while it is open (#1375); one its
  // description's editor took as an image (#1373) is that editor's alone.
  box.addEventListener('dragover', event => {
    if (event.defaultPrevented || ![...(event.dataTransfer?.types ?? [])].includes('Files')) return;
    event.preventDefault();
    if (!held.droppingOver) { held.droppingOver = true; drawCard(); }
  });
  box.addEventListener('dragleave', event => { if (held.droppingOver && !box.contains(event.relatedTarget)) { held.droppingOver = false; drawCard(); } });
  box.addEventListener('drop', event => {
    if (event.defaultPrevented || !event.dataTransfer?.files?.length) return;
    event.preventDefault();
    held.droppingOver = false;
    for (const file of event.dataTransfer.files) upload(card, file);
    drawCard();
  });
  box.addEventListener('paste', event => {
    const pasted = [...(event.clipboardData?.files ?? [])];
    if (event.defaultPrevented || !pasted.length) return;
    event.preventDefault();
    for (const file of pasted) upload(card, file);
  });
}
