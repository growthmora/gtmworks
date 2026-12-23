// Where the reader is in the Conversation's transcript while the messages before the oldest are read: the first turn
// still in view and how far its top sits from the transcript's top, so the page drawn above, or anything drawn at the
// end, leaves that turn where it is. `oldest`: the oldest message drawn when the read began; the page has landed once
// it is another. `sizes`: the transcript's scroll height and client height, read once for the page's own work (#4308).
export type Held={turn:Element|null,gap:number,oldest?:number};
export type Sizes={scrollHeight:number,clientHeight:number};
export function toEnd(view:HTMLElement,asked:{current:{top:number,client:number}|null},sizes:Sizes) {
 const before=view.scrollTop;
 view.scrollTop=sizes.scrollHeight;
 if(view.scrollTop!==before) asked.current={top:view.scrollTop,client:sizes.clientHeight};
}
export function placeIn(view:HTMLElement,oldest?:number):Held {
 const top=view.getBoundingClientRect().top;
 const turn=[...view.querySelectorAll('.turns > li')].find(each=>each.getBoundingClientRect().bottom>top)??null;
 return {turn,gap:turn?turn.getBoundingClientRect().top-top:0,oldest};
}
