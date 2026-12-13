// Whether every Member's work arrived exactly once, to its own readers and in order (#3080): what each Member's page drew,
// read once the level's Turns ended, against the ledger of what the workload sent. Each message sent carries a marker of
// its own (`ml-` and eight hex digits) and asks the Agent to answer `done <marker>`, so the person's row and the Agent's
// reply are each found by it. Pure, so tests/member-load.test.mjs checks each fault with rows written by hand.

const markersIn=text=>new Set(String(text).match(/\bml-[0-9a-f]{8}\b/g)??[]);

/**
 * The faults in what the pages drew: `lost` (a message or its reply not drawn for a reader of its Conversation),
 * `duplicated` (drawn more than once), `misrouted` (drawn in another Conversation, or to a Member who may not read its
 * own) and `disordered` (a message drawn before one sent ahead of it, or its reply before it). Listed view by view, each
 * view's faults in the order of its rows.
 * @param {{conversations:{id:string,readers:string[]}[],sent:{marker:string,conversation:string}[],views:{viewer:string,conversation:string,rows:{role:'person'|'agent',text:string}[]}[]}} ledger
 */
export function deliveryFaults({conversations,sent,views}) {
 const readers=new Map(conversations.map(each=>[each.id,new Set(each.readers)]));
 const home=new Map(sent.map(each=>[each.marker,each.conversation]));
 const faults=[];
 for(const {viewer,conversation,rows} of views) {
  const allowed=readers.get(conversation)?.has(viewer)===true;
  const fault=(kind,marker,detail)=>faults.push({kind,marker,viewer,conversation,detail});
  const own=sent.filter(each=>each.conversation===conversation).map(each=>each.marker);
  // Where each of the view's own markers was drawn: the rows of the person's message and of the Agent's reply.
  const at=new Map(own.map(marker=>[marker,{person:[],agent:[]}]));
  const found=[];
  rows.forEach((row,index)=>{
   for(const marker of markersIn(row.text)) {
    if(!home.has(marker)) continue;
    if(home.get(marker)!==conversation||!allowed) { found.push({index,fn:()=>fault('misrouted',marker,allowed?'drawn where its Conversation is not':'drawn to a Member who may not read it')}); continue; }
    at.get(marker)[row.role].push(index);
   }
  });
  if(allowed) {
   own.forEach((marker,order)=>{
    const {person,agent}=at.get(marker);
    const first=person[0]??agent[0]??rows.length;
    const out=[];
    if(!person.length) out.push(['lost','not drawn']);
    else if(person.length>1) out.push(['duplicated',`drawn ${person.length} times`]);
    if(person.length) {
     // A message sent ahead of it, drawn after it.
     const before=own.slice(0,order).find(earlier=>(at.get(earlier).person[0]??-1)>person[0]);
     if(before) out.unshift(['disordered',`drawn before ${before}, which was sent ahead of it`]);
    }
    if(!agent.length) out.push(['lost','its reply not drawn']);
    else if(agent.length>1) out.push(['duplicated',`its reply drawn ${agent.length} times`]);
    else if(person.length&&agent[0]<person[0]) out.push(['disordered','its reply drawn before it']);
    for(const [kind,detail] of out) found.push({index:first,fn:()=>fault(kind,marker,detail)});
   });
  }
  for(const each of found.sort((a,b)=>a.index-b.index)) each.fn();
 }
 return faults;
}

/**
 * A level's delivery verdict from the evidence the workload read (#3104): the views each reader's page drew and the
 * Engine's stored sessions (`views`), the required views it could not have (`missing`: a page that did not open or draw,
 * an Engine read that failed, each with its reason), and the faults it saw itself (`seen`: a delayed read not recovered,
 * a peek at another Member's Conversation). A verified fault (lost, duplicated, misrouted, disordered) fails it whatever
 * else is missing; otherwise anything missing leaves it `inconclusive`, never proven lost, since a view not had shows
 * nothing either way; with every required view had and no fault it is `verified`. A view had that drew none of what it
 * should (observed empty) is evidence, and its messages are lost. A view read only in part (`partial`: its page's read never
 * settled, or its history never read back to the start) is also listed as missing: what it lacks proves nothing, but a row
 * it drew twice or to the wrong reader is still a verified fault.
 * @param {Parameters<typeof deliveryFaults>[0]&{missing?:{viewer:string,conversation:string,source:'page'|'engine',reason:string}[],seen?:ReturnType<typeof deliveryFaults>,partial?:Parameters<typeof deliveryFaults>[0]['views']}} evidence
 */
export function deliveryEvidence({conversations,sent,views,missing=[],seen=[],partial=[]}) {
 const shown=deliveryFaults({conversations,sent,views:partial}).filter(fault=>fault.kind==='duplicated'||fault.kind==='misrouted');
 const faults=[...seen,...deliveryFaults({conversations,sent,views}),...shown];
 return {verdict:faults.length?'fail':missing.length?'inconclusive':'verified',faults,missing};
}
