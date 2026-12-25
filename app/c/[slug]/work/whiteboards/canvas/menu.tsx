import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useReactFlow, useViewport } from '@xyflow/react';
import { MoreMenuItems, pointBox, useMoreMenu, type Box, type Spot } from '@/app/more-menu';
import { menuPlace } from '@/lib/menu-place.mjs';
import { around } from '@/lib/whiteboards/loose.mjs';
import { say } from '../words';
import { offered, type Action } from './action';
import { emptyActions, nodeActions } from './actions';
import { Opened } from './bar';
import type { View } from './store';
import type { Point } from './store-loose';
import { useBoardMap, useMap } from './use-map';

// The right-click menu of an open whiteboard (#5148, ADR 0053): a second door to the acts of its bars, drawn from the same lists
// (./actions.ts) and opened by the app's one opener. On a thing it holds what the bar under the map shows for it, on one of
// several chosen what it shows for them all, and on the empty board what can be done at that point.

/** What a spot is: the things a menu there is about, none for the empty board; null where the board has no menu. */
function whatIs({ target, point, finger }: Spot, { picked, editing }: View): ReadonlySet<string> | null {
 // A key asks for it wherever the focus is, but on a link and in what a button opened.
 if (!point) return target.closest('a, [role="dialog"]') ? null : picked;
 // A finger on a corner pulls it.
 if (finger && target.closest('.wb-corner')) return null;
 // Under the box that is drawn round several.
 const part = target.closest('.wb-marquee') ? document.elementsFromPoint(point.x, point.y).find(one => !one.closest('.wb-marquee')) : target;
 if (!part?.closest('.wb-flow') || part.closest('.react-flow__panel')) return null;
 const id = part.closest<HTMLElement>('.react-flow__node')?.dataset.id ?? part.closest<SVGElement>('[data-arrow]')?.dataset.arrow;
 if (!id) return new Set();
 return id === editing ? null : picked.has(id) ? picked : new Set([id]);
}

export function Menu() {
 const map = useBoardMap(); const [at, setAt] = useState<Point>(); const [panel, setPanel] = useState<Action | null>(null); const what = useMap(view => view.menu); const boxOf = useBoxOf();
 /** Chooses what the menu is about and says where it opens; null leaves the browser's. */
 const spot = (asked: Spot): Box | null => {
  const view = map.get(); const ids = view.dragging.size ? null : whatIs(asked, view); if (!ids) return null;
  const then = { ...view, picked: ids, chosen: ids.size === 1 ? [...ids][0] : null };
  // Where nothing could be pressed there is no menu.
  if (!offered(ids.size ? nodeActions : emptyActions, then).flat().some(action => !action.off?.(then))) return null;
  setPanel(null); setAt(ids.size ? undefined : asked.point ? map.at(asked.point) : map.middle());
  map.menu(ids.size ? 'things' : 'board'); map.pick(ids);
  if (asked.point) return pointBox(asked.point.x, asked.point.y);
  if (ids.size) return boxOf(map.get());
  const home = asked.target.closest('.wb')!.getBoundingClientRect(); return pointBox(home.left + home.width / 2, home.top + home.height / 2);
 };
 const { open, box, pop, close, keys } = useMoreMenu({ area: '.wb', spot });
 useEffect(() => { if (open) return () => map.menu(null); }, [open, map]);
 const run = (action: Action) => {
  map.menu(null); if (action.Panel) { setPanel(action); return; }
  action.run?.(map, true, at); if (!map.get().editing) map.focus();
 };
 return <div ref={box} className="wb-menu">
  {open && what && <div ref={pop} className="menu more-menu__pop" role="menu" aria-label={say(what === 'things' ? 'thingMenu' : 'boardMenu')} onKeyDown={keys}><Items what={what} close={close} run={run} /></div>}
  {panel && <Beside action={panel} at={at} close={() => { setPanel(null); map.focus(); }} drop={() => setPanel(null)} />}
 </div>;
}

function Items({ what, close, run }: { what: 'things' | 'board', close: () => void, run: (action: Action) => void }) {
 const view = useMap(now => now); const { x, y, zoom } = useViewport(); const [from] = useState({ x, y, zoom });
 // The board moved from under it, or another person took away what it is about.
 const over = from.x !== x || from.y !== y || from.zoom !== zoom || what === 'things' && !view.picked.size;
 useEffect(() => { if (over) close(); }, [over, close]);
 return <MoreMenuItems close={close} items={offered(what === 'things' ? nodeActions : emptyActions, view).flatMap((group, index) => group.map((action, first) => ({
  key: action.key, icon: <>{action.icon(view)}</>, label: action.label(view, say), keys: action.keys, off: action.off?.(view), apart: index > 0 && first === 0, danger: action.key === 'remove', run: () => run(action) })))} />;
}

/** Where what is chosen is on the screen, or a point of the board. */
function useBoxOf() {
 const flow = useReactFlow();
 return useCallback(({ nodes, picked, shift }: View, at?: Point): Box => {
  const { x, y, w, h } = at ? { ...at, w: 0, h: 0 } : around([...picked].flatMap(id => nodes.get(id) ?? []));
  const from = flow.flowToScreenPosition({ x: x + shift.x, y: y + shift.y }); const to = flow.flowToScreenPosition({ x: x + w + shift.x, y: y + h + shift.y });
  return { left: from.x, top: from.y, right: to.x, bottom: to.y };
 }, [flow]);
}

/** The panel of an act chosen in the menu: the one its button opens, beside what it is about, and with it when the board moves. */
function Beside({ action, at, close, drop }: { action: Action, at?: Point, close: () => void, drop: () => void }) {
 const view = useMap(now => now); const boxOf = useBoxOf(); const { x, y, zoom } = useViewport(); const box = useRef<HTMLDivElement>(null);
 const gone = !at && !view.picked.size || !(action.shown?.(view) ?? view.state.board.edits) || (action.off?.(view) ?? false);
 useEffect(() => { if (gone) drop(); }, [gone, drop]);
 useLayoutEffect(() => { const panel = box.current; if (!panel) return; panel.setAttribute('popover', 'manual'); panel.showPopover(); }, []);
 useLayoutEffect(() => {
  const panel = box.current; if (!panel || gone) return;
  const place = () => {
   const edge = 8; const window = { width: innerWidth, height: innerHeight }; const inside = (value: number, most: number) => Math.max(edge, Math.min(value, most - edge)); const { left, right, top, bottom } = boxOf(view, at);
   panel.style.maxHeight = 'none'; const size = { width: panel.offsetWidth, height: panel.offsetHeight };
   const to = menuPlace({ left: inside(left, window.width), right: inside(right, window.width), top: inside(top, window.height), bottom: inside(bottom, window.height) }, size, window);
   Object.assign(panel.style, { top: `${to.top}px`, left: `${to.left}px`, maxHeight: `${to.height}px` });
  };
  // What is in it may grow as it is used.
  place(); const grows = new ResizeObserver(place); for (const part of panel.children) grows.observe(part); window.addEventListener('resize', place);
  return () => { grows.disconnect(); window.removeEventListener('resize', place); };
 }, [view, at, boxOf, x, y, zoom, gone]);
 useEffect(() => {
  const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Element)) drop(); };
  document.addEventListener('pointerdown', outside); return () => document.removeEventListener('pointerdown', outside);
 }, [drop]);
 return gone ? null : <Opened action={action} box={box} className="wb-panel wb-panel--here" at={at} close={close} leave={close} />;
}
