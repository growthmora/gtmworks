import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { hydrated } from './hydrated';

// #1470: a Manager sets an Agent's stale Conversations to archive after N days. The setting is the Engine's own,
// sessions.auto_archive and sessions.auto_archive_days of the Agent's profile, saved there with the page's bar and read
// back; the Engine's own sweep archives an idle session with its own archived mark (the fake plays one tick of it, as
// docs/engine-probes/session-auto-archive.md proved the pinned release does), and the Conversation reads as archived and
// is restored as any other. A Contributor sees no control and the server refuses their read and their save.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
const company='10000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const contributor='20000000-0000-0000-0000-000000000003';
const lead=randomUUID();
const profile=`ag-${lead.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 // The Engine's own defaults for the sweep (hermes_cli/config_defaults.py 2264-2271): off, three days.
 fake.settings.configDefaults={...fake.settings.configDefaults,sessions:{auto_archive:false,auto_archive_days:3,retention_days:90}};
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{memory:{memory_char_limit:2600}},credentials:{}});
 query(`do $$ begin
  update public.people set language='en' where id in ('${manager}','${contributor}');
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${lead}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Nour','Marketing',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-'||replace('${company}','-',''),true)
   on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
  -- Both are shown Nour, so the Contributor's refusal is their Role's, not an Agent they cannot see.
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${lead}'),('${company}','${contributor}','${lead}');
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const agentPage=(email:string,page:Page)=>signIn(page,email,`/c/rs-learning/settings?agent=${lead}`);
const sessionsConfig=()=>fake.settings.profiles.get(profile)?.config?.sessions;

test('a Manager turns it on at 7 days and saves with the bar: the Agent\'s own profile holds both keys and the log names the change',async({page})=>{
 await agentPage('manager@example.com',page);
 await hydrated(page.locator('#set-archive'));
 const overlay=page.getByRole('dialog',{name:'Settings'});
 const bar=overlay.locator('#dp-savebar');
 await expect(overlay.getByRole('heading',{name:'Conversations'})).toBeVisible();
 // Nothing saved reads as the Engine's own: off, three days, the days read-only while it is off.
 await expect(overlay.locator('#set-archive')).toHaveAttribute('aria-checked','false');
 await expect(overlay.locator('#set-archive-d')).toHaveText('Off: conversations stay until someone archives them');
 await expect(overlay.locator('#set-archive-days')).toHaveValue('3');
 await expect(overlay.locator('#set-archive-days')).toBeDisabled();
 await overlay.locator('#set-archive').click();
 await expect(overlay.locator('#set-archive')).toHaveAttribute('aria-checked','true');
 await expect(overlay.locator('#set-archive-d')).toContainText('moves to Archived within a day, where anyone can restore it');
 const days=overlay.locator('#set-archive-days');
 // A count the Engine would not take as whole days is not read as another one: a million, or a day and a half, puts
 // back the last whole-day count when the field is left.
 for(const typed of ['1000000','1.5']) {
  await days.fill(typed);
  await days.blur();
  await expect(days).toHaveValue('3');
 }
 await days.fill('7');
 await expect(bar).toBeVisible();
 await overlay.getByRole('button',{name:'Save',exact:true}).click();
 await expect(bar).toBeHidden();
 await expect(page.locator('.toast')).toContainText('Saved.');
 expect(sessionsConfig()).toEqual({auto_archive:true,auto_archive_days:7});
 expect(fake.settings.profiles.get(profile)?.config?.memory?.memory_char_limit,'every other key is as it was').toBe(2600);
 expect(rows(`select jsonb_build_object('field',details->>'field','old',details->>'old','new',details->>'new','agent',details->>'agent_name','actor',actor_id) as row
  from public.company_log where action='agent_setting_changed' and details->>'field'='archive' order by id desc limit 1`)[0].row)
  .toEqual({field:'archive',old:'off',new:'7',agent:'Nour',actor:manager});
 // A bad archive beside a good About is refused before either is written.
 const aboutBefore=fake.settings.profiles.get(profile)?.description;
 const mixed=await page.request.post('/api/agent-page',{data:{company,agent:lead,changes:{about:'A new about.',archive:{on:true,days:1.5}}}});
 expect(mixed.status()).toBe(400);
 expect(fake.settings.profiles.get(profile)?.description).toBe(aboutBefore);
 expect(sessionsConfig()).toEqual({auto_archive:true,auto_archive_days:7});
 // Reloaded, the page shows what the Engine holds.
 await page.reload();
 await hydrated(page.locator('#set-archive'));
 await expect(overlay.locator('#set-archive')).toHaveAttribute('aria-checked','true');
 await expect(overlay.locator('#set-archive-days')).toHaveValue('7');
 await expect(overlay.locator('#set-archive-days')).toBeEnabled();
});

test('a Conversation idle past the limit reads as archived with the Engine\'s own mark, and is restored as any other',async({page})=>{
 test.setTimeout(120000);
 // Two of the Manager's Conversations with Nour, each its own Engine session: one idle ten days, one from an hour ago.
 const now=Math.floor(Date.now()/1000);
 const made=[['Idle launch plan',now-10*86400],['Fresh brief',now-3600]].map(([words,at])=>{
  const id=randomUUID(); const session=`gtmworks-${id}`;
  fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:words,timestamp:at},{role:'assistant',content:'Done.',timestamp:Number(at)+1}]});
  fake.settings.sessionTitles.set(`${profile}:${session}`,String(words));
  query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at) values ('${id}','${company}','${manager}','${lead}','Nour','${session}',now()-interval '1 day')`);
  return {id,session};
 });
 const [idle,fresh]=made;
 // One tick of the Engine's housekeeping, with the 7 days the Manager saved: only the idle session is marked.
 fake.sweepStaleSessions();
 expect(fake.settings.archivedSessions.has(`${profile}:${idle.session}`)).toBe(true);
 expect(fake.settings.archivedSessions.has(`${profile}:${fresh.session}`)).toBe(false);
 await signIn(page,'manager@example.com','/c/rs-learning/conversations?tab=archived');
 await expect(page.locator('.cv-list')).toContainText('Idle launch plan',{timeout:20000});
 await expect(page.locator('.cv-list')).not.toContainText('Fresh brief');
 await page.goto('/c/rs-learning/conversations');
 await expect(page.locator('.cv-list')).toContainText('Fresh brief',{timeout:20000});
 await expect(page.locator('.cv-body')).not.toContainText('Idle launch plan');
 // Restored from its own page, as any archived Conversation: the Engine's mark is cleared.
 await page.goto(`/c/rs-learning/conversations/${idle.id}`);
 await expect(page.getByText('This conversation is archived.',{exact:false})).toBeVisible({timeout:20000});
 await page.getByRole('button',{name:'More: this conversation'}).click();
 await page.getByRole('menuitem',{name:'Restore the conversation'}).click();
 await expect.poll(()=>fake.settings.archivedSessions.has(`${profile}:${idle.session}`),{timeout:20000}).toBe(false);
 await page.goto('/c/rs-learning/conversations');
 await expect(page.locator('.cv-list')).toContainText('Idle launch plan',{timeout:20000});
});

// #1949 (#1636): the list is drawn from the server's last read of the Agent's sessions, waiting only a moment for a read
// that holds a Conversation it has not read yet. An Engine slower than that moment drew the Conversation as not archived,
// and nothing read it again: Archived said it had none until a reload. Now the list reads itself again once the Engine
// has answered.
test('a Conversation archived on the Engine is listed in Archived once a slow read of its sessions answers, with no reload',async({page})=>{
 test.setTimeout(120000);
 const id=randomUUID(); const session=`gtmworks-${id}`; const at=Math.floor(Date.now()/1000)-10*86400;
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Old campaign notes',timestamp:at},{role:'assistant',content:'Done.',timestamp:at+1}]});
 fake.settings.sessionTitles.set(`${profile}:${session}`,'Old campaign notes');
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at) values ('${id}','${company}','${manager}','${lead}','Nour','${session}',now()-interval '1 day')`);
 fake.sweepStaleSessions();
 expect(fake.settings.archivedSessions.has(`${profile}:${session}`)).toBe(true);
 // The Agent's list of sessions is held until the page has drawn Archived without it.
 let release=()=>{};
 const held=new Promise<void>(resolve=>{ release=resolve; });
 fake.settings.managedDelay=(method,url)=>method==='GET'&&url.startsWith(`/api/sessions?profile=${profile}`)?held:null;
 try {
  await signIn(page,'manager@example.com','/c/rs-learning/conversations?tab=archived');
  await page.evaluate(()=>{ (window as unknown as {kept?:boolean}).kept=true; });
  await expect(page.locator('.all-convos')).toContainText('No archived conversations');
 } finally { release(); fake.settings.managedDelay=null; }
 await expect(page.locator('.cv-list')).toContainText('Old campaign notes',{timeout:20000});
 expect(await page.evaluate(()=>(window as unknown as {kept?:boolean}).kept),'the page was never loaded again').toBe(true);
});

test('a Contributor sees no control, and the server refuses their read and their save',async({page})=>{
 await agentPage('reviewer@example.com',page);
 const overlay=page.getByRole('dialog',{name:'Settings'});
 await expect(overlay.locator('#set-h-identity')).toBeVisible();
 await expect(overlay.locator('#set-archive')).toHaveCount(0);
 await expect(overlay.locator('#set-h-conversations')).toHaveCount(0);
 const read=await page.request.get(`/api/settings-parts?company=${company}&part=archive&agent=${lead}`);
 expect(read.status()).toBe(403);
 const refused=await page.request.post('/api/agent-page',{data:{company,agent:lead,changes:{archive:{on:false,days:7}}}});
 expect(refused.status()).toBe(403);
 expect(await refused.json()).toEqual({error:'agentPageNotAllowed'});
 expect(sessionsConfig()).toEqual({auto_archive:true,auto_archive_days:7});
});
