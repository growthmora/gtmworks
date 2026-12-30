import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { readCompanyCard } from '../lib/company-card.mjs';
import { passCard, sendBackCard } from '../lib/company-card-review.mjs';
import { waitsOn } from '../lib/board-columns.mjs';
import { commentLimit } from '../lib/company-card-talk.mjs';
import { messages as appMessages } from '../lib/i18n.mjs';

// Spec #831 (#839): a Card that needs review is passed or sent back, by an Agent as Hermes does it or by a person, on the
// Company's fake Engine through the Engine handle (docs/engine-probes/kanban-board.md). A person's pass completes the
// Card with its Agent's summary and a line naming them; a person's return is the reason as a comment under their name,
// then a move back to ready, which restores the implementer, and a tick, so its next Run reads the reason. A reviewing
// Agent passes with kanban_complete and returns with kanban_request_changes. Either way the Card names who did it: an
// Agent by its name, a person by theirs. The route checks the Role (Owner or Manager) before any of this runs.
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const [lead,ads,seo]=['3b000000-0000-0000-0000-000000000001','3b000000-0000-0000-0000-000000000011','3b000000-0000-0000-0000-000000000021'];
const profileOf=id=>`ag-${id.replaceAll('-','')}`;
const agents=[{agent:lead,name:'Lead',profile:companyProfile,main:true},{agent:ads,name:'Ads',profile:profileOf(ads),main:false}];
const omar='20000000-0000-0000-0000-000000000001';
const reader=({name='Omar Abdo'}={})=>({rpc:async rpc=>{
 if(rpc==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile,profileOf(ads),profileOf(seo)]}],error:null};
 if(rpc==='company_app_agents') return {data:agents,error:null};
 return {data:null,error:{message:`unexpected ${rpc}`}};
},from:table=>{
 const read={select:()=>read,eq:()=>read,maybeSingle:async()=>table==='people'?{data:{name},error:null}:table==='kanban_cards'?{data:null,error:null}:{data:null,error:{message:`unexpected ${table}`}}};
 return read;
}});
const writes=fake=>fake.settings.managed.filter(request=>request.method!=='GET'&&String(request.path).startsWith('/api/plugins/kanban'));
const Ads={id:ads,name:'Ads'}, Lead={id:lead,name:'Lead'};

// A Card its Agent worked and handed in for review, as a worker's kanban_request_review leaves it.
function handedIn(kanban,title='SEO article: online accounting course') {
 const id=kanban.task({title,status:'ready',assignee:profileOf(ads)}).id;
 kanban.dispatch();
 kanban.requestReview(id,'Wrote the article, 1,850 words.');
 return id;
}

test('a Card its Agent handed in waits on a review, with what the Agent handed in and its name', async () => {
 const fake=await engineServing(company);
 try {
  const id=handedIn(fake.settings.kanban);
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.equal(card.column,'review');
  assert.deepEqual(card.symbol,{kind:'review'});
  assert.deepEqual(card.review,{state:'requested',by:{agent:Ads},text:'Wrote the article, 1,850 words.',at:card.review.at});
 } finally { await fake.close(); }
});

// A Card handed in whose two reviewing Agents died (#5018): the Engine gives up and blocks it.
function reviewFailed(kanban,artifacts) {
 const id=kanban.task({title:'Landing page',status:'ready',assignee:profileOf(ads)}).id;
 kanban.dispatch();
 kanban.requestReview(id,'Built the page.',artifacts);
 for(let tries=0;tries<2;tries++) { kanban.claimReview(id); kanban.reviewerFails(id); }
 return id;
}

test('a Card whose reviewing Agent failed twice is work handed in, and waits on whoever may decide it (#5018)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=reviewFailed(kanban);
  assert.equal(kanban.tasks.find(task=>task.id===id).status,'blocked');
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(card.symbol,{kind:'reviewFailed'});
  assert.equal(card.question,null);
  assert.deepEqual(card.review,{state:'requested',by:{agent:Ads},text:'Built the page.',at:card.review.at});
  const {cards}=await (await companyEngine(company,{reader:reader()})).board.read();
  assert.equal(cards.find(found=>found.id===id).reviewFailed,true,'the board says it without the Card opened');
  assert.deepEqual(waitsOn({...cards.find(found=>found.id===id),maker:omar},new Set([omar])),{writers:true});
  // A Card whose own Agent failed is stopped, as before.
  const own=kanban.task({title:'Newsletter',status:'blocked',assignee:profileOf(ads),consecutive_failures:2}).id;
  assert.deepEqual((await readCompanyCard(reader(),{company,card:own})).card.symbol,{kind:'failed'});
  assert.deepEqual(await passCard(reader(),{company,person:omar,card:own}),{state:'notInReview'});
 } finally { await fake.close(); }
});

test('a person\'s Pass completes a Card whose reviewing Agent failed, and names them (#5018)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=reviewFailed(kanban);
  assert.deepEqual(await passCard(reader(),{company,person:omar,card:id}),{state:'passed'});
  assert.equal(kanban.runs.filter(run=>run.task_id===id).at(-1).summary,'Built the page.\n\nPassed by Omar Abdo');
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual([card.column,card.symbol,card.review.by],['done',{kind:'passed'},{person:'Omar Abdo'}]);
 } finally { await fake.close(); }
});

test('a person\'s Return sends a Card whose reviewing Agent failed back to the Agent that made it, by their name (#5018)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=reviewFailed(kanban);
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:id,reason:'Use the new price.'}),{state:'sentBack'});
  const task=kanban.tasks.find(found=>found.id===id);
  assert.deepEqual([task.status,task.assignee],['running',profileOf(ads)]);
  assert.match(kanban.prompts.at(-1).prompt,/Use the new price\./);
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(card.review,{state:'sentBack',by:{person:'Omar Abdo'},text:'Use the new price.',at:card.review.at});
  assert.equal(card.comments.length,1);
 } finally { await fake.close(); }
});

test('a Card whose review failed and that waits for a Card not done is not decided, and nothing is written on it (#5018)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=reviewFailed(kanban);
  const parent=kanban.task({title:'Pricing page',status:'ready',assignee:profileOf(ads)}).id; kanban.link(parent,id);
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:id,reason:'Use the new price.'}),{state:'waits'});
  assert.deepEqual(await passCard(reader(),{company,person:omar,card:id}),{state:'waits'});
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual([card.symbol,card.comments.length],[{kind:'reviewFailed'},0]);
  kanban.status(parent,'done',{summary:'Priced.'});
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:id,reason:'Use the new price.'}),{state:'sentBack'});
 } finally { await fake.close(); }
});

test('a reviewer the Engine starts as the return takes the Card out of its block is stopped, and the return stands (#5018)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=reviewFailed(kanban);
  const status=kanban.status.bind(kanban); let met=false;
  kanban.status=(task,to,fields)=>{ const done=status(task,to,fields); if(!met&&to==='ready') { met=true; kanban.claimReview(task); } return done; };
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:id,reason:'Use the new price.'}),{state:'sentBack'});
  assert.equal(met,true);
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual([card.review.state,card.review.by],['sentBack',{person:'Omar Abdo'}]);
 } finally { await fake.close(); }
});

test('the files a handoff named are on the Card, one gtmworks cannot read by its name (#5018)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=reviewFailed(kanban,[`/work/${profileOf(ads)}/page.html`,'/somewhere/else/notes.html','/opt/data/kanban/attachments/copied.png']);
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(card.files.map(file=>[file.name,file.from,file.by,file.state==='unservable']),[['page.html','run',{agent:Ads},false],['notes.html','run',{agent:Ads},true]]);
  // The same path handed in again as the Card completes is that one file.
  kanban.status(id,'done',{summary:'Built the page.'});
  kanban.event(id,'completed',{summary:'Built the page.',artifacts:[`/work/${profileOf(ads)}/page.html`]},kanban.runs.find(run=>run.task_id===id).id);
  assert.equal((await readCompanyCard(reader(),{company,card:id})).card.files.filter(file=>file.name==='page.html').length,1);
 } finally { await fake.close(); }
});

test('a person\'s pass: the Card is done with its Agent\'s summary, and its Activity and Runs name the person', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  assert.deepEqual(await passCard(reader(),{company,person:omar,card:id}),{state:'passed'});
  const task=kanban.tasks.find(found=>found.id===id);
  assert.equal(task.status,'done');
  // On the Engine: the worker's summary and the line naming the person, which the Engine has no identity to say.
  assert.equal(kanban.runs.filter(run=>run.task_id===id).at(-1).summary,'Wrote the article, 1,850 words.\n\nPassed by Omar Abdo');
  const {card}=await readCompanyCard(reader({name:'Someone else'}),{company,card:id});
  assert.equal(card.column,'done');
  assert.deepEqual(card.symbol,{kind:'passed'});
  assert.equal(card.summary,'Wrote the article, 1,850 words.');
  assert.deepEqual(card.review,{state:'passed',by:{person:'Omar Abdo'},text:null,at:card.review.at});
  const passed=card.activity.at(-1);
  assert.deepEqual([passed.kind,passed.agent,passed.by],['passed',null,'Omar Abdo']);
  assert.deepEqual(card.runs.map(run=>[run.state,run.agent,run.by??null,run.summary]),[['review',Ads,null,'Wrote the article, 1,850 words.'],['passed',null,{person:'Omar Abdo'},'Wrote the article, 1,850 words.']]);
 } finally { await fake.close(); }
});

// #1823: the Company's own Agent (the seeded Lead) hands work in with Hermes's own kanban_request_review, and a person's
// pass walks the Card to done with their name.
test('a Card the Company\'s own Agent (the seeded Lead) hands in with kanban_request_review walks to Pass', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Draft post for Thursday',status:'ready',assignee:companyProfile}).id;
  kanban.dispatch();
  kanban.requestReview(id,'Draft post is ready: check the price before it goes out.');
  const {card:waiting}=await readCompanyCard(reader(),{company,card:id});
  assert.equal(waiting.column,'review');
  assert.deepEqual(waiting.symbol,{kind:'review'});
  assert.deepEqual(waiting.review.by,{agent:Lead});
  assert.deepEqual(await passCard(reader(),{company,person:omar,card:id}),{state:'passed'});
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.equal(card.column,'done');
  assert.deepEqual(card.symbol,{kind:'passed'});
  assert.deepEqual(card.review.by,{person:'Omar Abdo'});
  const passed=card.activity.at(-1);
  assert.deepEqual([passed.kind,passed.by],['passed','Omar Abdo']);
  assert.equal(kanban.runs.filter(run=>run.task_id===id).at(-1).summary,'Draft post is ready: check the price before it goes out.\n\nPassed by Omar Abdo');
 } finally { await fake.close(); }
});

test('a person\'s return: the reason is a comment under their name, the Agent goes on, and its next Run is given the reason', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  // A return needs a reason, and one without writes nothing.
  const before=writes(fake).length;
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:id,reason:'   '}),{state:'invalid'});
  assert.equal(writes(fake).length,before);
  const ticks=kanban.ticks;
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:id,reason:'  Use the course\'s real price.  '}),{state:'sentBack'});
  assert.equal(kanban.ticks,ticks+1);
  const task=kanban.tasks.find(found=>found.id===id);
  assert.deepEqual([task.status,task.assignee],['running',profileOf(ads)]);
  const next=kanban.prompts.at(-1);
  assert.deepEqual([next.task,next.profile],[id,profileOf(ads)]);
  assert.match(next.prompt,/comment from worker `Omar Abdo`:\nUse the course's real price\./);
  const {card}=await readCompanyCard(reader({name:'Someone else'}),{company,card:id});
  assert.deepEqual(card.comments.map(comment=>[comment.author,comment.body]),[[{person:'Omar Abdo'},'Use the course\'s real price.']]);
  assert.deepEqual(card.review,{state:'sentBack',by:{person:'Omar Abdo'},text:'Use the course\'s real price.',at:card.review.at});
  // Working again on the reason: the Card shows it works, and still says who sent it back.
  assert.deepEqual(card.symbol,{kind:'working'});
  const back=card.activity.find(event=>event.kind==='review_reopened');
  assert.deepEqual([back.agent,back.by],[null,'Omar Abdo']);
 } finally { await fake.close(); }
});

test('a Send back reason past 20,000 characters is too long and writes nothing; one of exactly 20,000 after trimming sends it back (#1745)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  const before=writes(fake).length;
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:id,reason:'x'.repeat(commentLimit+1)}),{state:'tooLong'});
  assert.equal(writes(fake).length,before,'nothing was written');
  assert.equal(kanban.tasks.find(task=>task.id===id).status,'review','the Card still waits on its review');
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:id,reason:`  ${'x'.repeat(commentLimit)}  `}),{state:'sentBack'});
  assert.equal(kanban.comments.filter(comment=>comment.task_id===id).at(-1).body.length,commentLimit);
 } finally { await fake.close(); }
});

test('a reviewing Agent the Engine started is stopped first, so the pass or the return is the person\'s', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const passed=handedIn(kanban);
  kanban.claimReview(passed,companyProfile);
  assert.deepEqual(await passCard(reader(),{company,person:omar,card:passed}),{state:'passed'});
  let {card}=await readCompanyCard(reader(),{company,card:passed});
  assert.deepEqual(card.review.by,{person:'Omar Abdo'});
  assert.deepEqual(card.runs.map(run=>[run.state,run.agent]),[['review',Ads],['stopped',Lead],['passed',null]]);
  const returned=handedIn(kanban,'Meta campaign');
  kanban.claimReview(returned,companyProfile);
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:returned,reason:'Shorter headline.'}),{state:'sentBack'});
  ({card}=await readCompanyCard(reader(),{company,card:returned}));
  assert.deepEqual(card.review.by,{person:'Omar Abdo'});
  assert.deepEqual(card.agent,Ads);
  assert.equal(card.runs.at(-1).agent.name,'Ads');
 } finally { await fake.close(); }
});

// #4863: the Engine's own tick starts a reviewer between the pass's read of the Card and its completion, which then closes
// that reviewer's Run with the person's summary. `meetsReviewer` plays the tick just before each pass until it is ended.
const meetsReviewer=kanban=>{
 const status=kanban.status;
 kanban.status=function(card,to,fields) { if(to==='done') this.claimReview(card,companyProfile); return status.call(this,card,to,fields); };
 return ()=>{ kanban.status=status; };
};
test('a pass the Engine\'s own tick met with a new reviewer is the person\'s, in the review, the Activity and the Run', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  const passes=meetsReviewer(kanban);
  assert.deepEqual(await passCard(reader(),{company,person:omar,card:id}),{state:'passed'});
  const read=async()=>(await readCompanyCard(reader({name:'Someone else'}),{company,card:id})).card;
  const card=await read();
  assert.deepEqual(card.symbol,{kind:'passed'});
  assert.equal(card.summary,'Wrote the article, 1,850 words.');
  assert.deepEqual(card.review,{state:'passed',by:{person:'Omar Abdo'},text:null,at:card.review.at});
  const passed=card.activity.find(event=>event.kind==='passed');
  assert.deepEqual([passed.agent,passed.by],[null,'Omar Abdo']);
  assert.deepEqual(card.runs.map(run=>[run.state,run.agent,run.by??null,run.summary]),[['review',Ads,null,'Wrote the article, 1,850 words.'],['passed',null,{person:'Omar Abdo'},'Wrote the article, 1,850 words.']]);
  // Opened again, handed in again and passed by a reviewer that copies the line: that pass is the Agent's, the first one still the person's.
  passes();
  kanban.status(id,'ready');
  kanban.dispatch();
  kanban.requestReview(id,'Fixed the price.');
  kanban.claimReview(id,companyProfile);
  kanban.reviewerPasses(id,'Looks right.\n\nPassed by Omar Abdo');
  const again=await read();
  assert.deepEqual(again.review.by,{agent:Lead});
  assert.equal(again.summary,'Looks right.\n\nPassed by Omar Abdo');
  assert.deepEqual(again.activity.filter(event=>event.kind==='passed').map(event=>[event.agent,event.by??null]),[[null,'Omar Abdo'],[Lead,null]]);
 } finally { await fake.close(); }
});

test('a pass a new reviewer met names its person whatever spaces their name holds', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  meetsReviewer(kanban);
  assert.deepEqual(await passCard(reader({name:'Omar  Abdo'}),{company,person:omar,card:id}),{state:'passed'});
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(card.review.by,{person:'Omar Abdo'});
 } finally { await fake.close(); }
});

// The Engine's times are whole seconds, so a pass and the comment that signs it share one.
test('an Agent\'s earlier pass that copied the line stays the Agent\'s once the person passes the Card themselves', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  kanban.claimReview(id,companyProfile);
  kanban.reviewerPasses(id,'Looks right.\n\nPassed by Omar Abdo');
  kanban.status(id,'ready');
  kanban.dispatch();
  kanban.requestReview(id,'Fixed the price.');
  meetsReviewer(kanban);
  assert.deepEqual(await passCard(reader(),{company,person:omar,card:id}),{state:'passed'});
  const done=kanban.events.filter(event=>event.task_id===id&&event.kind==='completed').at(-1);
  kanban.comments.at(-1).created_at=done.created_at;
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(card.review.by,{person:'Omar Abdo'});
  assert.deepEqual(card.activity.filter(event=>event.kind==='passed').map(event=>[event.agent,event.by??null]),[[Lead,null],[null,'Omar Abdo']]);
 } finally { await fake.close(); }
});

test('a pass whose Run cannot be read after it is signed all the same', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  meetsReviewer(kanban);
  const detail=kanban.detail; let lost=false;
  kanban.detail=function(card) { if(!lost&&this.tasks.find(task=>task.id===card)?.status==='done') { lost=true; return null; } return detail.call(this,card); };
  assert.deepEqual(await passCard(reader(),{company,person:omar,card:id}),{state:'passed'});
  assert.equal(lost,true);
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(card.review.by,{person:'Omar Abdo'});
 } finally { await fake.close(); }
});

test('a pass no reviewer met leaves no comment, as its Run already names no Agent', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  assert.deepEqual(await passCard(reader(),{company,person:omar,card:handedIn(kanban)}),{state:'passed'});
  assert.deepEqual(kanban.comments,[]);
 } finally { await fake.close(); }
});

test('a reviewing Agent that returns or passes the work is named the same way, and a line it writes names no person', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  kanban.claimReview(id,companyProfile);
  kanban.reviewerReturns(id,'The price in paragraph two is wrong.');
  let {card}=await readCompanyCard(reader(),{company,card:id});
  assert.equal(card.column,'ready');
  assert.deepEqual(card.symbol,{kind:'sentBack'});
  assert.deepEqual(card.review,{state:'sentBack',by:{agent:Lead},text:'The price in paragraph two is wrong.',at:card.review.at});
  assert.deepEqual(card.agent,Ads);
  const back=card.activity.at(-1);
  assert.deepEqual([back.kind,back.agent],['changes_requested',Lead]);
  assert.deepEqual(card.runs.at(-1).state,'sentBack');
  // Its Agent goes on and hands it in again; the reviewing Agent passes it, in words that look like a person's line.
  kanban.dispatch();
  kanban.requestReview(id,'Fixed the price.');
  kanban.claimReview(id,companyProfile);
  kanban.reviewerPasses(id,'Looks right.\n\nPassed by Omar Abdo');
  ({card}=await readCompanyCard(reader(),{company,card:id}));
  assert.deepEqual(card.symbol,{kind:'passed'});
  assert.deepEqual(card.review,{state:'passed',by:{agent:Lead},text:null,at:card.review.at});
  assert.equal(card.summary,'Looks right.\n\nPassed by Omar Abdo');
  const passed=card.activity.at(-1);
  assert.deepEqual([passed.kind,passed.agent,passed.by??null],['passed',Lead,null]);
  assert.deepEqual(card.runs.at(-1).state,'passed');
 } finally { await fake.close(); }
});

test('a return whose reason was saved but whose Card left its review meanwhile says so, and the comment stays', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  // The Card is reopened and made to wait for another just after this return reads it, so the move back is refused.
  const racing=reader();
  const from=racing.from;
  racing.from=table=>{ if(table==='people') if(!kanban.links.length) { kanban.move(id,'ready'); kanban.link(kanban.task({title:'Pricing page',status:'todo',assignee:profileOf(ads)}).id,id); } return from(table); };
  const answer=await sendBackCard(racing,{company,person:omar,card:id,reason:'Shorter headline.'});
  assert.deepEqual(answer,{state:'notInReview',commented:true});
  assert.deepEqual(kanban.comments.map(comment=>[comment.author,comment.body]),[['Omar Abdo','Shorter headline.']]);
 } finally { await fake.close(); }
});

// #4852: the Engine's own tick starts a reviewer between the return's read of the Card and its move. The move then only
// ends that reviewer's Run, answers 200 and leaves the Card in review. `starts` plays the tick just before each move.
const startsReviewer=(kanban,starts)=>{
 const status=kanban.status;
 kanban.status=function(id,to,fields) { if(to==='ready'&&starts-->0) this.claimReview(id,companyProfile); return status.call(this,id,to,fields); };
};

test('a return the Engine\'s own tick met with a new reviewer still sends the Card back, with one comment, under the person\'s name', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  startsReviewer(kanban,2);
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:id,reason:'Shorter headline.'}),{state:'sentBack'});
  assert.deepEqual(kanban.comments.map(comment=>[comment.author,comment.body]),[['Omar Abdo','Shorter headline.']]);
  // Back on the Agent that did the work, whose next Run is given the reason; no reviewer is left on it.
  const task=kanban.tasks.find(found=>found.id===id);
  assert.deepEqual([task.status,task.assignee],['running',profileOf(ads)]);
  assert.match(kanban.prompts.at(-1).prompt,/comment from worker `Omar Abdo`:\nShorter headline\./);
  assert.deepEqual(kanban.runs.filter(run=>run.task_id===id&&run.ended_at==null).map(run=>run.profile),[profileOf(ads)]);
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(card.review,{state:'sentBack',by:{person:'Omar Abdo'},text:'Shorter headline.',at:card.review.at});
  const back=card.activity.find(event=>event.kind==='review_reopened');
  assert.deepEqual([back.agent,back.by],[null,'Omar Abdo']);
 } finally { await fake.close(); }
});

test('a reviewer started again right after the move was turned back is stopped before the next move', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  startsReviewer(kanban,1);
  // The next tick lands as the first move's answer leaves, so the Card is read `running` under a second reviewer.
  const status=kanban.status; let ticked=false;
  kanban.status=function(card,to,fields) { const refused=status.call(this,card,to,fields); if(!ticked) { ticked=true; this.claimReview(card,companyProfile); } return refused; };
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:id,reason:'Shorter headline.'}),{state:'sentBack'});
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(card.review.by,{person:'Omar Abdo'});
  assert.deepEqual(card.runs.map(run=>[run.state,run.agent.name]).slice(-2),[['stopped','Lead'],['running','Ads']]);
 } finally { await fake.close(); }
});

test('a reviewer that passes the Card just before it would be stopped keeps its pass: the return says the Card left its review', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  startsReviewer(kanban,1);
  const status=kanban.status;
  kanban.status=function(card,to,fields) { const refused=status.call(this,card,to,fields); this.claimReview(card,companyProfile); return refused; };
  const reclaim=kanban.reclaim;
  kanban.reclaim=function(card,reason) { this.reviewerPasses(card,'Looks right.'); return reclaim.call(this,card,reason); };
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:id,reason:'Shorter headline.'}),{state:'notInReview',commented:true});
  assert.equal(kanban.tasks.find(found=>found.id===id).status,'done');
 } finally { await fake.close(); }
});

test('a Card moved back later, with no word, is not named the return of the person an earlier one was turned back for', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  const status=kanban.status;
  startsReviewer(kanban,Infinity);
  assert.equal((await sendBackCard(reader(),{company,person:omar,card:id,reason:'Shorter headline.'})).state,'failed');
  kanban.status=status;
  for(const row of kanban.events) if(row.task_id===id) row.created_at-=3600;
  kanban.status(id,'ready');
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual([card.review.state,card.review.by],['sentBack',null]);
 } finally { await fake.close(); }
});

// #4863: a return every move of which was turned back never went through, so a plain move just after it is no one's return.
test('a Card moved back with no word just after a return that was turned back every time names no one', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  const status=kanban.status;
  startsReviewer(kanban,Infinity);
  assert.equal((await sendBackCard(reader(),{company,person:omar,card:id,reason:'Shorter headline.'})).state,'failed');
  kanban.status=status;
  kanban.status(id,'ready');
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual([card.review.state,card.review.by,card.review.text],['sentBack',null,null]);
  const back=card.activity.find(event=>event.kind==='review_reopened');
  assert.deepEqual([back.agent,back.by??null],[null,null]);
 } finally { await fake.close(); }
});

test('a return the Engine keeps turning back says it did not go through, never sent back, and its comment is written once', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  const ticks=kanban.ticks;
  startsReviewer(kanban,Infinity);
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:id,reason:'Shorter headline.'}),{state:'failed',commented:true});
  assert.equal(kanban.tasks.find(found=>found.id===id).status,'review');
  assert.equal(kanban.ticks,ticks,'no tick is asked, which would only start another reviewer');
  assert.equal(kanban.patches.filter(patch=>patch.id===id).length,3);
  assert.deepEqual(kanban.comments.map(comment=>[comment.author,comment.body]),[['Omar Abdo','Shorter headline.']]);
 } finally { await fake.close(); }
});

test('a return that lands on a Card its Agent took up at once, or that waits for another, is sent back and stops no one', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  // The Engine's tick gives the Card to its Agent before the move's answer is read: `running`, by the Agent, not a reviewer.
  const taken=handedIn(kanban);
  const status=kanban.status;
  kanban.status=function(id,to,fields) { const refused=status.call(this,id,to,fields); if(id===taken) this.dispatch(); return refused; };
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:taken,reason:'Shorter headline.'}),{state:'sentBack'});
  assert.equal(kanban.runs.some(run=>run.task_id===taken&&run.outcome==='reclaimed'),false,'the Agent\'s new Run goes on');
  // One that waits for a Card not done lands in `todo`: back with its Agent, who starts once that Card is done.
  const waiting=handedIn(kanban,'Meta campaign');
  kanban.link(kanban.task({title:'Pricing page',status:'blocked',assignee:profileOf(ads)}).id,waiting);
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:waiting,reason:'Shorter headline.'}),{state:'sentBack'});
  assert.equal(kanban.tasks.find(found=>found.id===waiting).status,'todo');
 } finally { await fake.close(); }
});

test('a Card that waits on no review is neither passed nor sent back, and one of an Agent hidden from the person is missing', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const working=kanban.task({title:'December ad copy',status:'running',assignee:profileOf(ads)}).id;
  const asking=kanban.task({title:'Webinar invite',status:'blocked',assignee:profileOf(ads)}).id;
  const hidden=kanban.task({title:'SEO keywords',status:'ready',assignee:profileOf(seo)}).id;
  kanban.requestReview(hidden,'Done.');
  // A Card done without a review was never passed.
  const done=kanban.task({title:'Weekly report',status:'done',assignee:profileOf(ads)}).id;
  for(const card of [working,asking,done]) {
   assert.deepEqual(await passCard(reader(),{company,person:omar,card}),{state:'notInReview'});
   assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card,reason:'No.'}),{state:'notInReview'});
  }
  assert.deepEqual(await passCard(reader(),{company,person:omar,card:hidden}),{state:'missing'});
  assert.deepEqual(await sendBackCard(reader(),{company,person:omar,card:hidden,reason:'No.'}),{state:'missing'});
  assert.deepEqual(await passCard(reader(),{company,person:omar,card:'t_00000000'}),{state:'missing'});
  assert.deepEqual(writes(fake),[]);
  const {card}=await readCompanyCard(reader(),{company,card:done});
  assert.deepEqual([card.symbol,card.review],[null,null]);
 } finally { await fake.close(); }
});

test('no word of the Card window\'s catalogue, or of a board symbol\'s name, says Approval or Version', async () => {
 const { readFile } = await import('node:fs/promises');
 const card=JSON.parse(await readFile(new URL('../lib/messages/card-window.en.json',import.meta.url),'utf8'));
 const symbols=Object.entries(appMessages).filter(([key])=>/^sym[A-Z]/.test(key));
 assert.ok(symbols.some(([key])=>key==='symPassed'));
 for(const [key,value] of [...Object.entries(card),...symbols]) assert.doesNotMatch(String(value),/approv|version/i,key);
});

// #1357: a restore completes a done Card again on the Engine; a person's pass still reads as theirs after it.
test('a Card a person passed, archived and restored, still reads as that person\'s pass', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=handedIn(kanban);
  assert.deepEqual(await passCard(reader(),{company,person:omar,card:id}),{state:'passed'});
  const {card:before}=await readCompanyCard(reader(),{company,card:id});
  const engine=await companyEngine(company);
  assert.equal((await engine.board.archive(id)).state,'archived');
  assert.deepEqual(await engine.board.restore(id,{resume:true}),{state:'restored',was:'done'});
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(card.symbol,{kind:'passed'});
  assert.equal(card.summary,'Wrote the article, 1,850 words.');
  assert.deepEqual(card.review,{...before.review,at:card.review.at});
  assert.deepEqual(card.runs,before.runs);
  assert.deepEqual(card.activity.map(event=>[event.kind,event.by??null]).slice(-3),[['passed','Omar Abdo'],['archived',null],['restored',null]]);
 } finally { await fake.close(); }
});
