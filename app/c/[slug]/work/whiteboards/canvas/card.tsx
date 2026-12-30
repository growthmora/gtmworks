import { useContext, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useReactFlow, type NodeProps } from '@xyflow/react';
import { say, type Say } from '../words';
import { Words } from './field';
import type { FlowNode } from './store';
import { PainterContext, useBoardMap, useMap } from './use-map';

// What every kind of thing placed anywhere shares (#5052): where it is painted, whether it is chosen, its corners, and words that
// shrink to fit it down to a size that is still read.
const sizes = [18, 16, 14, 12];
const waiting = new Set<HTMLElement>();
/** The largest of the sizes a box's words fit in, written on the box itself so that nothing is drawn twice. The boxes of one drawing
 * are measured together, before it is painted: one at a time, each would have the browser lay the whole page out again. */
function fit(box: HTMLElement | null) {
 if (!box) return; if (!waiting.size) queueMicrotask(fitAll); waiting.add(box);
}
function fitAll() {
 let left = [...waiting].filter(box => box.isConnected); waiting.clear(); for (const box of left) { box.classList.remove('nowheel'); delete box.dataset.over; }
 for (const size of sizes) {
  for (const box of left) box.style.fontSize = `${size}px`;
  left = left.filter(box => box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1); if (!left.length) return;
 }
 for (const box of left) { box.dataset.over = ''; box.classList.add('nowheel'); }
}

export function Card({ of, className, empty, fits = false, lines = true, most = 5000, height = true, children, more }: { of: NodeProps<FlowNode>, className: string, empty: string, fits?: boolean, lines?: boolean, most?: number, height?: boolean, children?: ReactNode, more?: Record<string, string | undefined> }) {
 const { id, data: { node }, positionAbsoluteX, positionAbsoluteY } = of; const title = String(node.thing.data.title ?? ''); const painter = useContext(PainterContext); const box = useRef<HTMLDivElement>(null); const inner = useRef<HTMLDivElement>(null);
 const chosen = useMap(view => view.picked.has(id)); const alone = useMap(view => view.chosen === id && view.state.board.edits); const editing = useMap(view => view.editing === id); const dragged = useMap(view => view.dragging.has(id));
 useLayoutEffect(() => { painter?.node(id, box.current); }, [painter, id, positionAbsoluteX, positionAbsoluteY, node.w, node.h]);
 useLayoutEffect(() => { if (fits) fit(inner.current); }, [fits, title, node.w, node.h, editing]);
 const [again] = useState(() => () => { if (fits) fit(inner.current); });
 return <div ref={box} className={`wb-card ${className}`} data-color={node.color ?? undefined} data-chosen={chosen || undefined} data-dragged={dragged || undefined} data-editing={editing || undefined} style={{ width: node.w, ...height ? { height: node.h } : {} }} {...more}>
  {children}
  <div ref={inner} className="wb-card__words">{editing ? <Words id={id} title={title} empty={empty} label={say('thingWords')} most={most} lines={lines} className="wb-card__text" onWords={again} />
   : <span className="wb-card__text" aria-hidden="true" data-empty={!title || undefined}>{title || (alone ? empty : '')}</span>}</div>
  {alone && !editing && <Corners id={id} keeps={node.thing.kind === 'image'} wide={!height} />}
 </div>;
}

const corners = [{ x: 0, y: 0, said: 'cornerTopLeft' }, { x: 1, y: 0, said: 'cornerTopRight' }, { x: 0, y: 1, said: 'cornerBottomLeft' }, { x: 1, y: 1, said: 'cornerBottomRight' }] as const satisfies readonly { x: 0 | 1, y: 0 | 1, said: Parameters<Say>[0] }[];
/** Its four corners, each pulled by a pointer or a finger; an image keeps its shape. The keyboard does it with Shift and an arrow. */
function Corners({ id, keeps, wide }: { id: string, keeps: boolean, wide: boolean }) {
 const map = useBoardMap(); const flow = useReactFlow(); const from = useRef<{ x: number, y: number, box: { x: number, y: number, w: number, h: number } } | null>(null);
 const pulled = (event: PointerEvent, corner: { x: 0 | 1, y: 0 | 1 }) => {
  const start = from.current; if (!start) return null; const zoom = flow.getZoom(); const { box } = start; const dx = (event.clientX - start.x) / zoom * (corner.x ? 1 : -1); const dy = (event.clientY - start.y) / zoom * (corner.y ? 1 : -1);
  let w = Math.max(40, box.w + dx); let h = Math.max(32, box.h + dy); if (keeps) { const by = Math.max(w / box.w, h / box.h); w = box.w * by; h = box.h * by; } if (wide) h = box.h;
  return { x: corner.x ? box.x : box.x + box.w - w, y: corner.y || wide ? box.y : box.y + box.h - h, w, h };
 };
 return <>{corners.map(corner => <span key={corner.said} className="wb-corner nodrag nopan" data-x={corner.x} data-y={corner.y} data-corner={corner.said} title={say(corner.said)} aria-hidden="true"
  onPointerDown={event => { if (event.button || event.ctrlKey) return; const node = map.get().nodes.get(id); if (!node) return; event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); from.current = { x: event.clientX, y: event.clientY, box: { x: node.x, y: node.y, w: node.w, h: node.h } }; }}
  onPointerMove={event => { const box = pulled(event, corner); if (box) map.resize(id, box, false); }}
  onPointerUp={event => { const box = pulled(event, corner); from.current = null; if (box) map.resize(id, box, true); }} onPointerCancel={() => { const node = map.get().nodes.get(id); if (from.current && node) map.resize(id, from.current.box, true); from.current = null; }} onClick={event => event.stopPropagation()} />)}</>;
}
