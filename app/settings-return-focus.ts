// The element a page focuses once it is drawn, kept in sessionStorage across a move inside Settings (an Agent's page back
// to the Agents list, a Skill's page back to Learning): written right before the move, and taken once by the page that
// owns it. Kept apart from the Settings page's own client code so the parts that write it carry only these few lines.
const returnKey='gw-return-focus';
export function returnFocusTo(id:string|null) { try { if(id) sessionStorage.setItem(returnKey,id); else sessionStorage.removeItem(returnKey); } catch { /* storage off: the focus stays where the page puts it */ } }
// The stored id, taken once, when the page owns it; another page's id is left for that page.
export function takeReturnFocus(owns:(id:string)=>boolean) {
 try { const id=sessionStorage.getItem(returnKey); if(id==null||!owns(id)) return null; sessionStorage.removeItem(returnKey); return id; } catch { return null; }
}
