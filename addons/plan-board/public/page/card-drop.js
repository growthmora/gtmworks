import { held } from './state.js';
import { uploadAll } from './attachments.js';
import { drawCard } from './card.js';
import { pictureOfWords } from '../pasted-words.mjs';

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
    uploadAll(card, event.dataTransfer.files);
    drawCard();
  });
  box.addEventListener('paste', event => {
    const pasted = [...(event.clipboardData?.files ?? [])];
    if (event.defaultPrevented || !pasted.length || pictureOfWords(event.clipboardData)) return;
    event.preventDefault();
    uploadAll(card, pasted);
  });
}
