import { useContext, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import type { NodeProps } from '@xyflow/react';
import { directionOf } from '@/lib/bidi';
import { say } from '../../words';
import { Icon } from '../line-icon';
import type { FlowNode } from '../store';
import { PainterContext, useBoardMap, useMap } from '../use-map';

// A node of the mind map (#5050): its title, the marks of a note and a link, and the button that hides its branch and says how
// many nodes are in it. It is what a pointer reads; the nested list beside the map (../tree.tsx) says the same to a screen
// reader, so all of it but the field being written in is out of the reading order.
export function Topic({ id, data, positionAbsoluteX, positionAbsoluteY }: NodeProps<FlowNode>) {
 const { node } = data; const { title = '', note, link } = node.thing.data as { title?: string, note?: string, link?: string };
 const map = useBoardMap(); const painter = useContext(PainterContext); const box = useRef<HTMLDivElement>(null);
 const chosen = useMap(view => view.chosen === id); const editing = useMap(view => view.editing === id); const target = useMap(view => view.target === id); const dragged = useMap(view => view.dragging.has(id));
 // The canvas has just put the node where it ends: it is painted where it is on its way there.
 useLayoutEffect(() => { painter?.node(id, box.current); }, [painter, id, positionAbsoluteX, positionAbsoluteY]);
 return <div ref={box} className="wb-node" data-depth={Math.min(node.depth, 2)} data-side={node.side} data-color={node.color ?? undefined} data-chosen={chosen || undefined} data-target={target || undefined} data-dragged={dragged || undefined} data-editing={editing || undefined}>
  {editing ? <Words id={id} title={title} root={node.depth === 0} />
   : <span className="wb-node__title" aria-hidden="true" dir={directionOf(title, 'ltr')} data-empty={!title || undefined}>{title || say(node.depth === 0 ? 'centralTopic' : 'untitledNode')}</span>}
  {(note || link) && !editing && <span className="wb-node__marks" aria-hidden="true">
   {note && <span className="wb-node__mark" title={note.slice(0, 300)}><Icon><path d="M5 6.5h14M5 11h14M5 15.5h9" /></Icon></span>}
   {link && <a className="wb-node__mark nodrag nopan" href={link} target="_blank" rel="noreferrer noopener" tabIndex={-1} title={link}><Icon><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1" /></Icon></a>}
  </span>}
  {node.depth > 0 && node.kids > 0 && <button type="button" className="wb-fold nodrag nopan" tabIndex={-1} aria-hidden="true" data-shut={node.hides > 0 || undefined} title={say(node.hides ? 'unfold' : 'fold')} onClick={event => { event.stopPropagation(); map.fold(id); }}><span>{node.hides || '−'}</span></button>}
 </div>;
}

const settles = 500;
/** The field a node is written in: as wide as its words, saved a moment after a pause and when it is left. */
function Words({ id, title, root }: { id: string, title: string, root: boolean }) {
 const map = useBoardMap(); const field = useRef<HTMLTextAreaElement>(null); const [words, setWords] = useState(() => map.typesOver() ? '' : title);
 const was = useRef(title); const timer = useRef<number | undefined>(undefined); const latest = useRef(words); const touched = useRef(false);
 useLayoutEffect(() => { const box = field.current; if (!box) return; box.focus({ preventScroll: true }); box.setSelectionRange(box.value.length, box.value.length); }, []);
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
  if (event.key === 'Enter') { event.preventDefault(); if (!event.shiftKey) { leave(); map.focus(); } }
  else if (event.key === 'Tab' && !event.shiftKey) { event.preventDefault(); leave(); if (map.get().state.things.has(id)) map.addChild(id); else map.focus(); }
  else if (event.key === 'Escape') { event.preventDefault(); undoWriting(); leave(); map.focus(); }
 };
 const paste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
  const text = event.clipboardData.getData('text/plain'); if (!/\S\s*\n\s*\S/.test(text)) return;
  // A list pasted while a node is written in becomes its branch; one with a single top line in an empty node starts with it.
  event.preventDefault(); save(); map.paste(text, id);
 };
 const shown = words || say(root ? 'centralTopic' : 'untitledNode');
 return <span className="wb-node__title wb-write nodrag nopan" data-words={`${shown}\u200b`} dir={directionOf(words, 'ltr')}>
  <textarea ref={field} className="wb-write__field" rows={1} maxLength={500} dir={directionOf(words, 'ltr')} value={words} placeholder={say(root ? 'centralTopic' : 'untitledNode')} aria-label={say('nodeWords')} enterKeyHint="done" autoComplete="off"
   onChange={event => { const next = event.target.value.replace(/\n/g, ' '); setWords(next); latest.current = next; touched.current = true; window.clearTimeout(timer.current); timer.current = window.setTimeout(save, settles); }} onKeyDown={keys} onPaste={paste} onBlur={() => { if (document.hasFocus()) leave(); else save(); }} />
 </span>;
}
