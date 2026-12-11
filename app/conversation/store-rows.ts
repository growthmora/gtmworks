import type { ConversationRecord } from '@/lib/conversation-frame';
import { isAsked } from '@/lib/conversations';

// The rows rules of the Conversation store (ADR 0055): how a page the Engine read joins the rows already drawn. Pure: a
// page and the rows in, the rows out. The store (conversation-store.ts) says which answer may take part, by its read's
// number.
export type Messages=ConversationRecord['messages'];
export type Page={messages:Messages,nextOffset:number,hasMore:boolean};
type Card=NonNullable<Messages[number]['cards']>[number];

// A question a stopped Turn's row draws closed (#1330) is read from the whole Turn, the page before included, so a person
// who scrolls back to the row that asked it (#2373), or whose newest read brings the stop after they did, has the question
// twice: that row's card and the stopped row's, which carry the one id (lib/conversation-messages.ts). The stopped row
// keeps it, where the stop closes it; the row that asked it keeps the words the Agent wrote beside it, and goes when it
// has none.
const questionId=(card:Card)=>card.kind==='reply'?card.card.id:null;
export function oneQuestionEach(messages:Messages):Messages {
 const stopped=new Set(messages.flatMap(message=>message.stopped?(message.cards??[]).flatMap(card=>questionId(card)??[]):[]));
 const closedBelow=(card:Card)=>{ const id=questionId(card); return id!==null&&stopped.has(id); };
 if(!messages.some(message=>isAsked(message)&&message.cards?.some(closedBelow))) return messages;
 return messages.flatMap(message=>{
  if(!isAsked(message)||!message.cards?.some(closedBelow)) return [message];
  const {cards,...rest}=message;
  const open=cards.filter(card=>!closedBelow(card));
  return open.length?[{...rest,cards:open}]:message.body||message.files?.length||message.missed?.length?[rest]:[];
 });
}

const onlyPage=({messages,nextOffset,hasMore}:Page):Page=>({messages,nextOffset,hasMore});

// Whether an answer from a read older than the newest page drawn holds something the page lacks, or holds it differently
// (a message the page lacks, one the page has and the answer no longer does after an /undo). Only the newest page is
// compared, past the older pages a scroll kept.
export function holdsNewer(current:Page|null,read:Page|'none'):boolean {
 if(read==='none') return !!current?.messages.length;
 const from=current?current.messages.findIndex(drawn=>read.messages.some(message=>message.id===drawn.id)):-1;
 const drawn=from>=0?current!.messages.slice(from):current?.messages??[];
 return drawn.some(message=>{
  const fresh=read.messages.find(each=>each.id===message.id);
  return !fresh||JSON.stringify(fresh)!==JSON.stringify(message);
 })||read.messages.some(message=>!drawn.some(each=>each.id===message.id));
}

// The newest page joined to the rows drawn. `cut`: the session lost rows to /undo, so the page is its whole history now.
// 'wait': a person scrolling back asked for the page before the one drawn (#875), and that read answers from the window it
// was asked for, so a newest page that cannot be joined to it must not take the window while the read is out, or the page
// drawn before them is one they never saw and the page before theirs is still missing (#2208).
export function joinNewest(current:Page|null,read:Page,cut:boolean,olderOut:boolean):Page|'wait' {
 // More than a page can arrive while the tab is away: with nothing in common the newest page replaces what was drawn, so
 // the history stays contiguous instead of leaving a gap behind. A page that draws nothing keeps what is there.
 const fresh=new Set(read.messages.map(message=>message.id));
 const overlaps=!!current&&(!read.messages.length||current.messages.some(message=>fresh.has(message.id)));
 if(current&&!overlaps&&!cut&&olderOut) return 'wait';
 if(!current||!overlaps||cut) return onlyPage(read);
 // A reply that is in the fresh page supersedes the interim reply the same turn drew before (its words are not a second
 // answer); the turn's own person message stays.
 const freshTurns=new Set(read.messages.flatMap(message=>message.turn?[message.turn]:[]));
 // A question the Agent asked in that turn (#1328) is no reply: it is kept by its own id while its turn is not in the
 // fresh page. Where the fresh page covers it, the reader itself says whether it still asks it (a stopped turn moves its
 // words onto the stopped row, #1637), so a copy the newest page no longer asks is not kept. A row older than the window
 // the fresh page joins is outside what that read judged: a question the person scrolled back to stays (#2211). The fresh
 // page is the session's newest: a person's message drawn after the first one it holds, and missing from it, is no longer
 // the session's, as one a retry at a rate limit's reset cut to send it again (#1493); so is a reply after it, as one a
 // regenerate or an edit cut (#1504).
 const from=current.messages.findIndex(message=>fresh.has(message.id));
 const gone=(message:Messages[number],at:number)=>from>=0&&at>from&&(message.author==='person'||message.author==='agent'&&!isAsked(message));
 // A cut took rows out of the session, so the older pages' cursor, which counts the session's rows from its newest end, no
 // longer points where they end: the newest page alone is drawn, and the older ones are read again from it.
 const wasCut=current.messages.some((message,at)=>message.author==='person'&&!fresh.has(message.id)&&gone(message,at));
 if(wasCut) return onlyPage(read);
 const kept=current.messages.filter((message,at)=>!fresh.has(message.id)&&!gone(message,at)&&!(at>=from&&message.author==='agent'&&message.turn&&freshTurns.has(message.turn)));
 const older=current.nextOffset>read.nextOffset;
 return {messages:[...kept,...read.messages],nextOffset:Math.max(read.nextOffset,current.nextOffset),hasMore:older?current.hasMore:read.hasMore};
}

// The page before the oldest drawn, joined to the rows drawn: only messages older than the oldest drawn, and of a turn not
// already drawn, are added; a newer one waits for the refresh that shows it. New messages can shift the newest-relative
// offset while the tab is open. `drew`: the added rows show something a person sees (an older page whose only rows are
// copies of a question a stopped row draws adds nothing to see, #2373).
export function joinOlder(page:Page,read:Page):{page:Page,drew:boolean} {
 const seen=new Set(page.messages.map(message=>message.id));
 const oldest=page.messages[0]?.created_at;
 const turns=new Set(page.messages.flatMap(message=>message.turn?[message.turn]:[]));
 // A question the Agent asked (#1328) is no reply of a turn already drawn: it is carried by its own id.
 const carried=read.messages.filter(message=>!seen.has(message.id)&&(!oldest||message.created_at<=oldest)&&(isAsked(message)||!(message.author==='agent'&&message.turn&&turns.has(message.turn))));
 if(!carried.length) return {page:{...page,nextOffset:read.nextOffset,hasMore:read.hasMore},drew:false};
 const joined=[...carried,...page.messages];
 return {page:{messages:joined,nextOffset:read.nextOffset,hasMore:read.hasMore},drew:oneQuestionEach(joined).length>oneQuestionEach(page.messages).length};
}
