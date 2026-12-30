// The second probe of #5173 (app.sh beside it, docs/engine-probes/carried-boards.md): a person opens a board of each kind beside a private
// chat and writes a message that names no board; the pinned Engine runs the Agent's own tools, which are given the id the message's lines
// hold; what each tool was called with and answered is read back from the Engine's session. Only the model is stood in for. It exits
// non-zero when an answer is not as recorded. PROBE_SHOTS=<folder> also keeps pictures.
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {engine,fail,main,manage,must,sleep} from '../engine-stack/engine.mjs';
const {chromium}=createRequire(import.meta.url)('@playwright/test');

const origin='http://127.0.0.1:3000', slug='pq-learning', company='10000000-0000-0000-0000-000000000001', MAIN=`co-${company.replaceAll('-','')}`; const at=`${origin}/c/${slug}`, shots=process.env.PROBE_SHOTS;
let bad=0;
const answer=(id,got,want,detail='')=>{ const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)}) ${detail}`}`); };
const tool=(name,args={})=>`CALL tool_call ${JSON.stringify({name,arguments:args})}`;

await main(async()=>{
 console.log(`engine ${engine.image}`);
 const browser=await chromium.launch();
 const person=async email=>{ const context=await browser.newContext({viewport:{width:1440,height:900}}); const page=await context.newPage(); page.setDefaultTimeout(60000); await page.goto(`${origin}/sign-in`,{waitUntil:'networkidle'});
  await page.fill('input[type=email]',email); await page.fill('input[type=password]','local-seed-password'); await page.keyboard.press('Enter'); await page.waitForURL(url=>!url.pathname.includes('sign-in')); return page; };
 const ask=async(page,path,method='GET',body)=>{ const got=await page.evaluate(async([url,how,sent])=>{ const got=await fetch(url,{method:how,headers:sent?{'content-type':'application/json','x-plan-board-open':'1'}:{},body:sent?JSON.stringify(sent):undefined}); return {status:got.status,body:await got.json().catch(()=>null)}; },[path,method,body]); if(got.status>299) fail(`${method} ${path}`,`${got.status} ${JSON.stringify(got.body)}`); return got.body; };
 const plan=(page,method,path,body)=>ask(page,`/c/${slug}/plan/addon/api/${path}`,method,body);
 const rows=async session=>{ const got=await must('read the session',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${MAIN}&order=latest&limit=100`,{key:engine.key})); return (got.messages??got).toSorted((a,b)=>(a.id??0)-(b.id??0)); };
 const textOf=row=>typeof row.content==='string'?row.content:JSON.stringify(row.content??'');
 const sessionOf=async word=>{ for(let i=0;i<120;i+=1) { const hits=await must('search',manage(`/api/sessions/search?profile=${MAIN}&q=${encodeURIComponent(word)}&limit=20`,{key:engine.key})); for(const hit of hits.results??hits) if((await rows(hit.session_id)).some(row=>row.role==='user'&&textOf(row).includes(word))) return hit.session_id; await sleep(500); } return fail('find the message','no session holds it'); };
 const box=page=>page.locator('.composer__input').first();
 /** Sends words, and answers what each tool of its turn was called with and what it answered. `meanwhile`: what is done once it is sent. */
 const told=async(page,words,lines,meanwhile)=>{
  const word=`w${randomUUID().slice(0,8)}`; await box(page).fill(`${words}\n${lines.join('\n')}\nREPLY done ${word}`); await box(page).press('Enter'); await meanwhile?.(); await page.locator('li[data-author=agent]').filter({hasText:`done ${word}`}).last().waitFor({timeout:120000});
  const session=await sessionOf(word); let all=[]; for(let i=0;i<60;i+=1) { all=await rows(session); if(all.some(row=>row.role==='assistant'&&textOf(row).includes(`done ${word}`))) break; await sleep(500); }
  const turn=all.slice(all.findLastIndex(row=>row.role==='user'&&textOf(row).includes(word))+1); const calls=turn.flatMap(row=>row.tool_calls??[]).map(one=>{ const got=JSON.parse(one.function.arguments); return got.arguments?{name:got.name,...(typeof got.arguments==='string'?JSON.parse(got.arguments):got.arguments)}:{name:one.function.name,...got}; });
  return turn.filter(row=>row.role==='tool').map((row,n)=>{ let said=textOf(row); try { said=JSON.parse(said); } catch { /* as text */ } return {call:calls[n],said,text:textOf(row)}; });
 };
 const omar=await person('omar@example.com'), nour=await person('manager@example.com');
 await omar.goto(at); await omar.waitForURL(/\/team\//);
 const chat=async page=>{ await page.goto(`${at}/chat`); await box(page).waitFor(); await told(page,'Good morning.',[]); await page.waitForURL(/\/conversations\/[0-9a-f-]{36}/); return new URL(page.url()).pathname; };
 /** The board beside the chat, opened by its tab's key, once the box says it is seen. */
 const beside=async(page,where,key,sees=true)=>{ await page.goto(`${at}/${key}`); const tab=page.locator(`.chat-tabs [data-tab="${key}"] a`); await tab.waitFor(); await page.goto(`${origin}${where}`); await box(page).waitFor(); await page.locator('html[data-wired="true"]').waitFor(); await tab.focus(); await page.keyboard.press('Alt+Enter'); await page.locator(`.boxchips--carried [data-state="${sees?'sees':'agentOff'}"]`).waitFor(); };
 const board=async(page,title,nodes)=>{ const {id}=await ask(page,'/api/whiteboards','POST',{company}); const root=(await ask(page,`/api/whiteboards/${id}?company=${company}`)).items[0].id; const ids=nodes.map(()=>randomUUID()); await ask(page,`/api/whiteboards/${id}`,'PATCH',{company,since:0,acts:[{op:'patch',id:root,set:{data:{title}}},...nodes.map((name,n)=>({op:'put',id:ids[n],kind:'topic',parent:root,rank:n+1,data:{title:name}}))]}); return {id,ids}; };
 const titles=async(page,id)=>Object.fromEntries((await ask(page,`/api/whiteboards/${id}?company=${company}`)).items.map(one=>[one.id,one.data.title]));
 const inner=page=>page.frameLocator('iframe[name="gw-side"]');

 const mine=await chat(omar); const map=await board(omar,'Launch map',['Colours','Colours']); const autumn=(await plan(omar,'POST','boards',{name:'Autumn launch',visibility:'company'})).id; const list=(await plan(omar,'POST',`boards/${autumn}/lists`,{name:'Doing'})).id; await plan(omar,'POST',`lists/${list}/cards`,{name:'Write the post'});

 await beside(omar,mine,`work/whiteboards/${map.id}`); const [read]=await told(omar,'What is on it?',[tool('whiteboard_read',{board:'$BESIDE'})]);
 answer('D1 a whiteboard beside, "What is on it?": the tool, the board in its call, and what it answered',[read.call.name,read.call.board===map.id,/Colours/.test(read.text)],['whiteboard_read',true,true],read.text);
 await told(omar,'Add two ideas here',[tool('whiteboard_change',{board:'$BESIDE',acts:[{do:'add',to:'root',title:'Flyers'},{do:'add',to:'root',title:'Opening discount'}]})]); await inner(omar).locator('.wb-node').filter({hasText:'Opening discount'}).waitFor();
 answer('D2 "Add two ideas here": the two nodes are on that board, and drawn on it beside the chat with no reload',[Object.values(await titles(omar,map.id)).filter(one=>['Flyers','Opening discount'].includes(one)).length,await inner(omar).locator('.wb-node').count()],[2,5]); if(shots) await omar.screenshot({path:`${shots}/engine-two-ideas.png`});
 await inner(omar).locator(`.react-flow__node[data-id="${map.ids[1]}"]`).click({button:'right'}); await inner(omar).getByRole('menuitem',{name:'Add to the message'}).click(); await omar.locator('.boxchips--carried [data-carried="node"]').waitFor(); await told(omar,'Name this one Paint',[tool('whiteboard_change',{board:'$BESIDE',acts:[{do:'edit',id:'$PUT',title:'Paint'}]})]);
 const now=await titles(omar,map.id); answer('D3 two nodes of the same words, the second put into the message: the one changed',map.ids.map(id=>now[id]),['Colours','Paint']);

 await beside(omar,mine,'work/kanban?board=default'); const [tasks]=await told(omar,'What is late?',[`CALL kanban_list ${JSON.stringify({board:'$BESIDE'})}`]);
 answer('D4 a Kanban board beside, "What is late?": the tool, the board in its call, and that it was answered',[tasks.call.name,tasks.call.board,tasks.said.ok!==false&&!tasks.said.error],['kanban_list','default',true],tasks.text);

 await beside(omar,mine,`plan/b/${autumn}`,false); await omar.getByRole('button',{name:/^Add /}).and(omar.locator('.rchip__do')).click(); await omar.locator('.boxchips--carried [data-state="sees"]').waitFor(); const [cards]=await told(omar,'What is late?',[tool('plan_get_board',{boardId:'$BESIDE'})]);
 answer('D5 a Plan board the Agent was added to from the chip, "What is late?": the tool, the board in its call, and what it answered',[cards.call.name,cards.call.boardId===autumn,/Write the post/.test(cards.text)],['plan_get_board',true,true],cards.text);

 // A Viewer has no message box (their Role writes in no chat), so the one whose Role became Viewer while the Agent worked stands for one.
 const shared=await board(omar,'Shared map',['Menu']); await ask(omar,`/api/whiteboards/${shared.id}`,'POST',{company,do:'share'}); const theirs=await chat(nour); await beside(nour,theirs,`work/whiteboards/${shared.id}`);
 const role=to=>execFileSync('docker',['exec','-i','supabase_db_repo','psql','-X','-q','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1'],{input:`update public.members set role='${to}' where company_id='${company}' and person_id=(select id from auth.users where email='manager@example.com');`});
 const [seen,refused]=await told(nour,'Add an idea here',['DELAY 5',tool('whiteboard_read',{board:'$BESIDE'}),tool('whiteboard_change',{board:'$BESIDE',acts:[{do:'add',to:'root',title:'Late idea'}]})],async()=>{ await sleep(1500); role('viewer'); }); role('manager');
 answer('D6 a Viewer\'s message, a shared whiteboard beside: read, then a change refused, with the reason the Agent is given',[seen.said.success,refused.said.success,refused.said.reason,Boolean(refused.said.why??refused.said.error)],[true,false,'whiteboardReadOnly',true],refused.text);
 answer('D6 and nothing of it is on the board',Object.values(await titles(omar,shared.id)).includes('Late idea'),false);
 await browser.close(); if(bad) fail(`${bad} answer(s)`,'something else than recorded'); console.log('every answer is as recorded');
});
process.exit(process.exitCode??0);
