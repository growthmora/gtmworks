// Printing gtmworks's page with the Plan board's inside it (#5419). The frame is one box, which paper cuts at its edge.
// Ctrl/⌘P prints the page inside, as its own page prints: over as many sheets as it takes, no line cut. The browser's menu
// prints gtmworks's page: for that the frame is made as tall as the open card prints, and put back after, also when the
// person cancels. The other side of two pages open side by side is printed too, so there the keys stay the browser's.

/** Whether the page inside draws an open card: a card gone since its link was made draws none at its address, and a card closed
 * by the board itself (deleted elsewhere) leaves the address as it was. A Table cell's editor is no card. */
export const showsCard=(at:Window)=>Boolean(at.document.querySelector('.card-backdrop:not([hidden]) > .card-back:not(.cell-host)'));

/** An open card prints alone; with none open, the board prints as its own Print does (public/page/board-export.js). */
function boardFor(at:Window) {
 const {classList}=at.document.body;
 if(showsCard(at)||classList.contains('printing-board')) return ()=>{};
 classList.add('printing-board');
 return ()=>classList.remove('printing-board');
}

/** The frame made ready for the print of gtmworks's page. An open card is measured as it will print: its print rules in
 * force, at the width of a sheet, which the frame keeps. A board, or another page of the Plan board, is one sheet of it, as
 * the Kanban board is: whole, it would be dozens of sheets with lines cut between them (Ctrl/⌘P prints it whole). */
function ready(box:HTMLIFrameElement,at:Window) {
 const style=box.style.cssText, board=boardFor(at);
 box.style.width='186mm';
 let height='180mm';
 if(showsCard(at)) {
  const rules=[...at.document.styleSheets].flatMap(sheet=>[...sheet.cssRules]).filter(rule=>(rule as CSSMediaRule).media?.mediaText==='print') as CSSMediaRule[];
  box.style.height='0';
  for(const rule of rules) rule.media.mediaText='all';
  height=`${at.document.documentElement.scrollHeight}px`;
  for(const rule of rules) rule.media.mediaText='print';
 }
 box.style.height=height;
 return ()=>{ box.style.cssText=style; board(); };
}

/** Prints what `box` holds, from the keys and from the browser's menu, until what it returns is called. */
export function printsFrame(box:HTMLIFrameElement) {
 const stop=new AbortController(), {signal}=stop;
 let back:(()=>void)|undefined;
 const key=(event:KeyboardEvent)=>{
  const at=box.contentWindow;
  if(event.code!=='KeyP'||!(event.ctrlKey||event.metaKey)||event.altKey||event.shiftKey||!at||document.querySelector('dialog:modal, [data-beside="both"]')) return;
  event.preventDefault();
  at.addEventListener('afterprint',boardFor(at),{once:true});
  at.print();
 };
 const listen=()=>box.contentWindow?.addEventListener('keydown',key,{capture:true,signal});
 listen();
 box.addEventListener('load',listen,{signal});
 window.addEventListener('keydown',key,{signal});
 window.addEventListener('beforeprint',()=>{ back??=box.contentWindow?ready(box,box.contentWindow):undefined; },{signal});
 window.addEventListener('afterprint',()=>{ back?.(); back=undefined; },{signal});
 return ()=>{ stop.abort(); back?.(); };
}
