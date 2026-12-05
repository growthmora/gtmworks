// Moving inside a long Conversation (#1480; design-reference-conversation/7-conversations-list.html, "The long
// Conversation"): which of the person's prompts is in view, when it is kept at the top, when the reader is away from the
// end, and how many messages landed below since they went. What the page measures goes in; what it draws comes out.

// A prompt is a message the person sent, by the id it is drawn with (`data-prompt` on its turn).
export type Prompt={id:number,body:string,file?:string,at:string};
type Drawn={id:number,author:string,body:string,created_at:string,kind?:string,files?:{name?:string}[]};

// The rail shows once the Conversation holds four prompts or more; a shorter one has none.
export const railFrom=4;
// "Scroll to bottom" shows once the reader is more than this far from the end.
const awayFrom=240;

export function promptsOf(messages:readonly Drawn[]):Prompt[] {
 return messages.filter(message=>message.author==='person').map(message=>({id:message.id,body:message.body,file:message.files?.[0]?.name,at:message.created_at}));
}

// A prompt's first line, for the rail's card, the kept line and the phone's sheet: its words, else its first file's name.
export function firstLine(prompt:Pick<Prompt,'body'|'file'>) {
 return prompt.body.split('\n').map(line=>line.trim()).find(Boolean)??prompt.file??'';
}

// Where the reader is, from the transcript's scroll and each prompt's box in the transcript's own coordinates (from its
// scrolled content's top). `head`: how far down the transcript the head covers it.
// - current: the last prompt whose top has passed a line a third of the way down; before the first, the first.
// - kept: the current prompt, while all of it has scrolled up under the head and its answer is still on screen (the
//   reader is not at the very end, where nothing is left to read under it).
// - away: further than `awayFrom` from the end.
export type Place={current:number|null,kept:number|null,away:boolean};
export function placeOf(prompts:readonly {id:number,top:number,bottom:number}[],view:{scrollTop:number,clientHeight:number,scrollHeight:number,head:number}):Place {
 const fromEnd=view.scrollHeight-view.scrollTop-view.clientHeight;
 const line=view.scrollTop+view.clientHeight/3;
 const at=prompts.findLast(prompt=>prompt.top<=line)??prompts[0];
 const current=at?.id??null;
 const kept=at&&at.bottom<view.scrollTop+view.head&&fromEnd>24?at.id:null;
 return {current,kept,away:fromEnd>awayFrom};
}

// A drawn message's key, the same across reads of one session.
export const keyOf=(message:Drawn)=>`${message.author}:${message.kind??''}:${message.id}`;

// The messages that landed below since the reader went away from the end (`seen`: the keys drawn then): those after the
// last one they had, so older pages read above never count, and none of the person's own.
export function newBelow(seen:ReadonlySet<string>,messages:readonly Drawn[]) {
 const last=messages.findLastIndex(message=>seen.has(keyOf(message)));
 // Nothing they had is drawn any more (another Conversation's read): nothing is new below it.
 if(last<0) return 0;
 return messages.slice(last+1).filter(message=>message.author!=='person'&&!seen.has(keyOf(message))).length;
}
