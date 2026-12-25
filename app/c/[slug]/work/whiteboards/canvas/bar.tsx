import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { say } from '../words';
import type { Action } from './action';
import type { Point } from './store-loose';
import { useBoardMap, useMap } from './use-map';

/** A bar of the whiteboard: its actions in their order, each a button, one of them open at a time (./actions.ts). */
export function Bar({ actions, label, className }: { actions: Action[][], label: string, className: string }) {
 const [open, setOpen] = useState<string | null>(null); const bar = useRef<HTMLDivElement>(null);
 useEffect(() => {
  if (!open) return;
  const outside = (event: PointerEvent) => { if (!bar.current?.contains(event.target as Element)) setOpen(null); };
  document.addEventListener('pointerdown', outside); return () => document.removeEventListener('pointerdown', outside);
 }, [open]);
 return <div ref={bar} className={`wb-bar ${className}`} role="toolbar" aria-label={label}>{actions.flat().map(action => <Button key={action.key} action={action} open={open === action.key} setOpen={on => setOpen(on ? action.key : null)} />)}</div>;
}

function Button({ action, open, setOpen }: { action: Action, open: boolean, setOpen: (open: boolean) => void }) {
 const map = useBoardMap(); const view = useMap(now => now); const panel = useId(); const button = useRef<HTMLButtonElement>(null);
 const { Panel } = action; const off = action.off?.(view) ?? false; const showing = open && !off;
 if (!(action.shown?.(view) ?? view.state.board.edits)) return null;
 const label = action.label(view, say);
 // A panel that closes, and an act that wrote nowhere, give the keyboard back to the map.
 const close = () => { setOpen(false); map.focus(); };
 return <div className="wb-act" data-roomy={action.roomy?.(view) || undefined}>
  <button ref={button} type="button" className="wb-btn" data-act={action.key} data-words={action.words || undefined} aria-label={label} title={action.keys ? say('withKey', label, action.keys) : label} aria-pressed={action.pressed?.(view)} aria-disabled={off || undefined} aria-expanded={Panel ? showing : undefined} aria-controls={Panel && showing ? panel : undefined}
   onClick={event => { if (off) return; if (Panel) setOpen(!open); else { setOpen(false); action.run?.(map, event.detail === 0); if (!map.get().editing) map.focus(); } }}>{action.icon(view)}{action.words && <span className="wb-btn__words">{label}</span>}</button>
  {Panel && showing && <Opened action={action} id={panel} close={close} leave={() => { setOpen(false); button.current?.focus(); }} />}
 </div>;
}

/** What an action opens, the same from its button and from the right-click menu (./menu.tsx): the keyboard goes to its first field,
 * and Escape leaves it. */
export function Opened({ action, id, box, className = 'wb-panel', at, close, leave }: { action: Action, id?: string, box?: RefObject<HTMLDivElement | null>, className?: string, at?: Point, close: () => void, leave: () => void }) {
 const map = useBoardMap(); const view = useMap(now => now); const own = useRef<HTMLDivElement>(null); const inside = box ?? own; const { Panel } = action;
 useEffect(() => { inside.current?.querySelector<HTMLElement>('textarea,input,select,button:not([disabled]),a')?.focus(); }, [inside]);
 return Panel && <div ref={inside} id={id} className={className} role="dialog" aria-label={action.label(view, say)} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); leave(); } }}><Panel key={view.chosen} map={map} close={close} at={at} /></div>;
}
