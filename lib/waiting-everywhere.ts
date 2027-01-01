import type { supabase } from './supabase';
import { approvalQueue, type WaitingItem } from './approval-queue';
import { chatPlace } from './board-columns.mjs';
import { readCompanyCards } from './company-board.mjs';
import { i18n } from './i18n.mjs';
import { mustRead } from './read-failed';
import { settingsHref } from './settings-sections.mjs';

/** One thing that waits on a person: who asks ('' when nobody is named), one line of what, since when, and its address on this install. */
type WaitingThing={key:string,who:string,what:string,since:string,address:string};
/** What waits in one Company. `count` is null when some of it could not be read: `unread` names the part, the Tasks (whose keys start `task:`) or the other rows, and `things` is what could be. */
type CompanyWaiting={company:string,name:string,count:number|null,unread:('rows'|'tasks')[],things:WaitingThing[]};

const cardsWithin=12_000;
type Database=Awaited<ReturnType<typeof supabase>>;
type Cards=Awaited<ReturnType<typeof readCompanyCards>>;

/** A row opens where the Inbox opens it: a chat, Providers for an Agent with no key, else the Inbox itself. */
const rowAddress=(slug:string,item:WaitingItem)=>item.kind==='agent_key'?`${settingsHref(slug,'models')}#md-providers`:chatPlace(slug,item)??`/c/${slug}/approvals`;

async function companyWaiting(db:Database,{id,slug,name}:{id:string,slug:string,name:string},person:string):Promise<CompanyWaiting> {
 const {t}=i18n();
 // An Engine that hangs holds back no other Company's answer.
 let timer:ReturnType<typeof setTimeout>|undefined;
 const late=new Promise<null>(done=>{ timer=setTimeout(()=>done(null),cardsWithin); });
 const [rows,cards]=await Promise.all([approvalQueue(db,id,person).catch(()=>({items:[] as WaitingItem[],available:false})),
  Promise.race([readCompanyCards(db,{company:id,me:person}).catch(():null=>null),late]).finally(()=>clearTimeout(timer)) as Promise<Cards|null>]);
 const mine=cards?.state==='found'?cards.cards.filter(card=>card.waits?.mine):[];
 const things=[
  ...rows.items.map(item=>({key:`${item.kind}:${item.id}`,who:item.kind==='agent_key'?item.title:item.asked_by,what:item.kind==='agent_key'?t('waitingAgentKeyReason'):item.title,since:item.created_at,address:rowAddress(slug,item)})),
  // A Task opens over the Inbox, and its day is the one the Inbox orders it by: the day it was made.
  ...mine.map(card=>({key:`task:${card.board?.slug??''}:${card.id}`,who:card.agent?.name??'',what:card.title,since:new Date((card.createdAt??0)*1000).toISOString(),
   address:`/c/${slug}/approvals?card=${encodeURIComponent(card.id)}${card.board?`&board=${encodeURIComponent(card.board.slug)}`:''}`})),
 ];
 // A Company with no Engine has no Task, as the Inbox reads it (app/api/board/every).
 const unread:CompanyWaiting['unread']=[...rows.available?[]:['rows' as const],...cards?.state==='found'||cards?.state==='noEngine'?[]:['tasks' as const]];
 return {company:slug,name,count:unread.length?null:things.length,unread,things};
}

/**
 * What waits on a person in each of their Companies, for the Desktop program (#5797): the Inbox's own list, which is the rows
 * of lib/approval-queue.ts and the Tasks of every board that wait on them (app/board-read.ts useWaitingCards). Throws when
 * their Companies could not be read.
 */
export async function waitingEverywhere(db:Database,person:string):Promise<CompanyWaiting[]> {
 const companies=mustRead(await db.from('companies').select('id,slug,name').order('name'),'companies')??[];
 return Promise.all(companies.map(company=>companyWaiting(db,company,person)));
}
