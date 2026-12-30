import { expect, type Page } from '@playwright/test';
import { motionEnded } from './settled';

// The layout walk (#3701), the rules of the layout design's NOTES.md, Rounds 6, 8 and 10 (design-reference-layout): each
// state of the shell is measured for
// - overlaps: two text runs of different elements that both show and cross by more than 2px each way. Each run is cut to
//   the part its clipping ancestors and the window show, and a run that an opaque box drawn over it hides is not shown
//   (a menu over the page is one layer over another, not an overlap);
// - out: a control or a line of the shell cut by the visible edge of a clipping ancestor or of the window. Only an
//   ancestor whose own CSS makes it scroll on that axis excuses it (a person scrolls to it);
// - ellipsis: a control's own words cut with "…" when neither its name nor its title holds the full words; a
//   Conversation's row shows its whole title and its Agent's whole name in its card, or in its sheet on a phone (#4435,
//   tests/sidebar-acts.spec.ts);
// - small: on a phone, a control of the shell a finger reaches by less than 44 × 44px, its invisible ::before band included;
// - sideways: the page itself scrolls sideways, or the app's page scrolls at all: only its parts do, and a label placed
//   outside them once let a finger push the whole app up over an empty screen, or a part on past its own end (#4138);
// and the walk counts the console's errors apart (consoleErrors).
// The shell's own parts are measured; a page's content is measured only for text the shell draws over (overlaps).
export type Layout={overlaps:string[],out:string[],ellipsis:string[],small:string[],sideways:string[]};

// The parts that are the shell's own: the rail, the top bar, the context panel (the drawer on a phone), the tab bar, the
// page's head, Lead's dock, and what opens from them (menus, the search box, the drawer's scrim). Settings opens over the
// page from the rail, but what it draws is its own (the Agents and Settings ticket, #3707): the walk measures the shell
// around it. A list that opens from a box (the composer's "/" commands, #3706) is measured and scrolled like a menu.
export const shellParts='.shell-rail, .shell-top, #sidebar, .shell-tabbar, .chat-tabs, .frame-head, .lead-dock, [role="menu"], [role="listbox"], [role="dialog"], dialog[open], .scrim';
export const notShell='.sov';

// It uses nothing outside its own body: Playwright sends its source to the page.
export function measureLayout({phone,parts,beyond,only}:{phone:boolean,parts:string,beyond:string,only?:string}):Layout {
 const name=(node:Element)=>{
  const own=(node.getAttribute('aria-label')||node.textContent||'').replace(/\s+/g,' ').trim().slice(0,40);
  const id=node.id?`#${node.id}`:typeof node.className==='string'&&node.className.trim()?`.${node.className.trim().split(/\s+/)[0]}`:'';
  return `${node.tagName.toLowerCase()}${id} "${own}"`;
 };
 const shown=(node:Element)=>node.checkVisibility({opacityProperty:true,visibilityProperty:true});
 // Text a screen reader alone reads (a 1px box with its clip) is no line a person sees.
 // A box of display: contents draws none of its own.
 const hiddenText=(node:Element)=>{ for(let at:Element|null=node;at;at=at.parentElement){ if(getComputedStyle(at).display==='contents') continue; const box=at.getBoundingClientRect(); if(box.width<=1||box.height<=1) return true; } return false; };
 const contains=(style:CSSStyleDeclaration)=>style.position!=='static'||style.transform!=='none'||style.perspective!=='none'
  ||style.filter!=='none'||/transform|perspective|filter/.test(style.willChange)||/paint|layout|strict|content/.test(style.contain);
 // The clipping ancestors of a node, as the browser clips it: nothing above a fixed box clips it, and an absolute box is
 // clipped only by its containing block and what lies above that (tests/tap-overlaps.ts).
 const clippers=(node:Element)=>{
  const list:{node:Element,style:CSSStyleDeclaration}[]=[];
  let position=getComputedStyle(node).position;
  for(let parent=node.parentElement;parent&&position!=='fixed';parent=parent.parentElement){
   const style=getComputedStyle(parent);
   const clips=position!=='absolute'||contains(style);
   if(clips&&(style.overflowX!=='visible'||style.overflowY!=='visible')) list.push({node:parent,style});
   if(clips||position!=='absolute') position=style.position==='absolute'||style.position==='fixed'?style.position:'static';
  }
  return list;
 };
 // A DOMRect's sides are getters, which a spread does not copy.
 const cut=(box:{left:number,top:number,right:number,bottom:number},node:Element)=>{
  const out={left:box.left,top:box.top,right:box.right,bottom:box.bottom};
  for(const {node:clip,style} of clippers(node)){
   const edge=clip.getBoundingClientRect();
   if(style.overflowX!=='visible'){ out.left=Math.max(out.left,edge.left); out.right=Math.min(out.right,edge.right); }
   if(style.overflowY!=='visible'){ out.top=Math.max(out.top,edge.top); out.bottom=Math.min(out.bottom,edge.bottom); }
  }
  out.left=Math.max(out.left,0); out.top=Math.max(out.top,0); out.right=Math.min(out.right,innerWidth); out.bottom=Math.min(out.bottom,innerHeight);
  return out;
 };
 const inShell=(node:Element)=>!!node.closest(parts)&&!node.closest(beyond)&&(!only||!!node.closest(only));
 const opaque=(node:Element)=>{ const style=getComputedStyle(node); const alpha=style.backgroundColor.match(/rgba?\(([^)]+)\)/)?.[1].split(',')[3];
  return style.backgroundImage!=='none'||(style.backgroundColor!=='transparent'&&(alpha===undefined||Number(alpha)>=0.99)); };
 // Whether a run of text shows at a point: no opaque box that is not its own ancestor is drawn over it there.
 const seen=(node:Element,x:number,y:number)=>{
  for(const top of document.elementsFromPoint(x,y)){
   if(top===node||top.contains(node)) return true;
   if(!node.contains(top)&&opaque(top)) return false;
  }
  return true;
 };

 // Every run of text on the page, by line, with the element that holds it.
 const runs:{node:Element,box:{left:number,top:number,right:number,bottom:number}}[]=[];
 const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
 for(let text=walker.nextNode();text;text=walker.nextNode()){
  const node=text.parentElement;
  if(!node||!text.textContent?.trim()||/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(node.tagName)||!shown(node)||hiddenText(node)) continue;
  // A line its own box cuts with "…" is the ellipsis count's, not out.
  if(getComputedStyle(node).textOverflow==='ellipsis') continue;
  const range=document.createRange(); range.selectNodeContents(text);
  for(const rect of range.getClientRects()){ if(rect.width<1||rect.height<1) continue;
   const box=cut({left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom},node);
   if(box.right>box.left&&box.bottom>box.top) runs.push({node,box:{left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom}}); }
 }
 const overlaps:string[]=[];
 for(let i=0;i<runs.length;i++) for(let j=i+1;j<runs.length;j++){
  const a=runs[i],b=runs[j];
  if(a.node===b.node||(!inShell(a.node)&&!inShell(b.node))) continue;
  const ca=cut(a.box,a.node),cb=cut(b.box,b.node);
  const w=Math.min(ca.right,cb.right)-Math.max(ca.left,cb.left),h=Math.min(ca.bottom,cb.bottom)-Math.max(ca.top,cb.top);
  if(w<=2||h<=2) continue;
  const x=Math.max(ca.left,cb.left)+w/2,y=Math.max(ca.top,cb.top)+h/2;
  if(seen(a.node,x,y)&&seen(b.node,x,y)) overlaps.push(`${name(a.node)} / ${name(b.node)}`);
 }

 const controls=[...document.querySelectorAll('a[href],button,input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="menuitem"],[role="menuitemradio"],[role="tab"],[role="option"],[role="switch"],[role="checkbox"],[role="radio"],[role="link"]')]
  .filter(node=>inShell(node)&&shown(node)&&!hiddenText(node));
 const out:string[]=[];
 // Lines are runs of the shell's text; a control is its own box.
 const measured=[...controls.map(node=>({node,box:node.getBoundingClientRect()})),...runs.filter(run=>inShell(run.node)).map(run=>({node:run.node,box:run.box}))];
 for(const {node,box} of measured){
  let cutBy='';
  // An ancestor that scrolls on an axis excuses that axis from there up: a person scrolls to what it holds. A box wholly
  // outside a clipping ancestor that does not scroll is not shown at all (a folded part); only a box its edge cuts is out.
  let hidden=false,excusedX=false,excusedY=false;
  for(const {node:clip,style} of clippers(node)){
   const edge=clip.getBoundingClientRect();
   const clipsX=style.overflowX!=='visible'&&!excusedX,clipsY=style.overflowY!=='visible'&&!excusedY;
   const sideways=style.overflowX==='auto'||style.overflowX==='scroll',down=style.overflowY==='auto'||style.overflowY==='scroll';
   const outside=(clipsX&&!sideways&&(box.right<=edge.left||box.left>=edge.right))||(clipsY&&!down&&(box.bottom<=edge.top||box.top>=edge.bottom));
   if(outside){ hidden=true; break; }
   if(clipsX&&!sideways&&(box.left<edge.left-1||box.right>edge.right+1)) cutBy=`sideways by ${name(clip)}`;
   if(clipsY&&!down&&(box.top<edge.top-1||box.bottom>edge.bottom+1)) cutBy=`down by ${name(clip)}`;
   if(cutBy) break;
   excusedX||=sideways; excusedY||=down;
  }
  if(hidden) continue;
  const fixed=getComputedStyle(node).position==='fixed'||!!node.closest('.shell-rail,.shell-top,.shell-tabbar,.lead-dock');
  if(!cutBy&&!excusedX&&(box.left<-1||box.right>innerWidth+1)) cutBy='by the window, sideways';
  if(!cutBy&&!excusedY&&fixed&&(box.top<-1||box.bottom>innerHeight+1)) cutBy='by the window';
  if(cutBy) out.push(`${name(node)} cut ${cutBy}`);
 }

 const ellipsis:string[]=[];
 for(const node of document.querySelectorAll('*')){
  if(!inShell(node)||!shown(node)||getComputedStyle(node).textOverflow!=='ellipsis'||node.scrollWidth<=node.clientWidth+1) continue;
  const control=node.closest('a[href],button,[role="button"],[role="menuitem"],[role="tab"],[role="option"],[role="link"]');
  if(!control||node.matches('.thread-row > a.thread-item > .thread-item__txt > .od-truncate, .thread-row > a.thread-item .thread-item__who')) continue;
  const words=(node.textContent||'').replace(/\s+/g,' ').trim();
  const held=[control.getAttribute('aria-label'),control.getAttribute('title'),node.getAttribute('title')].some(full=>full&&full.includes(words));
  if(!held) ellipsis.push(name(control));
 }

 const small:string[]=[];
 if(phone) for(const node of controls){
  if(node.matches('input[type="radio"],input[type="checkbox"]')&&node.closest('label')) continue;
  // Its own size: a target a scrolling list shows in part is whole once scrolled to, and one an edge cuts is out.
  const own=node.getBoundingClientRect(),box=cut(own,node);
  // What a finger reaches: the box, or the invisible band a positioned control draws around itself with an absolute
  // ::before (the house pattern for a control kept at the reference's size, app/settings.css), whichever is larger.
  const before=getComputedStyle(node,'::before'),inset=(side:'top'|'right'|'bottom'|'left')=>Number.parseFloat(before[side])||0;
  const banded=getComputedStyle(node).position!=='static'&&before.content!=='none'&&before.position==='absolute'&&before.width!=='auto';
  const w=Math.max(own.width,banded?own.width-inset('left')-inset('right'):0),h=Math.max(own.height,banded?own.height-inset('top')-inset('bottom'):0);
  if(box.right>box.left&&box.bottom>box.top&&(w<43.5||h<43.5)) small.push(`${name(node)} ${Math.round(w)}×${Math.round(h)}`);
 }

 const page=document.scrollingElement||document.documentElement;
 const sideways=page.scrollWidth>innerWidth+1?[`the page is ${page.scrollWidth}px wide in a ${innerWidth}px window`]:[];
 if(document.querySelector('.gw.app-layout')&&page.scrollHeight>innerHeight+1) sideways.push(`the page is ${page.scrollHeight}px tall in a ${innerHeight}px window`);
 // A part of the page that scrolls on past what it shows, over an empty screen.
 for(const part of document.querySelectorAll('.gw .app-content, .gw .app-content *')){
  if(!/auto|scroll/.test(getComputedStyle(part).overflowY)||part.clientHeight<150||part.scrollHeight<=part.clientHeight+1) continue;
  const top=part.getBoundingClientRect().top-part.scrollTop;
  const clipped=(node:Element)=>{ for(let up=node.parentElement;up&&up!==part;up=up.parentElement) if(getComputedStyle(up).overflowY!=='visible') return true; return false; };
  const end=Math.max(0,...[...part.querySelectorAll('*')].filter(node=>{ const box=node.getBoundingClientRect(); return box.width>2&&box.height>2&&!clipped(node); }).map(node=>node.getBoundingClientRect().bottom-top));
  if(part.scrollHeight-end>100) sideways.push(`${name(part)} scrolls ${Math.round(part.scrollHeight-end)}px past its end`);
 }
 const once=(list:string[])=>[...new Set(list)];
 return {overlaps:once(overlaps),out:once(out),ellipsis:once(ellipsis),small:once(small),sideways};
}

/** What a walk found wrong: the state of the screen it was in, and the fault as `faultsIn` words it. */
export type Fault={state:string,fault:string};
export const counts=['overlaps','out','ellipsis','small','sideways'] as const;
/** Each fault of a measured layout, its count and its element in one line. */
export const faultsIn=(layout:Layout)=>counts.flatMap(count=>layout[count].map(found=>`${count}: ${found}`));

/** Fails with what is wrong and where, in the first line: the fault, its element, and the first screen that showed it. The
 * line names no Role and no width, so the tests one fault breaks fail with one line and open one ticket
 * (scripts/full-suite-tickets.mjs, #4182); who met it, and every other fault with its screens, are in the lines below. */
export function expectNoFaults(found:Fault[],who:string) {
 if(!found.length) return;
 const screens=new Map<string,Set<string>>();
 for(const {state,fault} of found) screens.set(fault,(screens.get(fault)??new Set()).add(state));
 const lines=[...screens].sort(([a],[b])=>a.localeCompare(b)).map(([fault,states])=>{ const [first,...more]=states; return {line:`${fault}, on ${first}`,more}; });
 throw new Error([lines[0].line,`${who}: ${lines.length} ${lines.length===1?'fault':'faults'}`,...lines.flatMap(({line,more},index)=>[...(index?[line]:[]),...(more.length?[`  and on ${more.join(', ')}`]:[])])].join('\n'));
}

// The console's errors and the page's uncaught ones, from the moment it is called.
export function consoleErrors(page:Page) {
 const errors:string[]=[];
 page.on('console',message=>{ if(message.type()==='error') errors.push(message.text()); });
 page.on('pageerror',error=>errors.push(error.message));
 return errors;
}

// A state is measured once nothing it shows is still being read, and its motion has settled: every animation and transition
// that ends has ended (a busy mark loops). A part that is read after the page is drawn holds `aria-busy` until its answer is
// in, and its controls come with the answer: measured before, a fault among them was met only when the machine was slow
// enough for the answer to land first (#4182).
export async function settled(page:Page) {
 await expect.poll(()=>page.evaluate(()=>[...document.querySelectorAll('[aria-busy="true"]')].filter(node=>node.checkVisibility()).map(node=>`${node.tagName.toLowerCase()}${node.id?`#${node.id}`:''} ${node.className} "${(node.getAttribute('aria-label')||node.textContent||'').replace(/\s+/g,' ').trim().slice(0,60)}"`)),
  {message:`what ${new URL(page.url()).pathname} is still reading`,timeout:20000}).toEqual([]);
 await motionEnded(page.locator('html'),'the page',{subtree:true,timeout:5000});
}

// `parts`: the scroll frames to walk; the shell's own by default, and a page's ticket adds its own parts to them (the
// Kanban board's, #3705). `only` (optional) limits what is measured while every scroll frame in `parts` still moves.
export async function measure(page:Page,parts=shellParts,beyond=notShell,only?:string) {
 await settled(page);
 const phone=(page.viewportSize()?.width??1440)<768;
 return page.evaluate(measureLayout,{phone,parts,beyond,only});
}

// Each scrolling part measured at every screenful, as a person scrolls it; then put back. Down by default; `sideways`
// also walks each part that scrolls sideways (a board's columns), a screenful at a time.
export async function measureScrolled(page:Page,{parts=shellParts,sideways=false,beyond=notShell,only}:{parts?:string,sideways?:boolean,beyond?:string,only?:string}={}) {
 const counts=[await measure(page,parts,beyond,only)];
 // Every scrolling part moves a screenful at a time, all together, and the walk measures at each stop until every one is
 // at its end: every scroll position a person can see, not only the first and the last.
 for(const axis of sideways?['y','x'] as const:['y'] as const) for(let step=1;step<50;step++) {
  const moved=await page.evaluate(({parts,step,axis})=>{
   const list=[...document.querySelectorAll(parts)].flatMap(root=>[root,...root.querySelectorAll('*')]).filter(node=>{ const style=getComputedStyle(node);
    return axis==='y'?/auto|scroll/.test(style.overflowY)&&node.scrollHeight>node.clientHeight+1:/auto|scroll/.test(style.overflowX)&&node.scrollWidth>node.clientWidth+1; });
   let moved=false;
   for(const node of list) {
    if(axis==='y') { const to=Math.min(step*node.clientHeight,node.scrollHeight-node.clientHeight); if(Math.abs(node.scrollTop-to)>1) { node.scrollTop=to; moved=true; } }
    else { const to=Math.min(step*node.clientWidth,node.scrollWidth-node.clientWidth); if(Math.abs(node.scrollLeft-to)>1) { node.scrollLeft=to; moved=true; } }
   }
   return moved;
  },{parts,step,axis});
  if(!moved) break;
  counts.push(await measure(page,parts,beyond,only));
 }
 if(counts.length>1) await page.evaluate(parts=>{ for(const node of document.querySelectorAll(parts)) for(const inner of [node,...node.querySelectorAll('*')]) { inner.scrollTop=0; inner.scrollLeft=0; } },parts);
 return {overlaps:counts.flatMap(one=>one.overlaps),out:counts.flatMap(one=>one.out),ellipsis:counts.flatMap(one=>one.ellipsis),small:counts.flatMap(one=>one.small),sideways:counts.flatMap(one=>one.sideways)};
}

// One of each fault the walk counts, put into the shell's own parts (the rail, or the tab bar on a phone) as a broken
// layout would put it there: the walk's red first. It uses nothing outside its own body.
export function plantFaults() {
 const root=document.querySelector(innerWidth<768?'.shell-tabbar':'.shell-rail')!;
 const put=(tag:string,words:string,css:Record<string,string>)=>{ const node=document.createElement(tag); node.textContent=words;
  for(const [key,value] of Object.entries({position:'fixed','z-index':'99',margin:'0',padding:'0','min-width':'0','min-height':'0',...css})) node.style.setProperty(key,value,'important');
  node.dataset.planted=''; root.append(node); };
 // Two lines of words over each other.
 put('span','Planted line one',{left:'80px',top:'300px'});
 put('span','Planted line two',{left:'84px',top:'303px'});
 // A control the window's edge cuts.
 put('button','Planted past the edge',{left:`${innerWidth-20}px`,top:'360px',width:'160px',height:'48px'});
 // A control whose words are cut with "…" and named nowhere else.
 put('button','Planted words cut short',{left:'80px',top:'420px',width:'60px',height:'48px',overflow:'hidden','white-space':'nowrap','text-overflow':'ellipsis'});
 // A target a finger can hardly press.
 put('button','Planted',{left:'80px',top:'480px',width:'20px',height:'20px',overflow:'hidden'});
 // The page scrolls sideways.
 const wide=document.createElement('div'); wide.dataset.planted=''; wide.style.cssText=`width:${innerWidth+300}px;height:1px`; document.body.append(wide);
 // The app's page scrolls as a whole: a label placed on the document, below the window.
 const low=document.createElement('div'); low.dataset.planted=''; low.style.cssText=`position:absolute;top:${innerHeight+600}px;width:1px;height:1px`; document.body.append(low);
 // And its region scrolls on past what it shows.
 const past=low.cloneNode() as HTMLElement; document.querySelector('.gw .app-content')!.append(past);
 console.error('A planted console error');
}
