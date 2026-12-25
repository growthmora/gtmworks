import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useReactFlow } from '@xyflow/react';
import { useBoardMap, useMap } from './use-map';

type Point = { x: number, y: number };
const slack = 4;
/** A box drawn round several things (#5052): while its tool is in the hand, or Shift is held, a drag chooses what it touches, and a
 * press adds the thing under it to what is chosen, or takes it out. */
export function Marquee() {
 const map = useBoardMap(); const flow = useReactFlow(); const tool = useMap(view => view.tool?.is === 'select'); const editing = useMap(view => view.editing); const [shift, setShift] = useState(false);
 const from = useRef<Point & { tool: boolean } | null>(null); const [to, setTo] = useState<{ from: Point, to: Point, edge: { left: number, top: number } } | null>(null);
 useEffect(() => {
  const key = (event: KeyboardEvent) => setShift(event.key === 'Shift' ? event.type === 'keydown' : event.shiftKey); const none = () => setShift(false);
  window.addEventListener('keydown', key); window.addEventListener('keyup', key); window.addEventListener('blur', none);
  return () => { window.removeEventListener('keydown', key); window.removeEventListener('keyup', key); window.removeEventListener('blur', none); };
 }, []);
 if (!tool && !(shift && !editing) && !to) return null;
 const at = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY });
 const chosen = (one: Point, two: Point) => {
  const { nodes, shift: by, state } = map.get(); const a = flow.screenToFlowPosition(one); const b = flow.screenToFlowPosition(two);
  const left = Math.min(a.x, b.x) - by.x; const right = Math.max(a.x, b.x) - by.x; const top = Math.min(a.y, b.y) - by.y; const bottom = Math.max(a.y, b.y) - by.y;
  // A frame is chosen by a box round all of it, for a box inside it is round what lies there.
  return [...nodes.values()].filter(node => node.id !== state.board.root && !node.ends && (node.thing.kind === 'frame' ? node.x >= left && node.y >= top && node.x + node.w <= right && node.y + node.h <= bottom : node.x < right && node.x + node.w > left && node.y < bottom && node.y + node.h > top)).map(node => node.id);
 };
 // A finger that rested here opened the menu, which put the tool away: its lift chooses nothing.
 const end = (event: PointerEvent) => {
  const start = from.current; from.current = null; setTo(null); if (!start || start.tool && !tool) return; const last = at(event);
  if (Math.hypot(last.x - start.x, last.y - start.y) > slack) { map.pick([...event.shiftKey ? map.get().picked : [], ...chosen(start, last)]); if (tool) map.tool(null); }
  else { const under = chosen(start, start); const top = map.get().flow.filter(node => under.includes(node.id)).sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0))[0]; if (top) map.toggle(top.id); else map.choose(null); }
  map.focus();
 };
 return <div className="wb-marquee" onPointerDown={event => { if (event.button) return; event.currentTarget.setPointerCapture(event.pointerId); from.current = { ...at(event), tool }; setTo({ from: at(event), to: at(event), edge: event.currentTarget.getBoundingClientRect() }); }}
  onPointerMove={event => { if (from.current && !(from.current.tool && !tool)) setTo(now => now && { ...now, to: at(event) }); }} onPointerUp={end} onPointerCancel={() => { from.current = null; setTo(null); }}>
  {to && <i style={{ left: Math.min(to.from.x, to.to.x) - to.edge.left, top: Math.min(to.from.y, to.to.y) - to.edge.top, width: Math.abs(to.to.x - to.from.x), height: Math.abs(to.to.y - to.from.y) }} />}
 </div>;
}
