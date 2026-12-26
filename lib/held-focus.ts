import { writtenIn } from './composer-focus';

/**
 * Keeps the keyboard in `box` when the control that has it goes by its own act: a button is off while its request is on
 * the way, an answer's box leaves with its question. The browser drops the focus on the page then, where no key of the
 * box's own is heard, Escape among them. `home` has it meanwhile, and the control has it back once it is on again, unless
 * the person has written in `home` by then, as in a chat's message box (#5254).
 * A press or a Tab that leaves the box is let go. Answers what stops it, after one last look: the box can leave with the
 * control, as a list does with its last row.
 */
export function holdFocus(box:HTMLElement,home:()=>HTMLElement|null|undefined) {
 let held:HTMLElement|null=null, stand:HTMLElement|null=null, due=false;
 const off=(control:HTMLElement)=>!control.isConnected||control.matches(':disabled');
 const took=(event:FocusEvent)=>{ if(event.target!==stand) { held=event.target as HTMLElement; stand=null; } };
 // Said of a control on its way out of the page too, while it is still in it: whether it stays is known once that is done.
 const left=(event:FocusEvent)=>{ const from=event.target as HTMLElement; queueMicrotask(()=>{ if(!off(from)&&(held===from||stand===from)) held=stand=null; }); };
 const wrote=(event:Event)=>{ if(event.target===stand) { held=stand; stand=null; } };
 // A letter counts though the field holds it back for now, as a chat's box does while its Stop is on the way (#5263).
 const letter=(event:KeyboardEvent)=>{ if(event.key.length===1&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&stand?.matches(writtenIn)) wrote(event); };
 const look=()=>{
  due=false;
  const now=document.activeElement;
  if(!held||now&&now!==document.body&&now!==held&&now!==stand) return;
  if(!off(held)) { if(now!==held) held.focus({preventScroll:true}); }
  else if(now!==stand||!stand) { stand=home()??null; stand?.focus({preventScroll:true}); }
 };
 // After what the act does with the focus itself, as a menu that gives it back to its button a turn later. One look for all that
 // changes meanwhile, as a reply does while it is written.
 const soon=()=>{ if(!held||due) return; due=true; requestAnimationFrame(()=>setTimeout(look)); };
 const seen=new MutationObserver(soon);
 box.addEventListener('focusin',took); box.addEventListener('focusout',left); box.addEventListener('input',wrote); box.addEventListener('keydown',letter);
 seen.observe(box,{childList:true,subtree:true,attributeFilter:['disabled']});
 return ()=>{ soon(); seen.disconnect(); box.removeEventListener('focusin',took); box.removeEventListener('focusout',left); box.removeEventListener('input',wrote); box.removeEventListener('keydown',letter); };
}
