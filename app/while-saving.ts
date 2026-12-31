import { useLayoutEffect, useRef } from 'react';

// A control pressed to save keeps the keyboard focus while its save runs (#3485, as a choice does since #588 and #720).
// The disabled attribute would take the focus to the page the moment it is set, and the next Tab would start again at the
// top: the control stays enabled and says it waits with aria-disabled, and its handler does nothing while it waits.
// data-saving gives it a disabled control's dimmed look in every Settings section (app/settings.css, #3518), apart from a
// control that is aria-disabled for good (a "Soon" button keeps its own look).
export const whileSaving=(pending:boolean)=>({'aria-disabled':pending||undefined,'data-saving':pending||undefined});

// Where a save's success takes its control away or leaves it with nothing to do, the focus goes to `to` (the field or the
// control drawn in its place, #3518), but only from where the save left it: the page, or inside one of `from` (the
// control or the form that saved, never a whole row whose other controls stay). A focus the person moved on meanwhile
// stays where they put it.
export function focusBack(to:HTMLElement|null|undefined,...from:(Element|null|undefined)[]) {
 const now=document.activeElement;
 if(to&&(!now||now===document.body||from.some(place=>!!place?.contains(now)))) to.focus();
}

// For a press whose control leaves the page at once or once its save ends (a form that closes, a button that goes, one
// drawn again later): the first draw in which `find` answers a control gives it the focus, under focusBack's rule.
export function useFocusNext() {
 const next=useRef<(()=>HTMLElement|null|undefined)|null>(null);
 useLayoutEffect(()=>{ const to=next.current?.(); if(to) { next.current=null; focusBack(to); } });
 return (find:()=>HTMLElement|null|undefined)=>{ next.current=find; };
}
