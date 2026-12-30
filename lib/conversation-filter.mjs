import { holdsWords, compareNames } from './arabic-search.mjs';
import { meant } from '../addons/plan-board/public/meant.mjs';

// The Conversations list's filters and order (#1495, B82; design-reference-conversation/7-conversations-list.html).
// Show is which of the person's Conversations are in view: the current ones, the archived ones, or both. Status (running,
// waiting on them, idle), Agent and People narrow it with the title search: choices of one kind add up (Mira or Juno),
// kinds narrow each other (Mira, waiting on you). People is the reader's own (Me, the default), Everyone, or the people
// chosen (#3902; Administrators see that choice; `me` is the reader's id, read on the server). The order is the last
// activity (`updated`, the default), the start (`created`), or the tokens the Engine counted on the session (`tokens`),
// most first, those it does not count last. Each choice counts the Conversations of the Show it holds; `without` says
// what taking each chosen one off would show, so the empty result offers only a way out that shows something.
const conversationShows=['current','archived','both'];
export const conversationStatuses=['running','waiting','idle'];
export const conversationSorts=['updated','created','tokens'];

const oneOf=(value,allowed,fallback)=>allowed.includes(value)?value:fallback;
const chosen=(values,allowed)=>[...new Set(Array.isArray(values)?values.filter(value=>typeof value==='string'&&(!allowed||allowed.includes(value))):[])];

/** The choices as asked, each kept to what the list knows. */
export function conversationChoices({show,statuses,agents,sort,q,everyone,owners,me}={}) {
 return {show:oneOf(show,conversationShows,'current'),statuses:chosen(statuses,conversationStatuses),agents:chosen(agents).slice(0,100),
  everyone:everyone===true,owners:chosen(owners).slice(0,100),me:typeof me==='string'?me:'',
  sort:oneOf(sort,conversationSorts,'updated'),q:typeof q==='string'?q.slice(0,200):''};
}

const by=(key,a,b)=>b[key].localeCompare(a[key]);
const tokensOf=item=>cursorTokens(item.tokens)??-1;
// Newest first by the key the order reads, then the newest activity, then the id, so the order is total and a page's
// place holds.
// The archived ones come after the current ones (Both shows them as a part of their own, at the end).
const shelvedLast=(a,b)=>Number(!!a.archived)-Number(!!b.archived);
const orders={
 updated:(a,b)=>shelvedLast(a,b)||by('at',a,b)||by('id',a,b),
 created:(a,b)=>shelvedLast(a,b)||by('created',a,b)||by('at',a,b)||by('id',a,b),
 tokens:(a,b)=>shelvedLast(a,b)||tokensOf(b)-tokensOf(a)||by('at',a,b)||by('id',a,b),
};

const inShow=(item,show)=>show==='both'||(show==='archived')===item.archived;
// An archived Conversation holds no work: it is idle.
const statusOf=item=>item.archived?'idle':oneOf(item.status,conversationStatuses,'idle');

/** The list as the choices show it, in their order, with the counts the panel and the chips give. */
export function conversationView(items,asked={}) {
 const {show,statuses,agents,sort,q,everyone,owners,me}=conversationChoices(asked);
 const inPeople=item=>owners.length?owners.includes(item.ownerId):everyone||!me||item.ownerId===me;
 const scope=items.filter(item=>inShow(item,show));
 const holds=(item,words)=>holdsWords(item.title,words)||holdsWords(item.line||'',words);
 const words=q&&meant(q,words=>scope.some(item=>holds(item,words))), found=item=>!q||holds(item,words);
 const matches=(item,{statuses:s=statuses,agents:a=agents,everyone:e=everyone,owners:o=owners,me:m=me}={})=>(!s.length||s.includes(statusOf(item)))&&(!a.length||a.includes(item.agent))&&found(item)&&(o.length?o.includes(item.ownerId):e||!m||item.ownerId===m);
 const shown=scope.filter(item=>matches(item)).sort(orders[sort]);
 const status=Object.fromEntries(conversationStatuses.map(value=>[value,scope.filter(item=>statusOf(item)===value).length]));
 const names=new Map();
 for(const item of items) if(!names.has(item.agent)) names.set(item.agent,item.agentName);
 const listed=[...new Set([...scope.map(item=>item.agent),...agents.filter(agent=>names.has(agent))])];
 const agentChoices=listed.map(id=>({id,name:names.get(id),count:scope.filter(item=>item.agent===id).length}))
  .sort((a,b)=>compareNames(a.name,b.name)||a.id.localeCompare(b.id));
 const peopleNames=new Map();
 for(const item of items) if(item.ownerId&&!peopleNames.has(item.ownerId)) peopleNames.set(item.ownerId,item.ownerName??'');
 const peopleIds=[...new Set([...scope.map(item=>item.ownerId).filter(Boolean),...owners])].sort((a,b)=>compareNames(peopleNames.get(a),peopleNames.get(b))||a.localeCompare(b));
 const people=peopleIds.map(id=>({id,name:peopleNames.get(id)??'',count:scope.filter(item=>item.ownerId===id).length}));
 const count=change=>scope.filter(item=>matches(item,change)).length;
 const without={status:Object.fromEntries(statuses.map(value=>[value,count({statuses:statuses.filter(each=>each!==value)})])),
  agents:Object.fromEntries(agents.map(value=>[value,count({agents:agents.filter(each=>each!==value)})])),
  people:Object.fromEntries(owners.map(value=>[value,count({owners:owners.filter(each=>each!==value)})])),
  everyone:everyone?count({everyone:false}):0};
 return {items:shown,shown:shown.length,total:scope.length,choices:{status,agents:agentChoices,people},without,sort};
}

/** One page of the view: `size` rows after `after`, the last row of the page before (its id and the keys the orders read). */
// A cursor's token count is a finite number or none, as a row's is.
export const cursorTokens=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
export function conversationViewPage(items,asked,after,size) {
 const view=conversationView(items,asked);
 const order=orders[view.sort];
 // After the cursor's own row while it stands where it stood; from the start when it has moved (a token count, a start or
 // an activity changed meanwhile), and the list leaves out the rows it already shows, so no row is lost (#1601); else,
 // the row gone, after where it stood.
 const at=after?view.items.findIndex(item=>item.id===after.id):-1;
 const from=!after?0:at<0?view.items.findIndex(item=>order(after,item)<0):order(after,view.items[at])===0?at+1:0;
 const rest=from<0?[]:view.items.slice(from);
 const page=rest.slice(0,size); const last=page.at(-1);
 return {...view,items:page,next:rest.length>size&&last?{id:last.id,at:last.at,created:last.created,tokens:last.tokens,archived:last.archived}:null};
}
