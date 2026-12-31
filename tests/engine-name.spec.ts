import { test, expect, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';
import { giveSharedSpace } from './shared-space';
import { engineName } from './ui-words.mjs';

// A person never reads the Engine's name (#286): not in the interface, and not in the seed's
// agents shown in the sidebar. Alder gets a connected profile and a shared space (#122) below; PQ Learning is walked as
// the seed and the earlier tests leave it.
const company='10000000-0000-0000-0000-000000000003';
const owner='20000000-0000-0000-0000-000000000001';
const pages=['/c/alder/home','/c/alder/agents','/c/alder/settings?section=usage','/c/pq-learning/agents'];
// A file path: home-relative, absolute under a home or system folder, a Windows drive, or inside a dot-folder such as
// .config/. A URL, a version such as 0.23.0 and a fraction such as 1/2 are not paths.
const filePath=/~\/|(?:^|[\s"'(=])(?:\/(?:home|root|Users|opt|var|etc|usr|tmp|data|srv|mnt)\/|[A-Za-z]:\\|\.[A-Za-z][\w-]*\/)/m;
// A Company's shared space in the Engine (#122).
const spaceName=/cs-[0-9a-f]{32}/;
const query=(sql:string)=>laneRunAsync(sql);
// Everything a person can read or hear: the title, the visible text, and labels, placeholders and tooltips.
const readable=(page:Page)=>page.evaluate(()=>[document.title,document.body.innerText,
 ...[...document.querySelectorAll('[aria-label],[placeholder],[title],[alt]')].flatMap(element=>['aria-label','placeholder','title','alt'].map(name=>element.getAttribute(name)||''))].join('\n'));

test('page titles, the sidebar, Agent pages and the settings overlay never name the Engine, and the overlay shows no file path',async({page})=>{
 const agent=randomUUID(), conversation=randomUUID();
 // The settings overlay (#26): its Company section, its Agents and the main Agent's page.
 const overlay=['/c/alder/settings','/c/alder/settings?section=agents',`/c/alder/agents/${agent}/settings`];
 for(const [sample,isPath] of [['~/.hermes/config.yaml',true],['/opt/data/profiles/co-1',true],['C:\\Users\\omar',true],['1/2',false],['0.23.0',false],['http://localhost',false]] as const) expect(filePath.test(sample),sample).toBe(isPath);
 // A main agent on a profile, so the agent rows are on screen too.
 await query(`insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${agent}','${company}','Lead',true,'co-${company.replaceAll('-','')}')`);
 await giveSharedSpace(null,company);
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values ('${conversation}','${company}','${owner}','${agent}','Lead')`);
 try {
  // Omar is the Owner of Alder and PQ Learning, so he sees their Agent screens.
  await signIn(page,'omar@example.com','/c/alder/home');
  for(const path of [...pages,...overlay]) {
   await page.goto(path);
   await expect(page.locator('html')).toHaveAttribute('lang','en');
   if(path==='/c/alder/agents') await expect(page.getByRole('main').getByRole('list',{name:'Agents'}).getByRole('link',{name:/^Lead/})).toBeVisible();
   // No Engine answers here, so Name is its row (#1569: the field needs the Agent's own profile read).
   if(path===overlay[2]) await expect(page.locator('#set-name-val')).toContainText('Lead');
   const text=await readable(page);
   expect(text.length,path).toBeGreaterThan(0);
   expect(text,path).not.toMatch(engineName);
   if(overlay.includes(path)) expect(text,path).not.toMatch(filePath);
   expect(await page.content(),path).not.toMatch(spaceName);
  }
  // What the Conversation reads: the composer's Agents and the Conversation's messages, read from its Engine session (#883).
  for(const read of [`/api/conversations?company=${company}`,`/api/conversations?company=${company}&conversation=${conversation}&intent=read`]) {
   const answer=await page.request.get(read);
   expect(answer.status(),read).toBe(200);
   expect(await answer.text(),read).not.toMatch(spaceName);
  }
 } finally {
  await query(`delete from public.conversations where id='${conversation}'`);
  await query(`delete from public.company_shared_spaces where company_id='${company}'`);
  await query(`delete from public.hermes_agents where id='${agent}'`);
 }
});
