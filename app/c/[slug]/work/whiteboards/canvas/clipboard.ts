import type { ClipboardEvent } from 'react';
import { clipRead, type Clip } from '@/lib/whiteboards/loose.mjs';
import { firstLook, inTree } from '@/lib/whiteboards/kinds.mjs';
import { joinAt } from '@/lib/whiteboards/joins.mjs';
import { pastedWords } from '@/addons/plan-board/public/pasted-words.mjs';
import { putClip, putImages } from './images';
import type { BoardMap } from './store';

// What is copied from a board and pasted on one (#5052): the things themselves for another board of the Company, and their words
// for anywhere else.
const type = 'application/x-gtmworks-whiteboard';
/** The same for the right-click menu, whose Paste the browser gives no clipboard: kept while the page is open, from board to board. */
let last: Clip | null = null; export const lastCopied = () => last;

/** @returns whether anything was copied */
export function copyEvent(map: BoardMap, event: ClipboardEvent) {
 const clip = map.copy(); if (!clip) return false; last = clip;
 event.preventDefault(); event.clipboardData.setData(type, JSON.stringify(clip)); event.clipboardData.setData('text/plain', clip.things.flatMap(thing => thing.data.title ? [String(thing.data.title)] : []).join('\n'));
 return true;
}
export function pasteEvent(map: BoardMap, event: ClipboardEvent) {
 const { state, chosen } = map.get(); if (!state.board.edits) return; const data = event.clipboardData;
 const files = [...data.files].filter(file => file.type.startsWith('image/')); const clip = clipRead(data.getData(type)); const text = data.getData('text/plain');
 const done = () => event.preventDefault(); const on = chosen ? state.things.get(chosen) : undefined;
 if (clip) { done(); void putClip(map, clip, clip.whiteboard === state.board.id ? undefined : map.here()); return; }
 if (files.length) { done(); void putImages(map, files); return; }
 if (!text.trim()) return;
 // The address of a Task or a Plan card on a node joins the two (#5053).
 const work = on && inTree(on) && on.id !== state.board.root ? joinAt(text, { origin: location.origin, slug: location.pathname.split('/')[2] ?? '' }) : null;
 if (work && on) { done(); map.joinWork(on.id, work); return; }
 if (on && inTree(on)) { if (map.paste(pastedWords(data, 'outline'))) done(); return; }
 const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean); done();
 if (lines.length > 1) map.offerLines(lines.slice(0, 200)); else map.put('note', map.here(), { ...firstLook('note'), title: lines[0] });
}
