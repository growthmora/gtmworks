import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';
import { laneHermes } from './lane-hermes';
import { settled } from './settled';

// #697 (spec #694): the faces' cost, measured as the spec says, with the machine to itself (project `alone`): sixteen
// Agents in the sidebar, each a 56px face moving, two of them working, on a CPU slowed four times, for ten seconds, the
// pointer resting near them (a working Agent's Conversation has a Turn the server holds open on the Engine's socket,
// #1511). The page keeps 50 frames a second or more, and the faces add no long task: the same ten seconds with the faces
// taken off the page have as many long tasks or more.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const seconds=10;
let fake:Awaited<ReturnType<typeof laneHermes>>|undefined;
// The live sessions the fake Engine holds on its socket.
const liveChats=()=>[...fake!.settings.chat.live.values()] as {live:string,running:boolean}[];
test.afterAll(async()=>{ if(fake) for(const chat of liveChats()) fake.settings.chat.release(chat.live); await fake?.close(); });

test('sixteen moving faces of 56px, two working, keep 50 frames a second on a CPU slowed four times, and add no long task',async({page},testInfo)=>{
 test.setTimeout(120000);
 // A retry starts from the seed again: the sixteen Agents of the attempt before would double the sidebar (a repeat
 // starts from it by itself, tests/fresh-seed.ts).
 if(testInfo.retry>0) freshSeed(testInfo,true);
 const agents=Array.from({length:16},(_,index)=>({id:randomUUID(),connection:randomUUID(),name:`Agent ${String(index+1).padStart(2,'0')}`}));
 const working=agents.slice(1,3).map(agent=>({agent,conversation:randomUUID()}));
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  -- The Company's own profile on the Engine: an Agent is reached through it (company_app_agents).
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-'||replace('${company}','-',''),true) on conflict do nothing;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ${agents.map((agent,index)=>`('${agent.id}','${company}','${agent.connection}','${agent.name}',${index===0},'${index===0?'co-'+company.replaceAll('-',''):'ag-'+agent.id.replaceAll('-','')}')`).join(',\n   ')};
  ${working.map(({agent,conversation})=>`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
   ('${conversation}','${company}','${omar}','${agent.id}','${agent.name}',null);`).join('\n  ')}
 end $$;`);
 // The two work: each Conversation's Turn is held at its first model call (`DELAY`) until the file ends.
 fake=await laneHermes();
 // Each is its own profile on the Engine, named as an Agent's own (`agent_engine_profile`), so a send reaches it.
 for(const {agent} of working) fake.settings.profiles.set(`ag-${agent.id.replaceAll('-','')}`,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await page.setViewportSize({width:1440,height:1500});
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 for(const {conversation} of working) {
  await page.goto(`/c/rs-learning/conversations/${conversation}`);
  const box=page.getByLabel('Message',{exact:true});
  await expect(box).toBeVisible({timeout:20000});
  await box.fill('DELAY 30\nREPLY Done.'); await box.press('Enter');
  // The Turn is held on the Engine before the page moves on: a move away would cancel a send still on its way.
  await expect.poll(()=>liveChats().filter(chat=>chat.running).length,{timeout:20000}).toBe(working.findIndex(one=>one.conversation===conversation)+1);
 }
 await expect.poll(()=>liveChats().filter(chat=>chat.running).length,{timeout:20000}).toBe(2);
 await page.goto('/c/rs-learning/home');
 // The sidebar's first poll answers 5 seconds after the page opened (app/sidebar-live.tsx): until then its recent chats,
 // counts and project marks are the Shell's own, and its answer draws each of them from the poll once and starts the
 // projects' read again (app/projects.tsx, whose read follows the poll's list of chats). That is opening work, done once;
 // a later poll that changes nothing draws nothing. Each request is seen in the order the page made it, so a projects
 // read asked after the first poll's answer is the one that answer started (#3860: it fell inside the faces' window, and
 // on a slow runner made its one long task). Its answer is waited for as drawn too: the response alone is not the draw
 // (#4247).
 const pathOf=(url:string)=>new URL(url).pathname;
 let firstPollAnswered=false; let projectsReadAfterPoll:Promise<unknown>|undefined;
 page.on('response',response=>{ if(pathOf(response.url())==='/api/sidebar') firstPollAnswered=true; });
 page.on('request',request=>{
  if(firstPollAnswered&&!projectsReadAfterPoll&&request.method()==='GET'&&pathOf(request.url())==='/api/projects') projectsReadAfterPoll=request.response();
 });
 const faces=page.locator('.sidebar .agent-tile .face--live');
 await expect(faces).toHaveCount(16);
 await expect(page.locator('.sidebar .agent-tile .face[data-state="working"]')).toHaveCount(2);
 // Every one is on screen, so every one moves.
 await expect.poll(()=>page.locator('.sidebar .agent-tile .face.is-vis').count()).toBe(16);
 // The pointer rests among them, so the faces lean toward it.
 const lead=(await page.locator('.sidebar .agent-tile').first().boundingBox())!;
 await page.mouse.move(lead.x+lead.width/2,lead.y+lead.height+40);
 const session=await page.context().newCDPSession(page);
 await session.send('Emulation.setCPUThrottlingRate',{rate:4});
 // The page settles first: what it does once, as it opens, is not the faces' cost. Its sidebar's first poll is answered and
 // drawn, the projects' read that answer started has landed, and the page has had an idle moment: its opening work is done.
 // (A load state such as `networkidle` is reached once, at the page's load, so it would answer at once here: #810.)
 await expect.poll(()=>projectsReadAfterPoll!==undefined,{timeout:20000,message:'the projects\' read the sidebar\'s first poll starts'}).toBe(true);
 await settled(page.locator('#sb-recent'),'the sidebar\'s recent chats');
 await projectsReadAfterPoll;
 await settled(page.locator('.prj-sec'),'the projects\' read the sidebar\'s first poll starts');
 await page.evaluate(()=>new Promise(idle=>requestIdleCallback(()=>idle(0))));
 // Frames drawn and long tasks over the ten seconds.
 // Each window starts from a heap just collected: a major collection is a long task, and the first window would
 // otherwise pay for what opening the page left behind, so the faces would be charged for it (#710's chat-open run).
 let perfOn=false;
 const measure=async()=>{
  await session.send('HeapProfiler.collectGarbage');
  if(!perfOn) { await session.send('Performance.enable'); perfOn=true; }
  const before=Object.fromEntries((await session.send('Performance.getMetrics')).metrics.map(metric=>[metric.name,metric.value]));
  const result=await page.evaluate(async seconds=>{
   const long:{duration:number,at:number,why:string,startAbs:number,endAbs:number}[]=[];
   let start=performance.now();
   const observer=new PerformanceObserver(list=>{ for(const entry of list.getEntries()) { const why=(entry as PerformanceEntry&{attribution?:{containerType?:string,containerName?:string,containerId?:string}[]}).attribution??[]; long.push({duration:Math.round(entry.duration),at:Math.round(entry.startTime-start),why:why.map(a=>`${a.containerType}:${a.containerName}:${a.containerId}`).join(','),startAbs:entry.startTime,endAbs:entry.startTime+entry.duration}); } });
   observer.observe({type:'longtask'});
   let frames=0; start=performance.now();
   await new Promise<void>(done=>{ const frame=(now:number)=>{ frames++; if(now-start<seconds*1000) requestAnimationFrame(frame); else done(); }; requestAnimationFrame(frame); });
   observer.disconnect();
   const end=performance.now();
   const resources=performance.getEntriesByType('resource').filter(entry=>entry.startTime<end&&entry.startTime>start-100).map(entry=>{ const at=entry as PerformanceResourceTiming; return {name:new URL(at.name).pathname,at:Math.round(at.startTime-start),end:Math.round(at.responseEnd-start)}; });
   return {fps:Math.round(frames/((performance.now()-start)/1000)*10)/10,longTasks:long.length,longest:Math.max(0,...long.map(one=>one.duration)),long:long.map(one=>({duration:one.duration,at:one.at,why:one.why})),resources};
  },seconds);
  const after=Object.fromEntries((await session.send('Performance.getMetrics')).metrics.map(metric=>[metric.name,metric.value]));
  const metrics=Object.fromEntries(Object.keys(after).filter(key=>key!=='Timestamp'&&after[key]!==before[key]).map(key=>[key,Math.round((after[key]-before[key])*1000)/1000]));
  return {...result,metrics};
 };
 const runs=[await measure(),await measure(),await measure(),await measure()];
 const moving={...runs[0],longTasks:runs.reduce((n,one)=>n+one.longTasks,0),longest:Math.max(...runs.map(one=>one.longest)),
  long:runs.flatMap((one,run)=>one.long.map(entry=>({...entry,run}))),resources:runs.flatMap((one,run)=>one.resources.map(entry=>({...entry,run}))),metrics:runs.map((one,run)=>({...one.metrics,run}))};
 // The same ten seconds with no face on the page: what the page costs without them.
 await page.addStyleTag({content:'.sidebar .agent-tile .fw { display: none !important; }'});
 const without=await measure();
 await session.send('Emulation.setCPUThrottlingRate',{rate:1});
 const numbers=`faces moving: ${moving.fps} fps, ${moving.longTasks} long tasks (longest ${moving.longest}ms); no faces: ${without.fps} fps, ${without.longTasks} long tasks (longest ${without.longest}ms)`;
 const detail=`moving long: ${JSON.stringify(moving.long)} metrics: ${JSON.stringify(moving.metrics)} resources: ${JSON.stringify(moving.resources)}`;
 const says=moving.longTasks?`${numbers}\n${detail}`:numbers;
 testInfo.annotations.push({type:'frames',description:says});
 console.log(`Face frames (CPU slowed 4x, ${seconds}s): ${says}`);
 expect(moving.fps,says).toBeGreaterThanOrEqual(50);
 expect(moving.longTasks,says).toBeLessThanOrEqual(without.longTasks);
 // The next file starts from the seed again (tests/fresh-seed.ts), so nothing is taken away here.
});
