import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { answerWindow, namedAnswers } from '../lib/team-chat-answers.mjs';

// #2834, ADR 0041 items 6 and 7: a Team chat's past question and Permission request are drawn from the Bot Chat's session as
// settled cards once the Turn moved on, for a reload and for a Member who opens the chat later, and each names who answered it
// from the rows gtmworks keeps (team_chat_answers), joined to the card by the moment since the session's rows carry no prompt id.
// The reader imports its neighbours without `.ts`, as Next resolves them, and `server-only` is Next's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {drawn,answeredNames}=await import('../lib/team-chat.ts');
const {teamFiles}=await import('../lib/team-chat-files.ts');

const start=Date.UTC(2026,11,12,10,0,0)/1000;
let row=0;
const at=(seconds)=>({id:++row,timestamp:start+seconds});
const person=(text,seconds)=>({role:'user',content:`Message from Mona: ${text}`,...at(seconds)});
const call=(id,name,args,seconds)=>({role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id,type:'function',function:{name,arguments:JSON.stringify(args)}}],...at(seconds)});
const result=(id,name,content,seconds)=>({role:'tool',tool_call_id:id,tool_name:name,content:JSON.stringify(content),...at(seconds)});
const reply=(text,seconds)=>({role:'assistant',content:text,finish_reason:'stop',...at(seconds)});
const iso=seconds=>new Date((start+seconds)*1000).toISOString();
const read=(session,newest=true)=>{ const waits=new Map(); const messages=drawn({messages:session,context:session,from:0,newest,names:new Map(),agentName:'Lead',agents:new Map(),waits,files:teamFiles('co-test')}); return {messages,waits}; };
const cardOf=message=>message.cards?.[0]?.kind==='reply'?message.cards[0].card:null;
const shown=messages=>messages.map(message=>{ const card=cardOf(message); return card?`${card.kind} ${card.kind==='question'?card.question:(card.description||'(no reason)')}: ${card.state}${card.state==='answered'?` ${card.answer}`:''}${card.state==='decided'?` ${card.choice}`:''}${message.answeredBy?` · ${message.answeredBy}`:''}`:`${message.author} ${message.body}`; });
// A database that answers the read of who answered with these rows, as team_chat_answers_since does.
const rows=answers=>({calls:[],async rpc(name,args) { this.calls.push({name,args}); return name==='team_chat_answers_since'?{data:answers.map(([seconds,name])=>({prompt_id:`p${seconds}`,answered_at:iso(seconds),name})),error:null}:{data:null,error:{message:'unexpected'}}; }});

const turn=()=>[
 person('pick a plan and clean up',0),
 call('q1','clarify',{question:'Which plan?',choices:['Starter','Team']},5),
 result('q1','clarify',{responses:[{question:'Which plan?',choices_offered:['Starter','Team'],status:'answered',user_response:'Team'}],outcome:'submitted'},40),
 call('t1','terminal',{command:'rm -rf /work/old'},45),
 result('t1','terminal',{output:'',exit_code:0,error:null,approval:'Command required approval (delete in root path) and was approved by the user.'},70),
 call('t2','terminal',{command:'rm -rf /work/older'},75),
 result('t2','terminal',{output:'',exit_code:-1,error:'BLOCKED: Command denied by user. The user has NOT consented.',status:'blocked'},90),
 call('t3','terminal',{command:'rm -rf /work/oldest'},95),
 result('t3','terminal',{output:'',exit_code:-1,error:'BLOCKED: Command timed out without user response. Silence is not consent.',status:'blocked'},400),
 reply('Done: Team, and the old folder is gone.',405),
];

test('after its Turn, an answered question and a Permission request allowed or denied are drawn settled where they were asked, and one nobody answered closed',()=>{
 const {messages}=read(turn());
 assert.deepEqual(shown(messages),[
  'person pick a plan and clean up',
  'question Which plan?: answered Team',
  'permission delete in root path: allowed',
  'permission (no reason): decided deny',
  'permission (no reason): closed',
  'agent Done: Team, and the old folder is gone.',
 ]);
 const allowed=cardOf(messages[2]);
 assert.equal(allowed.command,'rm -rf /work/old','the command asked for is the card\'s');
 assert.equal(allowed.at,iso(70),'allowed when its result came');
 assert.equal(cardOf(messages[3]).title,'','a command is never the title');
});

test('the Engine\'s own auto-approval and a block that asked nobody draw no card and take no name, even with an answer near',async()=>{
 const session=[
  person('write the document',0),
  call('s1','terminal',{command:'cat > /work/doc <<EOF\nhello\nEOF'},5),
  result('s1','terminal',{output:'',exit_code:0,error:null,approval:'Command was flagged (script execution via heredoc) and auto-approved by smart approval.'},10),
  call('s2','terminal',{command:'rm -rf /work/old'},15),
  result('s2','terminal',{output:'',exit_code:0,error:null,approval:'Command was flagged (delete in root path) and auto-approved by the command_allowlist entry `rm` in config.yaml.'},20),
  call('s3','terminal',{command:'curl http://example.test'},25),
  result('s3','terminal',{output:'',exit_code:-1,error:"BLOCKED: this command matches the user-defined deny rule 'curl' (approvals.deny in config.yaml). It cannot be executed via the agent.",status:'blocked'},30),
  call('s4','terminal',{command:'rm -rf /work/scheduled'},35),
  result('s4','terminal',{output:'',exit_code:-1,error:'BLOCKED: Command flagged as dangerous (delete in root path) but cron jobs run without a user present to approve it.',status:'blocked'},40),
  call('s5','read_file',{path:'/work/doc'},45),
  result('s5','read_file',{error:'BLOCKED: You have read this exact file region 4 times in a row. The content has NOT changed.',already_read:4},50),
  reply('Done.',55),
 ];
 const {messages,waits}=read(session);
 assert.deepEqual(shown(messages),['person write the document','agent Done.']);
 assert.deepEqual([...waits.values()],[],'no Permission request waited');
 const named=await answeredNames(rows([[12,'Omar'],[22,'Nour'],[32,'Karim'],[42,'Mona'],[52,'Omar']]),{company:'c',agent:'a',session:'s',messages,waits,older:false,newer:false});
 assert.ok(named.every(message=>!message.answeredBy),'no Member is named beside a request nobody was asked');
});

test('a person\'s denial of an execute_code script, and every asked-again refusal form, are drawn settled as they ended',()=>{
 const session=[
  person('run and withdraw',0),
  call('e1','execute_code',{code:'print(1)'},5),
  result('e1','execute_code',{error:'BLOCKED: execute_code script denied by user. The user has NOT consented to running this code.',status:'blocked'},10),
  call('c1','terminal',{command:'ls'},15),
  result('c1','terminal',{error:'BLOCKED: User denied this command. The user has NOT consented to this action.',status:'blocked'},20),
  call('a1','publish',{},25),
  result('a1','publish',{error:"BLOCKED: User denied this potentially dangerous action (matched 'publish'). Do NOT retry.",status:'blocked'},30),
  call('w1','terminal',{command:'rm -rf /work/x'},35),
  result('w1','terminal',{error:'BLOCKED: Command approval was withdrawn before the user answered (the session ended). The user has NOT consented to this action.',status:'blocked'},40),
  reply('Stopped.',45),
 ];
 const {messages,waits}=read(session);
 assert.deepEqual(shown(messages),[
  'person run and withdraw',
  'permission (no reason): decided deny',
  'permission (no reason): decided deny',
  'permission (no reason): decided deny',
  'permission (no reason): closed',
  'agent Stopped.',
 ]);
 assert.deepEqual([...waits.values()].map(wait=>wait.settled),[true,true,true,false]);
});

test('a plugin\'s request a person refused says what was refused from its call: the App, and an issue\'s repository and number; a command\'s reads as before (#5057)',()=>{
 const refused={error:'BLOCKED: Action denied by user. The user has NOT consented to this action. Do NOT retry it.',status:'blocked'};
 const asked=(id,name,args,seconds)=>[call(id,name,args,seconds),result(id,name,refused,seconds+1)];
 const session=[
  person('start the builds',0),
  ...asked('g1','mcp__github__issue_write',{owner:'acme',repo:'site',issue_number:812,labels:['ready']},5),
  ...asked('g2','mcp__github__issue_write',{parent_owner:'acme',parent_repo:'site',parent_issue_number:'807',title:'New'},10),
  // The Engine's bridge carries the call inside its own (#1453).
  ...asked('g3','tool_call',{name:'mcp__github__add_issue_comment',arguments:{owner:'acme',repo:'site',issue_number:813}},15),
  // Several calls refused as one: named when they ask the same, and not by the first of them.
  ...asked('g4','tool_call',{calls:[{name:'mcp__github__issue_write',arguments:{owner:'acme',repo:'site',issue_number:814}},{name:'mcp__meta_page__publish',arguments:{}}]},17),
  ...asked('m1','mcp__meta_page__publish',{message:'hi'},20),
  ...asked('o1','mcp__our_shop__sell',{owner:'a\nb',repo:'c',issue_number:1},25),
  ...asked('t1','terminal',{command:'rm -rf /work/old'},30),
  reply('Nothing was started.',35),
 ];
 const {messages}=read(session);
 assert.deepEqual(shown(messages).slice(1,-1),[
  'permission GitHub: acme/site#812: decided deny',
  'permission GitHub: acme/site#807: decided deny',
  'permission GitHub: acme/site#813: decided deny',
  'permission (no reason): decided deny',
  'permission Meta Page: decided deny',
  'permission our_shop: decided deny',
  'permission (no reason): decided deny',
 ]);
 assert.equal(cardOf(messages[7]).command,'rm -rf /work/old','a command is drawn as today: its row, under "Run a command"');
});

test('a question the Turn still waits on is the live read\'s card alone, and a call that asked nobody draws none',()=>{
 const session=[person('pick',0),call('q1','clarify',{question:'Which plan?',choices:['Starter','Team']},5)];
 assert.deepEqual(shown(read(session).messages),['person pick']);
 const plain=[person('list',0),call('s1','skills_list',{},1),result('s1','skills_list',{skills:[]},2),reply('None.',3)];
 assert.deepEqual(shown(read(plain).messages),['person list','agent None.']);
});

test('who answered each is read from the rows since the first card and joined by the moment; a card no row names is drawn with no name',async()=>{
 const {messages,waits}=read(turn());
 assert.deepEqual([...waits.values()].map(wait=>wait.settled),[true,true,true,false],'the answered question, the request allowed and the one denied may be named; the closed one takes part and names nobody');
 // Omar answered the question 1 s after the Engine took it; Nour allowed the first command; the denial came from elsewhere.
 const db=rows([[41,'Omar'],[69,'Nour']]);
 const named=await answeredNames(db,{company:'c',agent:'a',session:'s',messages,waits,older:false,newer:false});
 assert.deepEqual(shown(named).slice(1,5),[
  'question Which plan?: answered Team · Omar',
  'permission delete in root path: allowed · Nour',
  'permission (no reason): decided deny',
  'permission (no reason): closed',
 ]);
 assert.deepEqual(db.calls,[{name:'team_chat_answers_since',args:{c:'c',agent:'a',since:new Date((start+5)*1000-answerWindow).toISOString(),session:'s'}}],'one read, of the page\'s session (#3122), from the first card\'s ask less the window');
});

test('a read of who answered that fails leaves every card unnamed',async()=>{
 const {messages,waits}=read(turn());
 const named=await answeredNames({async rpc() { return {data:null,error:{message:'down'}}; }},{company:'c',agent:'a',session:'s',messages,waits,older:false,newer:false});
 assert.ok(named.every(message=>!message.answeredBy));
});

test('an answer is joined to the card whose wait holds it, nearest first, never to a neighbour that no row names',()=>{
 const cards=[{id:1,from:iso(0),to:iso(30)},{id:2,from:iso(31),to:iso(60)}];
 assert.deepEqual([...namedAnswers(cards,[{at:iso(45),name:'Omar'}])],[[2,'Omar']],'inside the second card\'s wait');
 assert.deepEqual([...namedAnswers(cards,[{at:iso(30.5),name:'Omar'}])],[],'equally near both: neither');
 assert.deepEqual([...namedAnswers([{id:1,from:iso(0),to:iso(10)}],[{at:iso(10+90),name:'Omar'}])],[[1,'Omar']],'kept a minute and a half after the result');
 assert.deepEqual([...namedAnswers([{id:1,from:iso(0),to:iso(10)}],[{at:iso(10+91),name:'Omar'}])],[],'but no later');
 assert.deepEqual([...namedAnswers(cards,[{at:iso(5),name:'Omar'},{at:iso(50),name:'Nour'}])],[[1,'Omar'],[2,'Nour']],'each answer names one card');
 assert.deepEqual([...namedAnswers(cards,[{at:'no time',name:'Omar'},{at:iso(5),name:''}])],[],'a row with no time or no name names nothing');
});

test('a page with earlier or later messages unread names no answer near its edge',()=>{
 const cards=[{id:1,from:iso(0),to:iso(10)}];
 assert.deepEqual([...namedAnswers(cards,[{at:iso(5),name:'Omar'}],{from:Date.parse(iso(60))})],[],'an answer before the page\'s reach may be an older card\'s');
 assert.deepEqual([...namedAnswers(cards,[{at:iso(5),name:'Omar'}],{to:Date.parse(iso(4))})],[],'one after it a newer card\'s');
});

test('a card nobody answered keeps the answer nearest it from naming the card beside it, and names nobody itself',async()=>{
 // The request closed with nobody's answer at 95–400 s; a Member's answer kept at 396 s (it reached the Engine as the wait ended)
 // is that card's, never the reply's neighbour answered elsewhere just after.
 const session=[...turn().slice(0,-1),
  call('q2','clarify',{question:'Post it now?',choices:['Yes','No']},401),
  result('q2','clarify',{responses:[{question:'Post it now?',choices_offered:['Yes','No'],status:'answered',user_response:'Yes'}],outcome:'submitted'},410),
  reply('Posted.',412)];
 const {messages,waits}=read(session);
 const named=await answeredNames(rows([[396,'Omar']]),{company:'c',agent:'a',session:'s',messages,waits,older:false,newer:false});
 assert.deepEqual(shown(named).slice(4,6),['permission (no reason): closed','question Post it now?: answered Yes'],'neither the closed card nor the next one is named');
});
