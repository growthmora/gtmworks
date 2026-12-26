import { useEffect, useRef, useState, type RefObject } from 'react';
import { useReactFlow, type Viewport } from '@xyflow/react';
import { dragToBox, type ThingDrag } from '@/app/beside-board';
import { carriedOf } from './carried-nodes';
import type { Painter } from './painter';
import type { BoardMap } from './store';

type Point = { clientX: number, clientY: number };
/** A node on its way to the message box beside the board (#5173). Held over the box it is over no node, and the board does not move under
 * it; let go there, or outside the board, it is back where it was, and so it is when Escape ends the drag. With no box beside, a drag is the board's own. */
export function useDragToBox({ map, paint, box, moving, start }: { map: BoardMap, paint: Painter, box: RefObject<HTMLElement | null>, moving: RefObject<boolean>, start: RefObject<{ x: number, y: number } | null> }) {
 const flow = useReactFlow(); const held = useRef<{ drag: ThingDrag, sight: Viewport } | null>(null); const ended = useRef(false); const [over, setOver] = useState(false);
 useEffect(() => {
  const stop = (event: KeyboardEvent) => {
   if (event.key !== 'Escape' || !moving.current || !start.current) return;
   event.preventDefault(); event.stopPropagation(); ended.current = true; start.current = null; map.dragOver(null); paint.drag({ x: 0, y: 0 });
   if (held.current) { held.current.drag.end(false); void flow.setViewport(held.current.sight); held.current = null; } setOver(false);
  };
  window.addEventListener('keydown', stop, true); return () => { window.removeEventListener('keydown', stop, true); held.current?.drag.end(false); held.current = null; };
 }, [map, paint, flow, moving, start]);
 return { over,
  begin() { ended.current = false; const drag = dragToBox(carriedOf(map.get())); held.current = drag && { drag, sight: flow.getViewport() }; },
  move(point?: Point) { const now = !!point && !!held.current?.drag.over({ x: point.clientX, y: point.clientY }); if (now !== over) setOver(now); return now; },
  /** Where the drag ended: on the board, in the message, or nowhere, which changes nothing. */
  end(point?: Point): 'board' | 'message' | 'nowhere' {
   const was = held.current; held.current = null; setOver(false); if (ended.current) return 'nowhere'; if (!was) return 'board';
   const frame = box.current?.getBoundingClientRect(); const out = !!point && !!frame && (point.clientX < frame.left || point.clientX > frame.right || point.clientY < frame.top || point.clientY > frame.bottom);
   // Saved first: the message names the node by its id, which the server reads.
   void map.flush(); const put = was.drag.end(true); if (put || out) void flow.setViewport(was.sight); return put ? 'message' : out ? 'nowhere' : 'board';
  } };
}
