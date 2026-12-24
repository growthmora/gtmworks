import type { Request } from '@playwright/test';
import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';
import { laneHermes } from './lane-hermes';
import { settled } from './settled';
import { readsIn } from './reads-in';

// #697 (spec #694): the faces' cost, measured as the spec says, with the machine to itself (project `alone`): sixteen
// Agents in the sidebar, each a 56px face moving, two of them working, on a CPU slowed four times, the pointer resting
// near them (a working Agent's Conversation has a Turn the server holds open on the Engine's socket, #1511). The page
// keeps 50 frames a second or more, and the faces add no long task: windows with the faces and windows with every face
// taken off the page are measured in turn, and the faces fail when most pairs of windows have more long tasks with them.
// One pair does not tell (#4247): a machine that runs slow for a moment, or whose CPUs the test's own stack takes,
// stretches an ordinary frame of 10 to 20 ms past the 50 ms of a long task, and a page without faces has hardly a frame's
// work to stretch. A cost of the faces' own comes back in every pair.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
// The seconds of one window: the faces are measured for 25 seconds or more.
const seconds=5;
// The pairs are measured until this many of them agree: most of nine.
const most=5;
let fake:Awaited<ReturnType<typeof laneHermes>>|undefined;
// The live sessions the fake Engine holds on its socket.
const liveChats=()=>[...fake!.settings.chat.live.values()] as {live:string,running:boolean}[];
test.afterAll(async()=>{ if(fake) for(const chat of liveChats()) fake.settings.chat.release(chat.live); await fake?.close(); });

test('sixteen moving faces of 56px, two working, keep 50 frames a second on a CPU slowed four times, and add no long task',async({page},testInfo)=>{
 test.setTimeout(240000);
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
 // Off the Conversation first, so every request seen below is Home's own.
 await page.goto('about:blank');
 // The sidebar's first poll answers 5 seconds after the page opened (app/sidebar-live.tsx): until then its recent chats,
 // counts and project marks are the Shell's own, and its answer draws each of them from the poll once. That and the page's
 // one read of the projects (app/projects.tsx) are opening work, done once; a later poll that changes nothing draws
 // nothing, and none that tells the chats the page was drawn with reads the projects again (#3860: that second read fell
 // inside the faces' window, and on a slow runner made its one long task; #4510).
 const pathOf=(url:string)=>new URL(url).pathname;
 let firstPollAnswered=false; let projectsAsked=0,projectsEnded=0;
 const asksProjects=(request:Request)=>request.method()==='GET'&&readsIn(request.url()).some(read=>read.pathname==='/api/projects');
 page.on('response',response=>{ if(pathOf(response.url())==='/api/sidebar') firstPollAnswered=true; });
 page.on('request',request=>{ if(asksProjects(request)) projectsAsked++; });
 // Reads answered together are drawn as each lands: Chromium says such an answer, read to its end, `failed`, never `finished`.
 for(const ended of ['requestfinished','requestfailed'] as const) page.on(ended as 'requestfinished',request=>{ if(asksProjects(request)) projectsEnded++; });
 await page.goto('/c/rs-learning/home');
 const faces=page.locator('.sidebar .agent-tile .face--live');
 // Six of sixteen show until the rest is asked for (#4436).
 await page.getByRole('button',{name:'10 more',exact:true}).click();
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
 // drawn, its projects' read has landed, and the page has had an idle moment: its opening work is done.
 // (A load state such as `networkidle` is reached once, at the page's load, so it would answer at once here: #810.)
 await expect.poll(()=>firstPollAnswered&&projectsAsked>0&&projectsEnded===projectsAsked,{timeout:20000,message:'the sidebar\'s first poll and the page\'s projects read'}).toBe(true);
 await settled(page.locator('#sb-recent'),'the sidebar\'s recent chats');
 await page.evaluate(()=>new Promise(idle=>requestIdleCallback(()=>idle(0))));
 // Frames drawn and long tasks over one window.
 // Each window starts from a heap just collected: a major collection is a long task, and the first window would
 // otherwise pay for what opening the page left behind, so the faces would be charged for it (#710's chat-open run).
 const measure=async()=>{
  await session.send('HeapProfiler.collectGarbage');
  const result=page.evaluate(async seconds=>{
   const long:number[]=[];
   const observer=new PerformanceObserver(list=>{ for(const entry of list.getEntries()) long.push(Math.round(entry.duration)); });
   observer.observe({type:'longtask'});
   let frames=0; const start=performance.now();
   await new Promise<void>(done=>{ const frame=(now:number)=>{ frames++; if(now-start<seconds*1000) requestAnimationFrame(frame); else done(); }; requestAnimationFrame(frame); });
   observer.disconnect();
   return {frames,ms:performance.now()-start,longTasks:long.length,longest:Math.max(0,...long)};
  },seconds);
  return result;
 };
 // Each window opens on a page at rest: the faces it measures are all drawn, or all gone, and what that change cost is done.
 // Every face of the page goes, Home's own too: one face left would keep the life they share (components/face-life.ts)
 // running, and its cost would be in both windows.
 const facesOff=await page.addStyleTag({content:'.gw .fw { display: none !important; }'});
 const windowOf=async(shown:boolean)=>{
  await facesOff.evaluate((style,disabled)=>{ (style as HTMLStyleElement).disabled=disabled; },shown);
  if(shown) await expect.poll(()=>page.locator('.sidebar .agent-tile .face.is-vis').count()).toBe(16);
  else await expect(page.locator('.face.is-vis')).toHaveCount(0);
  await page.evaluate(()=>new Promise(idle=>requestIdleCallback(()=>idle(0))));
  return measure();
 };
 // The windows alternate, and each pair starts with the kind the pair before it ended with, so neither kind is always first.
 type Measured=Awaited<ReturnType<typeof measure>>;
 const pairs:{moving:Measured,without:Measured}[]=[];
 const added=()=>pairs.filter(pair=>pair.moving.longTasks>pair.without.longTasks).length;
 while(added()<most&&pairs.length-added()<most) {
  if(pairs.length%2===0) { const moving=await windowOf(true); pairs.push({moving,without:await windowOf(false)}); }
  else { const without=await windowOf(false); pairs.push({moving:await windowOf(true),without}); }
 }
 await session.send('Emulation.setCPUThrottlingRate',{rate:1});
 const fps=(windows:Measured[])=>Math.round(windows.reduce((sum,one)=>sum+one.frames,0)/windows.reduce((sum,one)=>sum+one.ms,0)*10000)/10;
 const said=(one:Measured)=>`${fps([one])} fps, ${one.longTasks} long tasks (longest ${one.longest}ms)`;
 const numbers=pairs.map(({moving,without},index)=>`pair ${index+1}: faces moving: ${said(moving)}; no faces: ${said(without)}`).join('\n');
 testInfo.annotations.push({type:'frames',description:numbers});
 console.log(`Face frames (CPU slowed 4x, ${seconds}s a window):\n${numbers}`);
 expect(fps(pairs.map(pair=>pair.moving)),`frames a second over every window with the faces\n${numbers}`).toBeGreaterThanOrEqual(50);
 expect(added(),`pairs where the faces added a long task\n${numbers}`).toBeLessThan(most);
 expect(projectsAsked,'one read of the projects for the page, whatever its polls tell').toBe(1);
 // The next file starts from the seed again (tests/fresh-seed.ts), so nothing is taken away here.
});
