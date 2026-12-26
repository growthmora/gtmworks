import { useLayoutEffect, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent } from 'react';
import { directionOf } from '@/lib/bidi';
import { pastedWords } from '@/addons/plan-board/public/pasted-words.mjs';
import { useBoardMap } from './use-map';

const settles = 500;
type Field = { id: string, title: string, empty: string, label: string, most: number, className?: string, style?: CSSProperties, onWords?: (words: string) => void };
/** The field a thing on the board is written in: as large as its words, saved a moment after a pause and when it is left. In a node
 * and a title Enter ends the writing, and Escape takes it back; where words have `lines` (#5052), Enter is a new line and
 * Escape ends the writing. */
export function Words({ id, title, empty, label, most, lines = false, className = 'wb-node__title', style, onWords }: Field & { lines?: boolean }) {
 const map = useBoardMap(); const field = useRef<HTMLTextAreaElement>(null); const [words, setWords] = useState(() => map.typesOver() ? '' : title);
 const was = useRef(title); const timer = useRef<number | undefined>(undefined); const latest = useRef(words); const touched = useRef(false);
 useLayoutEffect(() => { const box = field.current; if (!box) return; box.focus({ preventScroll: true }); box.setSelectionRange(box.value.length, box.value.length); }, []);
 useLayoutEffect(() => { onWords?.(words); }, [words, onWords]);
 // Another person who writes in the same node does not take the words from under this one: the last saved stays.
 const wrote = useRef<string | null>(null);
 const save = () => { window.clearTimeout(timer.current); if (!touched.current) return; touched.current = false; map.write(id, latest.current.trim()); wrote.current = map.get().state.things.get(id)?.data.title ?? ''; };
 const [last] = useState(() => save);
 // The words are saved as the field goes, however it goes: with the page, or with another page opened over it.
 useLayoutEffect(() => { const done = map.writes(last); return () => { last(); done(); }; }, [map, last]);
 /** The words as they were, but where another person has written since. */
 const undoWriting = () => { touched.current = false; if (wrote.current !== null && (map.get().state.things.get(id)?.data.title ?? '') === wrote.current) map.write(id, was.current); };
 const leave = () => { save(); map.finish(id); };
 const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
  event.stopPropagation(); if (event.nativeEvent.isComposing) return;
  if (event.key === 'Enter' && (!lines || event.ctrlKey || event.metaKey)) { event.preventDefault(); if (!event.shiftKey) { leave(); map.focus(); } }
  else if (event.key === 'Tab' && !event.shiftKey) { event.preventDefault(); const child = map.get().nodes.get(id)?.depth !== -1; leave(); if (child && map.get().state.things.has(id)) map.addChild(id); else map.focus(); }
  else if (event.key === 'Escape') { event.preventDefault(); if (!lines) undoWriting(); leave(); map.focus(); }
 };
 const paste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
  const text = event.clipboardData.getData('text/plain'); if (lines || map.get().nodes.get(id)?.depth === -1 || !/\S\s*\n\s*\S/.test(text)) return;
  // A list pasted while a node is written in becomes its branch; one with a single top line in an empty node starts with it.
  event.preventDefault(); save(); map.paste(pastedWords(event.clipboardData, 'outline'), id);
 };
 return <span className={`${className} wb-write nodrag nopan`} data-words={`${words || empty}\u200b`} data-lines={lines || undefined} dir={lines ? undefined : directionOf(words, 'ltr')} style={style}>
  <textarea ref={field} className="wb-write__field" rows={1} maxLength={most} dir={lines ? undefined : directionOf(words, 'ltr')} value={words} placeholder={empty} aria-label={label} enterKeyHint={lines ? undefined : 'done'} autoComplete="off"
   onChange={event => { const next = lines ? event.target.value : event.target.value.replace(/\n/g, ' '); setWords(next); latest.current = next; touched.current = true; window.clearTimeout(timer.current); timer.current = window.setTimeout(save, settles); }} onKeyDown={keys} onPaste={paste} onBlur={() => { if (document.hasFocus()) leave(); else save(); }} />
 </span>;
}
