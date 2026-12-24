import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { signIn } from '../sign-in';
import { settled } from '../settled';
import { webPortOf } from '../lane.mjs';
import { holdConversationPages, memberLoadProbe } from './in-page.mjs';
import { loadEngine, loadMessage, profileOf } from './engines.mjs';
import { watchResources, cores } from './resources.mjs';
import { stopReason } from './guard.mjs';
import { deliveryEvidence, deliveryFaults } from './delivery.mjs';
import { compareMarkdown, levelReport, markdown, runReport } from './measure.mjs';

// The member-load workload (#3080): simultaneous Members of one Company, each in a browser of their own, signed in as
// themselves, open the busy Team chat every Member reads and their own private Conversation with one of two Agents, read
// its earlier messages, send a message carrying a marker of its own, see the Engine begin the Turn, the model answer and
// the reply drawn. A level is that many Members at once, repeated until each stage has the samples asked; the ramp climbs
// level by level and stops at errors or runaway load (guard.mjs). Afterwards every page is read again and the stored
// session too, and what each shows is checked against what was sent (delivery.mjs): a required view or Engine read not
// had is recorded as missing, so the level is inconclusive, never passed nor proven lost (#3104). The report is measure.mjs's.

type Sample={level:number,round:number,member:string,kind:'private'|'team',stage:string,ms:number|null,state:'ok'|'failed'|'timedOut'|'unavailable',cold:boolean,mode:'live'|'replayed',delayed?:boolean,note?:string};
export type Fault={dropStart?:boolean,delayEndMs?:number,delayReadMs?:number};
// A view read only in part: why, and the rows it did draw.
class Partial extends Error { constructor(why:string,readonly rows:Row[]) { super(why); } }
export type WorkloadOptions={engine:'fake'|'pinned',levels:number[],samples:number,modelMs:number,fault:Fault,maxErrors:number,maxLoad?:number,levelLimitMs:number,out:string,name:string,baseline?:string,recovery:boolean};
type Member={email:string,id:string,name:string};
// `administrator`: the Member's Role is Administrator (members.role='owner'), read from the database, so they read every
// Conversation in the Company (#3902, lib/conversation-access.ts).
type Joined=Member&{context:BrowserContext,page:Page,agent:Agent,conversation:string,session:string,administrator:boolean};
type Agent={id:string,name:string,main:boolean};

const company='10000000-0000-0000-0000-000000000001';
const slug='rs-learning';
// The seeded Members of RS Learning who may write, in the order the ramp adds them (supabase/seed.sql): the Owner, the
// Manager, then the Contributors. The Viewer reads and never writes, so no level holds them.
export const writers:Member[]=[
 {email:'omar@example.com',id:'20000000-0000-0000-0000-000000000001',name:'Omar'},
 {email:'manager@example.com',id:'20000000-0000-0000-0000-000000000002',name:'Nour'},
 {email:'reviewer@example.com',id:'20000000-0000-0000-0000-000000000003',name:'Reviewer'},
 {email:'multi@example.com',id:'20000000-0000-0000-0000-000000000005',name:'Multi'},
 ...[1,2,3,4,5].map(n=>({email:`agent${n}@example.com`,id:`30000000-0000-0000-0000-00000000000${n}`,name:`Contributor ${n}`})),
];
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const openLimit=15000; const turnLimit=60000;
// The earlier messages each Conversation holds before any is measured: its Engine session is a populated one.
const earlier=3;

/** Where a page's probe stands, read from the page. */
type Probe={firstReal:number|null,details:number|null,sendable:number|null,pressed:number|null,marks:Record<string,{own:number|null,reply:number|null}>,lines:{at:number,kind:'start'|'end',run:string|null,end?:string}[],holdLive:number};
/** A sample as a journey takes it: the level, round, Member and mode are added where it is kept. */
type Taken=Omit<Sample,'level'|'round'|'member'|'mode'>;
const probeOf=(page:Page)=>page.evaluate(()=>(window as unknown as {__memberLoad:Probe}).__memberLoad);
async function waitProbe<T>(page:Page,read:(probe:Probe)=>T|null|undefined,limit:number):Promise<T|null> {
 // A limit passed is no failure here: it answers null, which the caller keeps as a timed-out or missing sample.
 let got:T|null=null;
 await expect.poll(async()=>{ const probe=await probeOf(page).catch(()=>null); got=probe?read(probe)??null:null; return got!==null; },{timeout:limit,intervals:[25]}).toBe(true).catch(()=>{});
 return got;
}

type DeliveryFault=ReturnType<typeof deliveryFaults>[number];
/** The rows a page draws, real messages only, in order: what its Member sees. */
type Row={role:'person'|'agent',text:string};
const rowsOf=(page:Page):Promise<Row[]>=>page.locator('.turns li.msg[data-author]:not([data-live])').evaluateAll(rows=>rows.map(row=>({role:(row as HTMLElement).dataset.author==='agent'?'agent' as const:'person' as const,text:(row as HTMLElement).innerText})));

// What the run is doing, on the runner's output as it goes: a long run is followed, and a stalled step named.
let begun=Date.now();
const progress=(text:string)=>console.log(`member-load ${Math.round((Date.now()-begun)/1000)} s: ${text}`);

export async function runWorkload(browser:Browser,options:WorkloadOptions) {
 begun=Date.now();
 const engine=await loadEngine(options.engine,{company});
 const contexts:BrowserContext[]=[];
 try {
  // Two Agents on profiles of their own: the Company's main Agent (Lead) and one more, each Member's Conversation with
  // one of them in turn, so a level of two Members or more runs Turns of both Agents at once.
  const agents:Agent[]=[{id:randomUUID(),name:'Lead',main:true},{id:randomUUID(),name:'Mona',main:false}];
  await engine.profiles(agents);
  const record=engine.record();
  if(record) query(record);
  const members=writers.slice(0,Math.max(...options.levels));
  query(`update public.people set language='en' where id in (${members.map(member=>`'${member.id}'`).join(',')})`);
  query(`do $$ begin
   update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profileOf(company,'',true)}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   ${agents.map(agent=>`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent.id}','${company}','${randomUUID()}','${agent.name}',${agent.main},'${profileOf(company,agent.id,agent.main)}');`).join('\n')}
   -- Every Member of the run may talk to the second Agent, as an Owner shares one (agent_visible_to).
   insert into public.member_agent_access(company_id,person_id,agent_id) select '${company}',person,'${agents[1].id}'::uuid from unnest(array[${members.map(member=>`'${member.id}'::uuid`).join(',')}]) person;
  end $$;`);
  const administrators=new Set((JSON.parse(query(`select person_id from public.members where company_id='${company}' and role='owner'`)) as {person_id:string}[]).map(row=>row.person_id));
  const fault=options.fault;
  // Each Member in a browser of their own, signed in once; their private Conversation made the product's way, from the
  // Agent's empty chat, and filled with earlier messages before anything is measured.
  progress(`${members.length} Members signing in, each Conversation filled`);
  const joined:Joined[]=await Promise.all(members.map(async(member,at)=>{
   const context=await browser.newContext({viewport:{width:1440,height:900}});
   contexts.push(context);
   await context.addInitScript(memberLoadProbe,{dropStart:fault.dropStart===true,delayEndMs:fault.delayEndMs??0,delayReadMs:fault.delayReadMs??0});
   if(fault.delayReadMs) await holdConversationPages(context,fault.delayReadMs);
   const page=await context.newPage();
   const agent=agents[at%agents.length];
   try { await signIn(page,member.email,`/c/${slug}/chat/${agent.id}`);
   const box=page.getByLabel('Message',{exact:true});
   for(let n=0;n<earlier;n++) {
    await expect(box).toBeVisible({timeout:30000});
    // The reply asked for by name, so either Engine's model answers it (its REPLY line).
    await box.fill(`Earlier message ${n+1} from ${member.name}\nREPLY Reply to: Earlier message ${n+1} from ${member.name}`);
    await page.getByRole('button',{name:'Send',exact:true}).click();
    if(n===0) await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}$/,{timeout:30000});
    await expect(page.locator('.turns li.msg[data-author=agent][data-reply]').filter({hasText:`Reply to: Earlier message ${n+1} from ${member.name}`})).toBeVisible({timeout:30000});
   }
   } catch(error) {
    // A setup that does not reach the workload leaves what the Member's page showed beside the report.
    mkdirSync(options.out,{recursive:true});
    await page.screenshot({path:join(options.out,`${options.name}-setup-${at}.png`)}).catch(()=>{});
    throw error;
   }
   const conversation=/\/conversations\/([0-9a-f-]{36})$/.exec(page.url())![1];
   const [row]=JSON.parse(query(`select hermes_session_id from public.conversations where id='${conversation}'`)) as {hermes_session_id:string}[]|[];
   return {...member,context,page,agent,conversation,session:row?.hermes_session_id??'',administrator:administrators.has(member.id)};
  }));
  progress('Team chat being filled, then kept busy');
  // The Team chat every Member reads: Lead's, with earlier messages, then kept busy by a Turn running in it.
  const team=`/c/${slug}/team/${agents[0].id}`;
  const lead=joined[0];
  await lead.page.goto(team);
  const teamBox=lead.page.getByLabel('Message',{exact:true});
  // Named by the run: an Engine kept from an earlier run (a stack reused while debugging) holds that run's notes too.
  const stamp=randomBytes(3).toString('hex');
  for(let n=0;n<earlier;n++) {
   await teamBox.fill(`Team note ${n+1} of ${stamp}\nREPLY Noted ${n+1} of ${stamp}`); await teamBox.press('Enter');
   // The stored reply, as the earlier messages' above: while it is drawn, the live row still shows the same words.
   await expect(lead.page.locator('.turns li.msg[data-author=agent][data-reply]').filter({hasText:`Noted ${n+1} of ${stamp}`})).toBeVisible({timeout:30000});
  }
  engine.holdTeamRuns(true);
  await teamBox.fill(`Team busy work of ${stamp}\nDELAY 3600\nREPLY done busy`); await teamBox.press('Enter');
  await expect(lead.page.locator('.msg[data-author=person]').filter({hasText:`Team busy work of ${stamp}`})).toBeVisible({timeout:30000});

  const levels:{level:number,samples:Sample[],delivery?:ReturnType<typeof deliveryEvidence>,stopped:string|null,resources?:Record<string,string>,notes:string[]}[]=[];
  const sent:{marker:string,conversation:string}[]=[];
  // Load or memory past the guard after a level's last round: the next level is not started, and the report says why.
  let pressure:string|null=null;
  for(const level of options.levels) {
   if(pressure) { levels.push({level,samples:[],stopped:`not started: ${pressure} after the level before`,notes:[]}); break; }
   const inLevel=joined.slice(0,level);
   // The recovery check is a round of its own before the measured ones, so it takes no measured sample's place.
   const rounds=Math.ceil(options.samples/level)+(options.recovery?1:0);
   const samples:Sample[]=[]; const notes:string[]=[]; let stopped:string|null=null;
   const watch=watchResources({port:webPortOf(),engine});
   const started=Date.now(); const turns:{from:number,to:number}[]=[]; let ran=0;
   // The recovery check's own verdict, taken on the page that held its read back, before any page is opened again.
   const unrecovered:DeliveryFault[]=[];
   for(let round=0;round<rounds&&!stopped;round++) {
    progress(`${level} Member${level===1?'':'s'} at once, round ${round+1} of ${rounds}`);
    // The recovery check: the first round's first Member has the live read held back three seconds, so the Turn reaches
    // their page replayed from its start; it must still be drawn once.
    const recovering=options.recovery&&round===0?inLevel[0]:null;
    await Promise.all(inLevel.map(member=>journey(member,{level,round,recovering:recovering===member})));
    ran++;
    const errors=samples.filter(sample=>!sample.delayed&&(sample.state==='failed'||sample.state==='timedOut')).length;
    const read=watch.latest();
    const ending=stopReason({errors,maxErrors:options.maxErrors,load:read.load,cores,maxLoad:options.maxLoad??2*cores,freeRatio:read.freeRatio,elapsedMs:Date.now()-started,limitMs:options.levelLimitMs});
    // Pressure read after a level's last round stops nothing it still had to do: it is reported beside the level, and the
    // next level is not started. Errors past those allowed always stop the run.
    if(round<rounds-1||errors>options.maxErrors) stopped=ending;
    else if(ending) { notes.push(`after its last round: ${ending}`); pressure=ending; }
   }
   // Every page read again, as each Member opens it now, and the stored sessions: each message and reply once, to its
   // readers only, in order. Each Member also opens the next one's private Conversation, which must show them nothing
   // unless they are an Administrator, who reads it whole (#3902).
   progress(`${level} Member${level===1?'':'s'} at once: every page and session read again`);
   const views:{viewer:string,conversation:string,rows:Row[]}[]=[];
   const partial:{viewer:string,conversation:string,rows:Row[]}[]=[];
   const missing:{viewer:string,conversation:string,source:'page'|'engine',reason:string}[]=[];
   const peeks:DeliveryFault[]=[];
   // A required view read, or why it could not be: a page that did not open or draw, an Engine read that failed. A view
   // not had is no evidence of lost work, nor of none lost: it is kept as missing, and the level cannot pass (#3104). A view
   // read only in part is missing too, its rows kept for what they show (a row drawn twice or to the wrong reader).
   const observe=async(viewer:string,conversation:string,source:'page'|'engine',read:()=>Promise<Row[]>)=>{
    try { const rows=await read(); views.push({viewer,conversation,rows}); return rows; }
    catch(error) {
     if(error instanceof Partial) partial.push({viewer,conversation,rows:error.rows});
     missing.push({viewer,conversation,source,reason:error instanceof Error?error.message.split('\n')[0]:String(error)});
     return null;
    }
   };
   // A private Conversation answered and its own read settled (the transcript's `aria-busy`, which holds while the newest read or an older
   // one is out): rows a warm reload draws from its kept copy before the fresh read lands are never taken as the reread,
   // and a read that settled with no row at all is evidence, not a page that did not draw (CodeRabbit on #3221). A read
   // that failed leaves the kept copy and says so, and that copy proves nothing.
   const drawn=async(page:Page,url:string,what:string)=>{
    const response=await page.goto(url,{waitUntil:'commit'});
    if(!response?.ok()) throw new Error(`${what} answered ${response?.status()??'nothing'}`);
    const transcript=page.locator('.transcript:not(.sk-hold):not(.transcript--first)');
    await settled(transcript,what,{timeout:openLimit});
    if(await page.locator('[data-refresh]').count()) throw new Error(`${what}'s read failed, and the page shows an earlier copy`);
    return transcript;
   };
   // A private Conversation read whole by one of its readers, its owner or an Administrator, on the reader's own page.
   const whole=async(reader:Joined,of:Joined,what:string)=>{
    const mine=sent.filter(each=>each.conversation===of.conversation).map(each=>each.marker);
    const page=reader.page;
    const transcript=await drawn(page,`/c/${slug}/conversations/${of.conversation}`,what);
    // A read that settled with no row at all has nothing older to read: it is the whole view, and its messages are lost.
    if(!(await rowsOf(page)).length) return [];
    // The page draws its newest 50 rows; the Member scrolls up for the earlier ones, as a long Conversation is read,
    // until every message and its reply are drawn, or the first message the setup sent is: only a view read back to its
    // start shows a message or reply it lacks as lost (a page's edge can fall between a message and its reply).
    const first=`Earlier message 1 from ${of.name}`;
    const has=(rows:Row[],role:Row['role'],words:string)=>rows.some(row=>row.role===role&&row.text.includes(words));
    const complete=(rows:Row[])=>mine.every(marker=>has(rows,'person',marker)&&has(rows,'agent',`done ${marker}`))||has(rows,'person',first);
    await expect.poll(async()=>{
     if(complete(await rowsOf(page))) return true;
     await transcript.evaluate(view=>{ view.scrollTop=0; view.dispatchEvent(new Event('scroll')); }).catch(()=>{});
     return false;
    },{timeout:60000,intervals:[500]}).toBe(true).catch(()=>{});
    await settled(transcript,`${what}'s earlier rows`,{timeout:openLimit}).catch(()=>{});
    const rows=await rowsOf(page);
    if(!complete(rows)) throw new Partial(`${what} was not read back to its start within 60 s`,rows);
    return rows;
   };
   await Promise.all(inLevel.map(async member=>{
    await observe(member.name,member.conversation,'page',()=>whole(member,member,'their own Conversation'));
    // The Team chat is drawn by the server from a fresh read of the Engine on each open, with no kept copy: a page that
    // loaded without its "could not read" note shows the chat as it is now, an empty one included.
    await observe(member.name,'team','page',async()=>{
     const response=await member.page.goto(team,{waitUntil:'load'});
     if(!response?.ok()) throw new Error(`the Team chat answered ${response?.status()??'nothing'}`);
     await expect(member.page.locator('.transcript')).toBeVisible({timeout:openLimit});
     if(await member.page.locator('.transcript .note[role=alert]').count()) throw new Error('the Team chat could not be read');
     return rowsOf(member.page);
    });
    // Every Member of the run signed in has a private Conversation, so a level of one checks it too.
    const other=joined[(joined.indexOf(member)+1)%joined.length];
    // An Administrator reads the next one's Conversation as one of its readers: whole, each message and reply once, in
    // order (#3902). Anyone else must be refused it.
    if(other!==member&&member.administrator) await observe(member.name,other.conversation,'page',()=>whole(member,other,`${other.name}'s Conversation`));
    else if(other!==member) {
     // The app refuses a Conversation its reader may not see with a not found (app/c/[slug]/conversations/[id]/page.tsx),
     // the only answer that is a refusal: one that answered otherwise is read once its own read settled, and any other
     // answer, or a read that never settled, is missing, never taken as nothing shown (CodeRabbit on #3221).
     // Not one row of it, its earlier messages included: a Member who may not read it sees none of it, a read that never
     // settled included.
     const shown=(rows:Row[])=>{ if(rows.length) peeks.push({kind:'misrouted',marker:'',viewer:member.name,conversation:other.conversation,detail:`${rows.length} rows of ${other.name}'s Conversation drawn to a Member who may not read it`}); };
     const peeked=await observe(member.name,other.conversation,'page',async()=>{
      const response=await member.page.goto(`/c/${slug}/conversations/${other.conversation}`,{waitUntil:'load'});
      if(response?.status()===404) return rowsOf(member.page);
      if(!response?.ok()) throw new Error(`the other Member's Conversation answered ${response?.status()??'nothing'}`);
      const transcript=member.page.locator('.transcript:not(.sk-hold):not(.transcript--first)');
      try { await settled(transcript,'the other Member\'s Conversation',{timeout:openLimit}); }
      catch(error) { shown(await rowsOf(member.page)); throw error; }
      return rowsOf(member.page);
     });
     shown(peeked??[]);
    }
    await observe('Engine',member.conversation,'engine',()=>{
     if(!member.session) throw new Error('no Engine session was recorded for it');
     return engine.rows(member.session,profileOf(company,member.agent.id,member.agent.main));
    });
   }));
   // A private Conversation's readers: its owner, every Administrator of the Company, and the Engine that keeps it.
   const readAll=joined.filter(member=>member.administrator).map(member=>member.name);
   const conversations=[...joined.map(member=>({id:member.conversation,readers:[...new Set([member.name,...readAll]),'Engine']})),{id:'team',readers:inLevel.map(member=>member.name)}];
   const delivery=deliveryEvidence({conversations,sent,views,missing,partial,seen:[...unrecovered,...peeks]});
   notes.push(`most Agent Turns of private Conversations active at once: ${mostAtOnce(turns)}, beside the Team chat's own busy Turn`);
   notes.push(`${ran} of ${rounds} round${rounds===1?'':'s'} of ${level} Member${level===1?'':'s'} at once run${options.recovery?', the first the delayed-read recovery check':''}`);
   // Each journey's opens told apart, cold and warm (each journey is judged on both together).
   for(const kind of ['team','private'] as const) for(const cold of [true,false]) {
    const some=samples.filter(sample=>sample.kind===kind&&sample.cold===cold);
    const split=levelReport({level,samples:some}).journeys[kind].stages;
    const p95=(stage:string)=>split[stage].p95===null?'unavailable':`${split[stage].p95} ms`;
    notes.push(`${kind==='team'?'Team chat':'private'} opens, ${cold?'cold':'warm'}: first byte p95 ${p95('firstByte')} (${split.firstByte.measured}), first real messages p95 ${p95('messages')} (${split.messages.measured})${kind==='private'?`, Agent details p95 ${p95('details')} (${split.details.measured})`:''}`);
   }
   levels.push({level,samples,delivery,stopped,resources:watch.stop(),notes});
   if(stopped) break;

   async function journey(member:Joined,{level,round,recovering}:{level:number,round:number,recovering:boolean}) {
    const take=(sample:Taken&{mode?:Sample['mode']})=>samples.push({level,round,member:member.name,mode:'live',...sample});
    // The busy Team chat, opened as a page of its own, then the Member's own Conversation.
    const cold=round%2===0;
    await open(member,team,'team',cold,take);
    const opened=await open(member,`/c/${slug}/conversations/${member.conversation}`,'private',cold,take);
    // A Conversation that did not open has no composer: its sending stages fail with that reason, and nothing is sent.
    if(opened===null) {
     for(const stage of ['ready','ownDrawn','turnStart','replyDrawn']) take({kind:'private',cold:stage==='ready'&&cold,stage,ms:null,state:'failed',note:'the Conversation did not open'});
     return;
    }
    const marker=`ml-${randomBytes(4).toString('hex')}`;
    sent.push({marker,conversation:member.conversation});
    const page=member.page;
    await page.evaluate(m=>{ (window as unknown as {__memberLoad:Probe}).__memberLoad.marks[m]={own:null,reply:null}; },marker);
    const box=page.getByLabel('Message',{exact:true});
    await box.fill(loadMessage(marker,options.engine,options.modelMs));
    if(recovering) await page.evaluate(()=>{ (window as unknown as {__memberLoad:Probe}).__memberLoad.holdLive=3000; });
    await page.getByRole('button',{name:'Send',exact:true}).click();
    const until=Date.now()+turnLimit;
    // The Turn's start reaching the page, waited for by an open's limit, so one that never comes still fails its own stage and
    // no other. Not waited for where it is not to come live: the starts removed, or the live read held back past the Turn.
    const begun=fault.dropStart||recovering?undefined:()=>waitProbe(page,probe=>probe.pressed!==null&&probe.lines.some(line=>line.kind==='start'&&line.at>=probe.pressed!)||null,openLimit);
    const modelHeld=engine.drive(marker,options.modelMs,until,begun);
    const reply=await waitProbe(page,probe=>probe.marks[marker]?.reply,turnLimit);
    // The reply can be drawn from a read before the Turn's end line reaches the page: the end is waited for too, within
    // the same limit, so the one read below holds both the start and the end.
    if(reply!==null) await waitProbe(page,probe=>probe.pressed!==null&&probe.lines.some(line=>line.kind==='end'&&line.end==='ended'&&line.at>=probe.pressed!)||null,Math.max(1000,until-Date.now()));
    const probe=await probeOf(page);
    const pressed=probe.pressed;
    const own=probe.marks[marker]?.own??null;
    // The held-back live read touches the Turn's start and end on the page only: the own message's draw and the model's
    // time are measured as in any round.
    const plain={kind:'private' as const,cold:false};
    const heldBack={...plain,...(recovering?{delayed:true,mode:'replayed' as const}:{})};
    // From the open to the press: the box hydrated and Send enabled, as soon as the page let the Member send.
    take({kind:'private',cold,stage:'ready',...measured(opened,pressed)});
    take({kind:'private',cold,stage:'sendable',...measured(opened,probe.sendable)});
    take({...plain,stage:'ownDrawn',...measured(pressed,own)});
    const start=pressed===null?undefined:probe.lines.find(line=>line.kind==='start'&&line.at>=pressed);
    const end=pressed===null?undefined:probe.lines.find(line=>line.kind==='end'&&line.end==='ended'&&line.at>=pressed);
    if(start) take({...heldBack,stage:'turnStart',ms:Math.round(start.at-pressed!),state:'ok'});
    else take({...heldBack,stage:'turnStart',ms:null,state:end?'failed':'timedOut',note:end?'the Turn ended with no start event reaching the page':'no start event within the limit'});
    const model=await modelHeld??await engine.modelTime(marker);
    take({...plain,stage:'model',ms:model??null,state:model===null||model===undefined?'unavailable':'ok'});
    take({...heldBack,stage:'replyDrawn',...measured(end?.at??null,reply)});
    if(pressed!==null&&end) turns.push({from:start?.at??pressed,to:end.at});
    // The held-back read's time is not judged, but its outcome is: a reply that never reached the page that held it back
    // is lost work there, whatever a fresh open draws later.
    if(recovering&&(own===null||reply===null)) unrecovered.push({kind:'lost',marker,viewer:member.name,conversation:member.conversation,detail:`the delayed read did not recover: ${own===null?'the message':'its reply'} never drawn on the page that held it back`});
   }
  }

  // A cold open finds nothing of the Conversation kept in the tab (its last read, sessionStorage: app/conversation/
  // engine-page.ts), so its messages come from the Engine's read; a warm one draws the tab's copy first, as a Member
  // coming back to a Conversation does. Rounds take turns, the first cold.
  // Answers the page's time origin, null when it did not open.
  async function open(member:Joined,url:string,kind:'private'|'team',cold:boolean,take:(sample:Taken)=>void):Promise<number|null> {
   if(cold) await member.page.evaluate(()=>sessionStorage.clear()).catch(()=>{});
   const response=await member.page.goto(url,{waitUntil:'commit'}).catch(()=>null);
   if(!response||!response.ok()) {
    for(const stage of kind==='private'?['firstByte','messages','details','sendable']:['firstByte','messages']) take({kind,cold,stage,ms:null,state:'failed',note:`the page answered ${response?.status()??'nothing'}`});
    return null;
   }
   const origin=await member.page.evaluate(()=>performance.timeOrigin);
   const firstReal=await waitProbe(member.page,probe=>probe.firstReal,openLimit);
   const details=kind==='private'?await waitProbe(member.page,probe=>probe.details,openLimit):null;
   const firstByte=await member.page.evaluate(()=>{ const entry=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined; return entry&&entry.responseStart>0?entry.responseStart:null; });
   take({kind,cold,stage:'firstByte',ms:firstByte===null?null:Math.round(firstByte),state:firstByte===null?'unavailable':'ok'});
   take({kind,cold,stage:'messages',...measured(origin,firstReal)});
   // The page's own readiness to send is not waited for here: the probe stamps it as it comes, and the journey reads it
   // after its press, so watching for it never delays the scripted press it is told apart from (CodeRabbit on #3221).
   if(kind==='private') take({kind,cold,stage:'details',...measured(origin,details)});
   return origin;
  }

  const run=runReport({levels,minimum:options.samples});
  const environment={
   date:new Date().toISOString(),
   version:gitVersion(),
   engine:engine.describe,
   model:engine.model,
   app:'the lane\'s production build (scripts/web.sh production), its own local Supabase stack, synthetic seed only',
   host:`${cores} cores, ${Math.round(Number(readFileSync('/proc/meminfo','utf8').match(/MemTotal:\s+(\d+)/)?.[1]??0)/1048576)} GB, ${process.platform}, Node ${process.version}`,
   ramp:`${options.levels.join(', ')} Members at once; ${options.samples} measured samples asked per judged stage of each journey and level; model hold ${options.modelMs} ms`,
   fault:Object.keys(options.fault).length?JSON.stringify(options.fault):'none',
   guard:`stops past ${options.maxErrors} errors, ${options.maxLoad===Infinity?'':`a load average past ${options.maxLoad??2*cores}${options.maxLoad===undefined?' (twice the cores)':' (chosen for the run)'}, `}under 10% memory free, or ${Math.round(options.levelLimitMs/1000)} s a level`,
   agents:'2 (Lead, the main Agent, and Mona), each on a profile of its own; each Member\'s Conversation with one of them in turn',
   shared:'Lead\'s Team chat, every Member a reader, busy with a Turn held running the whole run',
  };
  const report={...run,environment};
  mkdirSync(options.out,{recursive:true});
  const base=join(options.out,options.name);
  // Read before this run's report is written: the baseline can be the very file this run writes over.
  const baseline=options.baseline?JSON.parse(readFileSync(options.baseline,'utf8')):null;
  writeFileSync(`${base}.json`,`${JSON.stringify({...report,samples:levels.flatMap(level=>level.samples)},null,1)}\n`);
  let text=markdown(report);
  if(options.baseline) text+=`\n## Compared with ${relative(process.cwd(),options.baseline)||options.baseline}\n\n${compareMarkdown(baseline,report)}\n`;
  writeFileSync(`${base}.md`,text);
  return {...report,samples:levels.flatMap(level=>level.samples)};
 } finally {
  for(const context of contexts) await context.close().catch(()=>{});
  await engine.close();
 }
}

/** A stage's time from one moment to another, or why it has none: the end never came (timed out), or the start was not seen. */
function measured(from:number|null,to:number|null):{ms:number|null,state:Sample['state'],note?:string} {
 if(from===null) return {ms:null,state:'unavailable',note:'its start was not seen'};
 if(to===null) return {ms:null,state:'timedOut'};
 return {ms:Math.round(to-from),state:'ok'};
}

/** The most intervals open at one moment. */
function mostAtOnce(intervals:{from:number,to:number}[]) {
 const edges=intervals.flatMap(each=>[[each.from,1],[each.to,-1]] as [number,number][]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 let open=0,most=0; for(const [,step] of edges) { open+=step; most=Math.max(most,open); }
 return most;
}

const gitVersion=()=>{ try { const head=execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim(); const dirty=execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim(); return `${head}${dirty?' with uncommitted changes':''}`; } catch { return 'unavailable'; } };
