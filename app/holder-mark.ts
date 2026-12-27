// What a holder (the frame, a chat, the board) is told by a part standing deep in it, said as an attribute on the holder
// itself for the stylesheet to read: a `:has()` that looks through a whole holder restyles the page at every letter typed
// and every word of a reply (#5407). Counted, so one part leaving does not take another's mark. React renders none of
// these names, so it never wipes them.
const counts=new WeakMap<Element,Map<string,number>>();

/** Marks the closest `holder` of `from` with `name`, and answers with what takes the mark off: a layout effect returns it. */
export function markHolder(from:Element|null|undefined,holder:string,name:`data-${string}`) {
 const element=from?.closest(holder);
 if(!element) return undefined;
 const names=counts.get(element)??new Map<string,number>();
 counts.set(element,names.set(name,(names.get(name)??0)+1));
 element.setAttribute(name,'');
 return ()=>{ const left=names.get(name)!-1; names.set(name,left); if(!left) element.removeAttribute(name); };
}
