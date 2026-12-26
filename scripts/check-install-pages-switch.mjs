// The work in progress and the people of the pages' switch proof (#4495, ./ci.sh install pages-switch), on a real install:
// everything here goes through the install's own gateway, as a person's browser does, while the area runs the updater beside
// it (scripts/ci-install-check.sh pages_switch). One run of it lives through a whole switch and is asked over a loopback
// port what it saw. It prints ids of synthetic fixtures, counts and times; never a key or a cookie.
// Every request, phase and closed socket is kept in an evidence file (#5322) from the first one on, so a run that fails
// leaves it too; what is printed of the journeys is read back from it (scripts/pages-switch-evidence.mjs). The file holds
// times, statuses, phases, build names and the names of the faults, never what an error said, a message or an address.
//
//   model                 the fake model, in a container on the Engine's network: it writes a reply a word at a time
//   people                the people, their open tabs and their work, until it is asked for its `report`
//     GET /state                the phases of the switch it saw, and what it has begun
//     GET /begin                answers once the same work has run long enough with no switch (the control)
//     GET /check?build=<id>     after a switch: every journey judged; `build` the one new visits must get
//     GET /remove               the Member is taken off the board and the Company; what their open tab may still do
//     GET /close                every tab opened before the switch is closed
//     GET /write?text=<text>    one more comment, through the gateway; GET /has?text=<text> whether it is there
//   APP_ORIGIN, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, SWITCH_STATE (the state file), SWITCH_MODEL (its address),
//   SWITCH_EVIDENCE (the evidence file), SWITCH_REVISION (the commit under proof), SWITCH_BUILD (the build it moves to)
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';

const [mode]=process.argv.slice(2);
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const until=async(what,seconds,test)=>{ const end=Date.now()+seconds*1000; for(;;) { const got=await test(); if(got) return got; assert.ok(Date.now()<end,`${what} within ${seconds} seconds`); await sleep(250); } };
const bodyOf=async request=>{ let raw=''; for await(const part of request) raw+=part; return raw; };

if(mode==='model') {
 // A line of the newest user message says what to answer: WORDS <count> <ms> <token> writes that many words of the token one
 // at a time; RUN <command> asks for the terminal once, then answers REPLY's words; anything else, `fine`.
 const asked=[];
 const text=message=>typeof message?.content==='string'?message.content:Array.isArray(message?.content)?message.content.map(part=>part?.text??'').join('\n'):'';
 createServer(async(request,response)=>{
  if(request.url==='/asked') { response.end(JSON.stringify(asked)); return; }
  const body=JSON.parse(await bodyOf(request)||'{}');
  const messages=body.messages??[]; const at=messages.findLastIndex(message=>message.role==='user');
  const said=text(messages[at]); const done=messages.slice(at+1).filter(message=>message.role==='tool').length;
  if(body.tools?.length) asked.push({said:said.slice(0,2000),done});
  const line=name=>said.split('\n').map(one=>one.trim()).find(one=>one.startsWith(`${name} `))?.slice(name.length+1);
  const [count,ms,token]=(line('WORDS')??'').split(' ');
  const command=line('RUN');
  const base={id:'fake',object:body.stream?'chat.completion.chunk':'chat.completion',created:0,model:body.model}, usage={prompt_tokens:20,completion_tokens:8,total_tokens:28};
  const call=body.tools?.length&&command&&!done?{id:'call_1',type:'function',function:{name:'terminal',arguments:JSON.stringify({command})}}:null;
  const reply=line('REPLY')??'fine';
  if(!body.stream) { response.setHeader('content-type','application/json'); response.end(JSON.stringify({...base,choices:[{index:0,message:call?{role:'assistant',content:null,tool_calls:[call]}:{role:'assistant',content:reply},finish_reason:call?'tool_calls':'stop'}],usage})); return; }
  response.writeHead(200,{'content-type':'text/event-stream'});
  const chunk=(delta,finish_reason=null)=>response.write(`data: ${JSON.stringify({...base,choices:[{index:0,delta,finish_reason}]})}\n\n`);
  if(call) chunk({role:'assistant',tool_calls:[{index:0,...call}]});
  else if(body.tools?.length&&count) for(let word=1;word<=Number(count)&&!response.destroyed;word++) { chunk({role:'assistant',content:`${token}-${word} `}); await sleep(Number(ms)); }
  else chunk({role:'assistant',content:reply});
  chunk({},call?'tool_calls':'stop'); response.write(`data: ${JSON.stringify({...base,choices:[],usage})}\n\n`); response.end('data: [DONE]\n\n');
 }).listen(8080,'0.0.0.0');
} else {
 const { chromium }=await import('playwright');
 const { controlMs, totals }=await import('./pages-switch-evidence.mjs');
 const origin=process.env.APP_ORIGIN, anon=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, service=process.env.SUPABASE_SERVICE_ROLE_KEY;
 const asService={apikey:service,authorization:`Bearer ${service}`,'content-type':'application/json'};
 const call=async(method,path,{cookie='',body,headers={},timeout=20000}={})=>{
  const answer=await fetch(`${origin}${path}`,{method,redirect:'manual',signal:AbortSignal.timeout(timeout),headers:{...cookie?{cookie}:{},origin,...headers,...body===undefined?{}:{'content-type':'application/json'}},...body===undefined?{}:{body:JSON.stringify(body)}});
  const text=await answer.text(); let read=text; try { read=text?JSON.parse(text):null; } catch { /* a page */ }
  return {status:answer.status,body:read,text};
 };
 const made=async(what,asked)=>{ const answer=await asked; assert.ok(answer.status<300,`${what}: HTTP ${answer.status} ${answer.text.slice(0,200)}`); return answer.body; };
 const cookieName='sb-gtmworks-auth-token';
 const signIn=async(email,password)=>{ const session=await made('sign in',call('POST','/auth/v1/token?grant_type=password',{headers:{apikey:anon},body:{email,password}})); return {person:session.user.id,cookie:`${cookieName}=base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`,token:session.access_token}; };
 const asked=async()=>(await fetch(`${process.env.SWITCH_MODEL}/asked`)).json();

 // ---- The people, the board and the Agent --------------------------------------------------------------------------
 const admin=await signIn('proxy-owner@example.com','proxy-owner-password');
 const [{company,companies:{slug}}]=await made('the Company',call('GET',`/rest/v1/members?select=company:company_id,companies(slug)&person_id=eq.${admin.person}&role=eq.owner&removed_at=is.null&limit=1`,{headers:asService}));
 // First run's one question, which stands over every page of the Owner's until it is answered.
 await made('the Owner works with a team',call('POST','/rest/v1/rpc/choose_work_mode',{headers:{apikey:anon,authorization:`Bearer ${admin.token}`},body:{c:company,mode:'team'}}));
 const memberEmail=`switch-${randomBytes(4).toString('hex')}@example.com`, memberSecret=`switch-${randomBytes(8).toString('hex')}`;
 const {id:memberId}=await made('the Member',call('POST','/auth/v1/admin/users',{headers:asService,body:{email:memberEmail,password:memberSecret,email_confirm:true}}));
 await made('the Member\'s person',call('POST','/rest/v1/people',{headers:{...asService,Prefer:'resolution=ignore-duplicates'},body:{id:memberId,name:'Switch member'}}));
 await made('the Member in the Company',call('POST','/rest/v1/members',{headers:asService,body:{company_id:company,person_id:memberId,role:'contributor'}}));
 const member=await signIn(memberEmail,memberSecret);
 const plan=`/c/${slug}/plan/addon/api`;
 const board=(await made('a board',call('POST',`${plan}/boards`,{cookie:admin.cookie,body:{name:'Switch proof'}}))).id;
 const lists=[]; for(const name of ['Ideas','Doing']) lists.push((await made('a list',call('POST',`${plan}/boards/${board}/lists`,{cookie:admin.cookie,body:{name}}))).id);
 const cardNamed=async name=>(await made('a card',call('POST',`${plan}/lists/${lists[0]}/cards`,{cookie:admin.cookie,body:{name}}))).id;
 const card=await cardNamed('Moved in the switch');
 assert.equal((await call('GET',`${plan}/me`,{cookie:member.cookie})).status,200,'the Member opens the Plan board');
 await made('the Member on the board',call('POST',`${plan}/boards/${board}/members`,{cookie:admin.cookie,body:{person:member.person,role:'member'}}));
 // Each reminder is told to the Member in the bell and by an email of its own moments later.
 await made('the Member is emailed at once',call('PUT',`${plan}/email`,{cookie:member.cookie,body:{frequency:'instantly'}}));
 const agent=(await until('the main Agent',120,async()=>(await call('GET',`/rest/v1/hermes_agents?select=id,name,profile,is_default&company_id=eq.${company}`,{headers:{apikey:anon,authorization:`Bearer ${admin.token}`}})).body.find(one=>one.is_default)));

 // ---- What is under way: a reply being written, a request that waits, a queued job, open tabs, reminders ---------------
 const tag=randomBytes(3).toString('hex');
 const now=()=>Math.round(performance.now()*10)/10;
 /** @type {import('./pages-switch-evidence.mjs').Evidence} */
 const evidence={revision:process.env.SWITCH_REVISION||null,builds:{before:null,after:process.env.SWITCH_BUILD||null},to:0,judged:false,phases:[],journeys:{},sockets:[],faults:[]};
 const phases=evidence.phases, phaseNow=()=>phases.at(-1)?.name??'setup'; const moments={};
 // Written whole beside the file, then put in its place: a run stopped at any moment leaves a file that can be read.
 let recording=true, keeping=Promise.resolve();
 const keep=()=>{ if(recording) evidence.to=now(); const text=`${JSON.stringify(evidence)}\n`, path=process.env.SWITCH_EVIDENCE;
  return keeping=keeping.catch(()=>{}).then(async()=>{ await writeFile(`${path}.next`,text); await rename(`${path}.next`,path); }); };
 // The open sockets of the tabs: one that closes while its tab stays where it is was closed on it.
 const moved=new Set();
 const socketsOf=(tab,page)=>page.on('websocket',socket=>{ if(moved.has(tab)) return; const one={tab,opened:now(),closed:null,phase:null}; evidence.sockets.push(one); socket.on('close',()=>{ if(!moved.has(tab)) Object.assign(one,{closed:now(),phase:phaseNow()}); }); });
 const browser=await chromium.launch({args:['--no-sandbox']});
 const contextOf=async who=>{ const context=await browser.newContext({baseURL:origin}); await context.addCookies([{name:cookieName,value:who.cookie.slice(cookieName.length+1),url:origin}]); return context; };
 const context=await contextOf(admin);
 // The build a page's own files are of (`?dpl=`), as Next takes its attribute off the document.
 const buildOf=page=>page.evaluate(()=>{ const own=document.querySelector('script[src*="dpl="]'); return own?new URL(own.src).searchParams.get('dpl'):null; });
 /** A Conversation of the Administrator's, opened in a tab of its own once its first message is sent. */
 const conversation=async (tab,message)=>{
  const id=randomUUID();
  await until('the Agent takes a message',180,async()=>{ const sent=await call('POST','/api/conversations',{cookie:admin.cookie,body:{company,conversation:id,sendKey:randomUUID(),message,agent:agent.id},timeout:60000}); return sent.status<300; });
  const page=await context.newPage(); let loads=0; page.on('load',()=>{ loads++; }); socketsOf(tab,page);
  page.on('pageerror',error=>console.log(`a page's error: ${String(error.stack??error).slice(0,600)}`));
  await page.goto(`/c/${slug}/conversations/${id}`);
  await page.getByLabel('Message',{exact:true}).waitFor({timeout:30000});
  // What is typed before the page's own code has the box is no draft yet (lib/early-enter.ts).
  await page.locator('[data-early-enter-taken]').first().waitFor({state:'attached',timeout:30000});
  await page.evaluate(()=>{ window.sameDocument=true; });
  return {id,page,loads:()=>loads,build:await buildOf(page),text:async()=>(await page.locator('.transcript').allInnerTexts()).join('\n')};
 };
 // The reply is longer than the control and a switch: the check waits for its last word.
 const count=Number(process.env.SWITCH_WORDS||720);
 const writing=await conversation('the reply',`WORDS ${count} 250 w${tag}`);
 await until('the first words',60,async()=>(await writing.text()).includes(`w${tag}-3 `));
 const asking=await conversation('the request',`RUN mkdir -p a-${tag} && rm -r a-${tag} && printf 'ran-${tag}\\n'\nREPLY approved-${tag}`);
 const allow=asking.page.getByRole('button',{name:'Allow once'}); await allow.waitFor({timeout:120000});
 // What the person is typing beside it.
 const draft=asking.page.getByLabel('Message',{exact:true}), typed=`half a thought ${tag}`;
 await draft.fill(typed); await sleep(1000); assert.equal(await draft.inputValue(),typed,'the draft is in its box before the switch');
 // The Member's tab on the board, whose live changes come on its socket.
 const watching=await (await contextOf(member)).newPage(); let boardLoads=0; watching.on('load',()=>{ boardLoads++; }); socketsOf('the board',watching);
 await watching.goto(`/c/${slug}/plan/b/${board}`);
 const frame=watching.frameLocator('iframe').first(); await frame.getByText('Moved in the switch').first().waitFor({timeout:60000});
 await watching.evaluate(()=>{ window.sameDocument=true; });
 // Reminders that come due one after another, before, through and after the switch.
 const reminders=[]; let numbered=0;
 const remind=async seconds=>{ const id=await cardNamed(`Due ${numbered++} ${tag}`); await made('the Member on the card',call('POST',`${plan}/cards/${id}/members`,{cookie:admin.cookie,body:{person:member.person}}));
  await made('its due date',call('PATCH',`${plan}/cards/${id}`,{cookie:admin.cookie,body:{dates:{start:null,due:new Date(Date.now()+seconds*1000).toISOString(),repeat:null,reminder:0},due:null}})); reminders.push(id); };
 for(let at=1;at<=Number(process.env.SWITCH_REMINDERS||15);at++) await remind(at*10);

 // ---- Asked all the time: what a visit, a read and a write wait for ------------------------------------------------------
 // Every request of a journey, by the phase it began in. One that never got an answer keeps the code of what went wrong,
 // never the error's words, which may name an address.
 let going=true;
 const record=async(name,ask)=>{ const sample={at:now(),end:null,status:null,phase:phaseNow()}; if(recording) evidence.journeys[name].samples.push(sample);
  let status; try { status=await ask(); } catch(error) { status=String(error.cause?.code??error.name); }
  Object.assign(sample,{end:now(),status}); return {status,ms:sample.end-sample.at}; };
 const journey=(name,every,ask)=>{ evidence.journeys[name]={every,samples:[]}; let asked=0; void (async()=>{ while(going) { const n=++asked; void record(name,()=>ask(n)); await sleep(every); } })(); };
 evidence.builds.before=writing.build;
 // From here to /begin the same people, tabs and Agents are at work with no switch: the control.
 phases.push({name:'control',at:now()});
 const comments=[];
 journey('opening a page',300,async()=>(await call('GET','/sign-in')).status);
 journey('opening the Company',500,async()=>(await call('GET',`/c/${slug}/home`,{cookie:member.cookie})).status);
 journey('reading the board',300,async()=>(await call('GET',`${plan}/boards/${board}`,{cookie:member.cookie})).status);
 journey('writing a comment',400,async n=>{ const text=`comment-${tag}-${n}`; const answer=await call('POST',`${plan}/cards/${card}/comments`,{cookie:member.cookie,body:{body:text}}); comments.push({text,status:answer.status}); return answer.status; });
 // A page of the build from before asks it for a page's parts, as a press of a link does, at the address Next gives such a read.
 const partsOf=(await fetch(`${origin}/c/${slug}/home?_rsc=1`,{redirect:'manual',headers:{cookie:admin.cookie,rsc:'1','x-deployment-id':writing.build}})).headers.get('location')?.replace(origin,'')??`/c/${slug}/home?_rsc=1`;
 journey('a link in an old tab',700,async()=>(await call('GET',partsOf,{cookie:admin.cookie,headers:{rsc:'1','x-deployment-id':writing.build}})).status);

 // ---- Done at the very moment something moves -----------------------------------------------------------------------------
 for(const name of ['sending a message','moving a card']) evidence.journeys[name]={every:null,samples:[]};
 const sends=[];
 const send=async name=>{ const message=`sent-${tag}-${name}\nREPLY fine`, sendKey=randomUUID(), id=randomUUID();
  sends.push({name,id,sendKey,message,...await record('sending a message',async()=>(await call('POST','/api/conversations',{cookie:admin.cookie,body:{company,conversation:id,sendKey,message,agent:agent.id},timeout:60000})).status)}); };
 const moves=[];
 const move=async to=>{ moves.push({to,...await record('moving a card',async()=>(await call('PATCH',`${plan}/cards/${card}`,{cookie:admin.cookie,body:{list:lists[to],position:1000+moves.length}})).status)}); };
 const mention=async name=>{ const answer=await call('POST',`${plan}/cards/${card}/comments`,{cookie:admin.cookie,body:{body:`mention-${tag}-${name} [@${agent.name}](agent:${agent.id})`}}); moments[`mention ${name}`]=answer.status; };
 const acts={taking:()=>Promise.all([send('taking'),move(1)]),routing:()=>Promise.all([send('routing'),move(0)]),worker:()=>Promise.all([mention('worker'),send('worker'),remind(1)]),timers:()=>Promise.all([remind(1),remind(3),move(1)])};
 // Each once in the control as well, the card back in its list at its end.
 const doing=[Promise.all([send('control'),move(1).then(()=>move(0))])];
 void (async()=>{ while(going) {
  let name=null; try { name=/^phase=(.*)$/m.exec(readFileSync(process.env.SWITCH_STATE,'utf8'))?.[1]??null; } catch { /* no switch now */ }
  if(name&&phases.at(-1)?.name!==name) { phases.push({name,at:now()}); if(acts[name]) { doing.push(acts[name]().catch(error=>{ moments[`${name} failed`]=error.message; })); delete acts[name]; } }
  await sleep(15);
 } })();
 const writes=setInterval(()=>keep().catch(error=>console.log(`the evidence was not written: ${error.code??error.name}`)),5000);
 /** The control is over: what the updater does from now on is the switch's, also before its first phase. */
 async function begin() {
  const {at}=phases[0]; await Promise.all(doing);
  // A timer may end a moment early by this clock, and the control is never short.
  while(now()-at<controlMs) await sleep(Math.max(1,at+controlMs-now()));
  phases.push({name:'updater',at:now()}); await keep();
  return {controlMs:Math.round(phases[1].at-at)};
 }

 // ---- Judged ----------------------------------------------------------------------------------------------------------------
 const counted=(all,text)=>all.filter(one=>one.said.includes(text)&&!one.done).length;
 /** Each thing judged by itself, so one look names every fault there is. */
 async function check(build) {
  await Promise.all(doing);
  const found={phases:phases.map(({name,at},index)=>`${name} ${index?`+${Math.round(at-phases[index-1].at)} ms`:''}`.trim())}, faults=[];
  const judge=async(what,test)=>{ try { await test(); } catch(error) { evidence.faults.push(what); faults.push(`${what}: ${String(error.message).slice(0,600)}`); } };
  await judge('the switch was seen',()=>{ assert.ok(phases.some(({name})=>name==='switched'),'its phases'); assert.equal(writing.build!==build&&asking.build!==build,true,'the tabs are of the version before'); });
  // The reply is whole, once and in order, on a page that never loaded again.
  await judge('the reply being written',async()=>{
   await until('the reply\'s last word',count*0.25+60,async()=>new RegExp(`w${tag}-${count}(\\D|$)`).test(await writing.text()));
   await sleep(2000);
   const words=[...(await writing.text()).matchAll(new RegExp(`w${tag}-(\\d+)`,'g'))].map(match=>Number(match[1]));
   assert.equal(words.join(' '),Array.from({length:count},(_,index)=>index+1).join(' '),'every word once and in order');
  });
  // The request still waits on its page, with what was being typed, and its command runs once.
  await judge('the request that waited',async()=>{
   assert.equal(await allow.count(),1,'the request is on the page');
   assert.equal(await draft.inputValue(),typed);
   const pressed=performance.now(); await allow.click({timeout:10000}); await allow.waitFor({state:'hidden',timeout:10000}); found.allowMs=Math.round(performance.now()-pressed);
   // The words are in the person's own message too: the reply has them once more.
   await until('the reply after the request',120,async()=>(await asking.text()).split(`approved-${tag}`).length>2);
   const model=await asked();
   assert.deepEqual([0,1].map(done=>model.filter(one=>one.said.startsWith('RUN')&&one.said.includes(tag)&&one.done===done).length),[1,1],'the command was asked for once and ran once');
  });
  // Sent while things moved: one Turn each, and none more when the page asks again after a lost answer.
  await judge('every moment had its message',()=>assert.deepEqual(sends.map(sent=>sent.name).sort(),['control','routing','taking','worker']));
  for(const sent of sends) await judge(`the message sent while ${sent.name}`,async()=>{
   assert.ok(sent.status<300,`HTTP ${sent.status}`);
   assert.ok((await call('POST','/api/conversations',{cookie:admin.cookie,body:{company,conversation:sent.id,sendKey:sent.sendKey,message:sent.message,agent:agent.id},timeout:60000})).status<300,'asked again');
   await until('answered',120,async()=>counted(await asked(),`sent-${tag}-${sent.name}`));
   found[`sending while ${sent.name}`]=Math.round(sent.ms); assert.ok(sent.ms<2000,`waited ${Math.round(sent.ms)} ms`);
  });
  await judge('the job that waited runs',()=>until('its Turn',180,async()=>(await call('GET','/rest/v1/plan_board_mentions?select=run&run=not.is.null&limit=1',{headers:asService})).body?.length));
  await sleep(8000);
  const after=await asked(); for(const sent of sends) await judge(`the message sent while ${sent.name} was one Turn`,()=>assert.equal(counted(after,`sent-${tag}-${sent.name}`),1));
  await judge('the moves of the card',()=>{ assert.ok(moves.length>=5,JSON.stringify(moves)); });
  found.moves=moves.length; found.moveMs=moves.map(one=>Math.round(one.ms));
  await judge('the Member\'s open board shows the card',()=>until('the card',10,async()=>frame.locator('body').innerText().then(text=>text.includes('Moved in the switch'))));
  // No page loaded again; a page of the version before still finds its own files, and moves within itself.
  await judge('no page loaded again',async()=>{
   for(const [name,page] of [['the reply\'s',writing.page],['the request\'s',asking.page],['the board\'s',watching]]) assert.equal(await page.evaluate(()=>window.sameDocument),true,`${name} page is the same document`);
   assert.deepEqual([writing.loads(),asking.loads(),boardLoads],[1,1,1]);
  });
  await judge('an old tab finds its own files',async()=>{
   const files=await writing.page.evaluate(async()=>{ const own=[...document.querySelectorAll('script[src*="/_next/static/"]')].map(script=>script.src).slice(0,8); return Promise.all(own.map(async src=>(await fetch(src,{cache:'no-store'})).status)); });
   assert.ok(files.length&&files.every(status=>status===200),`${files}`);
  });
  // The tab leaves its page here: a socket that closes from now on is the tab's own doing.
  moved.add('the reply');
  await judge('an old tab moves to another page by itself',async()=>{
   await writing.page.locator(`a[href="/c/${slug}/numbers"]`).first().click({timeout:5000});
   await until('its address',20,async()=>new URL(writing.page.url()).pathname.endsWith('/numbers'));
   assert.deepEqual([await writing.page.evaluate(()=>window.sameDocument),await buildOf(writing.page)],[true,writing.build],'with no load');
  });
  await judge('a new tab is of the new version',async()=>{ const visit=await context.newPage(); await visit.goto(`/c/${slug}/home`); assert.equal(await buildOf(visit),build); await visit.close(); });
  // Nothing more is recorded: what is still being asked is answered, and the file is judged as it stays.
  recording=false; clearInterval(writes); evidence.to=now();
  await judge('every request came to an end',()=>until('the last ones',25,async()=>Object.values(evidence.journeys).every(one=>one.samples.every(sample=>sample.end!==null))));
  evidence.judged=true;
  const read=totals(evidence), told=read.faults.filter(what=>!evidence.faults.includes(what));
  evidence.faults.push(...told);
  faults.push(...told,...read.missing.map(what=>`the evidence proves nothing: ${what}`));
  await judge('the evidence is kept',keep);
  Object.assign(found,{control:`${read.phases.control} ms`,journeys:read.journeys,closures:read.closures});
  return {...found,moments,faults};
 }
 /** What a person taken off the board and the Company may still do with the tab and the sign-in they had. */
 async function remove() {
  const reads=async()=>Promise.all([{},{'x-deployment-id':writing.build}].flatMap(headers=>[`${plan}/boards/${board}`,partsOf].map(path=>call('GET',path,{cookie:member.cookie,headers:path.includes('_rsc')?{...headers,rsc:'1'}:headers}).then(answer=>`${answer.status} ${answer.text.includes(path===partsOf?agent.id:'Moved in the switch')}`))));
  const before=await reads();
  await made('off the board',call('DELETE',`${plan}/boards/${board}/members/${member.person}`,{cookie:admin.cookie}));
  await made('off the Company',call('PATCH',`/rest/v1/members?company_id=eq.${company}&person_id=eq.${member.person}`,{headers:asService,body:{removed_at:new Date().toISOString()}}));
  await sleep(6000);
  const write=await call('POST',`${plan}/cards/${card}/comments`,{cookie:member.cookie,body:{body:`after-removal-${tag}`}});
  return {before,after:await reads(),write:write.status};
 }
 const answers={
  '/state':async()=>({phases,comments:comments.length,sends:sends.length,moments,ids:{board,card,member:member.person,reminders,tag,build:writing.build}}),
  '/begin':begin,
  '/check':async query=>check(query.get('build')),
  '/remove':remove,
  '/close':async()=>{ going=false; await browser.close(); return {written:comments}; },
  '/write':async query=>({status:(await call('POST',`${plan}/cards/${card}/comments`,{cookie:admin.cookie,body:{body:query.get('text')}})).status}),
 };
 createServer((request,response)=>{ const url=new URL(request.url,'http://x');
  Promise.resolve(answers[url.pathname]?.(url.searchParams)).then(body=>{ response.statusCode=body?.faults?.length?500:body?200:404; response.end(`${JSON.stringify(body??null)}\n`); },error=>{ console.error(error); response.statusCode=500; response.end(`${error.message}\n`); });
 }).listen(4495,'127.0.0.1',()=>console.log('the people are at work'));
}
