import { useContext, useLayoutEffect, useRef, type MouseEvent } from 'react';
import type { NodeProps } from '@xyflow/react';
import { directionOf } from '@/lib/bidi';
import { agreementOf } from '@/lib/whiteboards/agreement.mjs';
import { summaryOf, type Level } from '@/lib/whiteboards/levels.mjs';
import { say } from '../../words';
import { Words } from '../field';
import { Icon } from '../line-icon';
import type { FlowNode } from '../store';
import { WorkMark } from '../work-mark';
import { PainterContext, useBoardMap, useMap } from '../use-map';

/** More letters of a summary than three lines take: the rest are not put in the page. */
const drawn = 300;

// A node of the mind map (#5050): its title, the marks of a note and a link, and the button that hides its branch and says how
// many nodes are in it. One with a level (#5239) is a card: its level over the title and its summary under it. It is what a
// pointer reads; the nested list beside the map (../tree.tsx) says the same to a screen reader, so all of it but the field being
// written in is out of the reading order.
export function Topic({ id, data, positionAbsoluteX, positionAbsoluteY }: NodeProps<FlowNode>) {
 const { node } = data; const { title = '', note, link, join, level } = node.thing.data as { title?: string, note?: string, link?: string, join?: string, level?: Level };
 const summary = level ? summaryOf(note).slice(0, drawn) : '';
 const state = useMap(view => agreementOf(node.thing, view.today)?.state);
 const map = useBoardMap(); const painter = useContext(PainterContext); const box = useRef<HTMLDivElement>(null); const down = useRef<Element | null>(null);
 const chosen = useMap(view => view.picked.has(id)); const editing = useMap(view => view.editing === id); const target = useMap(view => view.target === id); const dragged = useMap(view => view.dragging.has(id));
 // The canvas has just put the node where it ends: it is painted where it is on its way there.
 useLayoutEffect(() => { painter?.node(id, box.current); }, [painter, id, positionAbsoluteX, positionAbsoluteY]);
 // A browser gives a finger's tap on a small title to the button nearest it, but says where the finger was: only a press there is the mark's.
 const onIt = (event: MouseEvent) => !event.detail || event.currentTarget.contains(down.current);
 return <div ref={box} onPointerDownCapture={event => { down.current = document.elementFromPoint(event.clientX, event.clientY); }} className="wb-node" data-depth={Math.min(node.depth, 2)} data-side={node.side} data-color={node.color ?? undefined} data-chosen={chosen || undefined} data-target={target || undefined} data-dragged={dragged || undefined} data-editing={editing || undefined} data-level={level} data-state={state}>
  {level && <span className="wb-node__level" aria-hidden="true">{say(`level_${level}`)}</span>}
  {editing ? <Words id={id} title={title} empty={say(node.depth === 0 ? 'centralTopic' : 'untitledNode')} label={say('nodeWords')} most={500} />
   : <span className="wb-node__title" aria-hidden="true" dir={directionOf(title, 'ltr')} data-empty={!title || undefined}>{title || say(node.depth === 0 ? 'centralTopic' : 'untitledNode')}</span>}
  {(note || link) && !editing && <span className="wb-node__marks" aria-hidden="true">
   {note && <button type="button" className="wb-node__mark nodrag nopan" tabIndex={-1} title={note.slice(0, 300)} onClick={event => { if (map.get().tool || !onIt(event)) return; event.stopPropagation(); map.open(id); }} onDoubleClick={event => { if (onIt(event)) event.stopPropagation(); }}><Icon><path d="M5 6.5h14M5 11h14M5 15.5h9" /></Icon></button>}
   {link && <a className="wb-node__mark nodrag nopan" href={link} target="_blank" rel="noreferrer noopener" tabIndex={-1} title={link}><Icon><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1" /></Icon></a>}
  </span>}
  {state && <span className="wb-node__state" aria-hidden="true">{say(`state_${state}`)}</span>}
  {summary && <span className="wb-node__sum" aria-hidden="true" dir={directionOf(summary, 'ltr')}>{summary}</span>}
  {join && !editing && <WorkMark join={join} />}
  {node.depth > 0 && node.kids > 0 && <button type="button" className="wb-fold nodrag nopan" tabIndex={-1} aria-hidden="true" data-shut={node.hides > 0 || undefined} title={say(node.hides ? 'unfold' : 'fold')} onClick={event => { event.stopPropagation(); map.fold(id); }}><span>{node.hides || '−'}</span></button>}
 </div>;
}
