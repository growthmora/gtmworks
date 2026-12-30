// The app's own keys pressed with the focus in a page drawn in a frame: Lead's dock (app/lead-dock.tsx), the Plan board
// (plan-frame.tsx) (#5205) and the page beside (app/beside.tsx, #5172). The page around the frame does not hear them, though its top bar shows them, so they are passed
// on to it before the page inside takes them: ⌘J (app/frame) and ⌘K (app/command-search), by the key's place as they are.
/**
 * Passes `codes` pressed with ⌘ or Ctrl alone in `view` on to this page, until `signal` is aborted. A dialog open over the
 * page inside keeps its keys. What had the focus there has it again when the frame does, unless something else there has taken it.
 */
export function passAppKeys(view:Window,codes:readonly string[],signal?:AbortSignal) {
 view.addEventListener('keydown',event=>{
  if(!codes.includes(event.code)||!(event.ctrlKey||event.metaKey)||event.altKey||event.shiftKey||event.isComposing||view.document.querySelector('dialog:modal')) return;
  event.preventDefault(); event.stopImmediatePropagation();
  const from=view.document.activeElement as HTMLElement|null;
  view.addEventListener('focus',()=>{ if(view.document.activeElement===view.document.body) from?.focus({preventScroll:true}); },{once:true,signal});
  document.dispatchEvent(new KeyboardEvent('keydown',event));
 },{capture:true,signal});
}
