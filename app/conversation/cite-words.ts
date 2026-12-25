// The words of an Agent's reply as they are drawn, for a cite (#5034): what a selection holds of one reply, and where a quote
// stands in it. A block's own head (its name and its Copy) is no part of what the Agent wrote, nor is a button in it.
import { citedWords, lettersBefore, quotedIn, type Cite } from '@/lib/cites.mjs';
import { matchSpan } from '@/lib/command-search.mjs';

export type Selected=Omit<Cite,'comment'>;
// Another Agent's message to this one (#1031) is drawn as a reply is, and is none of this Agent's own.
const replySelector='li[data-author="agent"][data-reply]:not([data-kind="fromAgent"]) .bubble--agent';
const notWords='.mdblock__h,button,script,style';

/** The reply `node` is inside, or null. */
const bubbleOf=(node:Node|null)=>(node instanceof Element?node:node?.parentElement??null)?.closest<HTMLElement>(replySelector)??null;

function drawnText(bubble:HTMLElement) {
 const walker=document.createTreeWalker(bubble,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{acceptNode:node=>
  node instanceof Element?(node.matches(notWords)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_SKIP):NodeFilter.FILTER_ACCEPT});
 const nodes:{node:Text,from:number}[]=[]; let text='';
 while(walker.nextNode()) { const node=walker.currentNode as Text; nodes.push({node,from:text.length}); text+=node.data; }
 return {text,nodes};
}

// What the browser copies for a range, with its own breaks between lines and cells, less a block's own head, which is out of
// the selection only while it is read here (./cites.css): copying by hand takes it as ever.
function wordsOf(bubble:HTMLElement,selection:Selection,range:Range,whole:Range) {
 bubble.dataset.citing='';
 try { return selectedWords(selection,range,whole); } finally { delete bubble.dataset.citing; }
}
function selectedWords(selection:Selection,range:Range,whole:Range) {
 if(range===whole) return selection.toString();
 const {anchorNode,anchorOffset,focusNode,focusOffset}=selection;
 if(!anchorNode||!focusNode) return '';
 selection.setBaseAndExtent(range.startContainer,range.startOffset,range.endContainer,range.endOffset);
 const words=selection.toString();
 selection.setBaseAndExtent(anchorNode,anchorOffset,focusNode,focusOffset);
 return words;
}

/** The words selected in one reply of `chat`, and the part of the selection that holds them. Null for a selection in a
 * person's message, in more than one message, or outside the replies. A selection that only ends past its reply, as a triple press on a
 * reply's last paragraph does, is that reply's. */
export function selectedIn(chat:HTMLElement,selection:Selection|null):{cite:Selected,range:Range}|null {
 if(!selection||selection.isCollapsed||!selection.rangeCount) return null;
 const whole=selection.getRangeAt(0);
 const from=bubbleOf(whole.startContainer), to=bubbleOf(whole.endContainer);
 const bubble=from??to;
 if(!bubble||!chat.contains(bubble)) return null;
 let range=whole;
 if(from!==to) {
  // Any part of another message counts, its files, cards and Steps too.
  if([...chat.querySelectorAll('li.msg')].some(other=>!other.contains(bubble)&&holdsWords(whole,other))) return null;
  range=whole.cloneRange();
  if(!from) range.setStart(bubble,0);
  if(!to) range.setEnd(bubble,bubble.childNodes.length);
 }
 const quote=citedWords(wordsOf(bubble,selection,range,whole));
 const reply=Number(bubble.closest<HTMLElement>('[data-reply]')?.dataset.reply);
 if(!quote||!Number.isSafeInteger(reply)||reply<0) return null;
 let at=0;
 for(const {node} of drawnText(bubble).nodes) {
  const start=range.comparePoint(node,0)>=0?0:node===range.startContainer?range.startOffset:node.length;
  at+=lettersBefore(node.data,start);
  if(start<node.length) break;
 }
 return {cite:{reply,at,quote},range};
}
function holdsWords(range:Range,element:Element) {
 if(!range.intersectsNode(element)) return false;
 const inside=document.createRange(); inside.selectNodeContents(element);
 if(range.compareBoundaryPoints(Range.START_TO_START,inside)>0) inside.setStart(range.startContainer,range.startOffset);
 if(range.compareBoundaryPoints(Range.END_TO_END,inside)<0) inside.setEnd(range.endContainer,range.endOffset);
 return !!inside.toString().trim();
}

/** Where a cite's words stand in its reply as it is drawn now, a range for each piece of its text so a block's head between
 * them is none of them, or null when it no longer says them. */
export function citedRanges(bubble:HTMLElement,cite:Selected) {
 const drawn=drawnText(bubble); const found=quotedIn(drawn.text,cite);
 return found&&rangesOf(drawn,found);
}
const rangesOf=({nodes}:ReturnType<typeof drawnText>,found:{start:number,end:number})=>nodes.flatMap(({node,from})=>{
  const start=Math.max(0,found.start-from), end=Math.min(node.length,found.end-from);
  if(start>=end||!node.data.slice(start,end).trim()) return [];
  const range=document.createRange(); range.setStart(node,start); range.setEnd(node,end);
  return [range];
 });
/** Where each word a person searched for (#5082) first stands in a message as it is drawn, the first in the message first; none
 * for a word it does not say. */
export function typedRanges(bubble:HTMLElement,typed:string) {
 const drawn=drawnText(bubble);
 return typed.split(/\s+/).flatMap(word=>{ const span=matchSpan(drawn.text,word); return span?[{start:span[0],end:span[1]}]:[]; })
  .sort((one,other)=>one.start-other.start).flatMap(found=>rangesOf(drawn,found));
}
/** The words of a person's message or an Agent's, by its number; the message's row for one of files alone, which draws no words. */
export const messageBubble=(chat:HTMLElement,id:number)=>{ const row=chat.querySelector<HTMLElement>(`li:is([data-prompt="${id}"],[data-reply="${id}"])`); return row?.querySelector<HTMLElement>(':is(.bubble--user,.bubble--agent)')??row; };
export const replyBubble=(chat:HTMLElement,reply:number)=>chat.querySelector<HTMLElement>(`li[data-author="agent"][data-reply="${reply}"] .bubble--agent`);
