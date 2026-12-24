import type { BoardCard } from './company-board.mjs';

// What a person hears of the Tasks they made (#4908; Hermes Desktop's completion-notify.ts): one finished, one blocked, one
// the Engine stopped after failing. It is read from the boards the page already follows, whose every read marks the reader's
// own Tasks (`made`), so nothing is asked or kept on the server. A Run the Engine starts again by itself leaves its Task
// Ready and is not news.
//
// Each browser keeps where every such Task stood at the last read, by the server's time of that read, under one lock for
// every tab: the first tab whose read finds one moved on tells it, and the others, or the same tab after a reconnect, find
// it told. The first read of a browser is where it starts from, and says nothing.
export type News={id:string,title:string,board?:string,what:'done'|'blocked'|'failed'};
type Kept={at:number,stood:Record<string,News['what']>};

const keyOf=(company:string,person:string)=>`gtmworks.tasknews.${company}.${person}`;
const ownKey='gtmworks.tasknews.own';
const ownFor=60000;
const kept=(key:string):unknown=>{ try { return JSON.parse(localStorage.getItem(key)??'null'); } catch { return null; } };
const keep=(key:string,value:object)=>{ try { localStorage.setItem(key,JSON.stringify(value)); return true; } catch { return false; } };

/** Where a Task stands that a person would want to hear of, or null while it goes on by itself. */
export const newsOf=(card:Pick<BoardCard,'column'|'symbol'>):News['what']|null=>card.column==='done'?'done':card.symbol?.kind==='failed'?'failed'
 :card.column==='blocked'||card.column==='triage'&&card.symbol?.kind==='question'?'blocked':null;

/** A person's own move of Tasks to Done or Blocked is no news to them: said before it is asked, for the minute it takes. */
export function movedByHand(cards:string[],to:unknown) {
 if(to!=='done'&&to!=='blocked') return;
 const now=Date.now(); const own=kept(ownKey) as Record<string,number>|null;
 keep(ownKey,Object.fromEntries([...Object.entries(own??{}).filter(([,at])=>now-at<ownFor),...cards.map(id=>[`${id} ${to}`,now])]));
}

function read(company:string,person:string,at:number,cards:BoardCard[]):{news:News[],told:()=>boolean} {
 const key=keyOf(company,person); const before=kept(key) as Kept|null;
 if(before&&at<=before.at) return {news:[],told:()=>true};
 const own=kept(ownKey) as Record<string,number>|null;
 const stood:Kept['stood']={}; const news:News[]=[];
 for(const card of cards) {
  const what=card.made?newsOf(card):null; if(!what) continue;
  stood[card.id]=what;
  // One finished before the last read was put back on the board, from the archive.
  if(!before||before.stood[card.id]===what||what==='done'&&card.completedAt!=null&&card.completedAt*1000<before.at-ownFor||Date.now()-(own?.[`${card.id} ${what}`]??0)<ownFor) continue;
  news.push({id:card.id,title:card.title,board:card.board?.slug,what});
 }
 return {news,told:()=>keep(key,{at,stood})};
}

/**
 * The news of one read, taken once for every tab of this browser. `at` is the server's time of the read, and `how` says how
 * this tab can tell it, or null when it cannot, which leaves the news for the read of a tab that can.
 */
export async function takeNews<How>(company:string,person:string,at:number,cards:BoardCard[],how:()=>Promise<How|null>):Promise<{news:News[],how:How}|null> {
 const taken=async()=>{
  const {news,told}=read(company,person,at,cards);
  if(!news.length) { told(); return null; }
  const by=await how();
  // A browser that keeps nothing would say the same thing at every read, so it is told nothing.
  return by!==null&&told()?{news,how:by}:null;
 };
 return typeof navigator.locks?.request==='function'?await navigator.locks.request(keyOf(company,person),taken):await taken();
}
