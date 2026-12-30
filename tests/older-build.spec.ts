import { test, expect, freshSeed, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #5250: a tab left open across an update holds the server actions of the build that drew it, and the running build knows
// none of them. Each action this page sends names one no build has, so the real server answers it as it answers such a tab.
const company='10000000-0000-0000-0000-000000000001', omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`, agent=randomUUID(), conversation=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo); fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads',null);
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

test('a tab of an older build reads its chat with no notice, says gtmworks was updated when a press is refused, and works once reloaded',async({page,clientErrors})=>{
 test.setTimeout(120000);
 clientErrors.expect({source:'server-action',message:'A server action of an older build was refused with status 409'});
 let older=true;
 await page.route('**/c/rs-learning/**',async route=>{
  const headers=route.request().headers();
  if(!older||!headers['next-action']) return route.fallback();
  await route.continue({headers:{...headers,'next-action':`7f${'0'.repeat(40)}`}});
 });
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 const box=page.getByLabel('Message',{exact:true}), notice=page.locator('.failure-notice');
 // A reply that lands while the chat is open is read by the page itself.
 const marks:number[]=[];
 page.on('response',answer=>{ if(answer.url().endsWith('/api/conversation-read')) marks.push(answer.status()); });
 await box.fill('Plan the launch.\nREPLY The launch is planned.'); await box.press('Enter');
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('The launch is planned.',{timeout:20000});
 const unread=async()=>{
  const {chats}=await (await page.request.get(`/api/sidebar?company=${company}&person=${omar}`)).json() as {chats:{id:string,unread?:boolean}[]|null};
  const chat=chats?.find(each=>each.id===conversation);
  return chat?!!chat.unread:'not listed';
 };
 await expect.poll(unread,{timeout:20000}).toBe(false);
 expect(marks.length).toBeGreaterThan(0); expect(new Set(marks)).toEqual(new Set([200]));
 await expect(notice).toHaveCount(0);
 // A press is refused: the page says why, and stays as it is until the person reloads it.
 await box.fill('Half a thought about the budget');
 const row=page.locator('#sb-recent .thread-row').filter({has:page.locator(`a[href$="${conversation}"]`)});
 const pin=async()=>{ await row.hover(); await row.getByRole('button',{name:/^More: /}).click(); await page.getByRole('menuitem',{name:/^Pin/}).click(); };
 const pinned=async()=>(await laneRowsAsync(`select pinned_at from public.conversations where id='${conversation}'`))[0].pinned_at!==null;
 await pin();
 await expect(notice).toContainText('gtmworks was updated while this page was open. Reload the page to go on.');
 await expect(notice).not.toContainText(/connection/i);
 expect(await pinned()).toBe(false);
 // The page the running build draws has its actions, and what was typed.
 older=false;
 await notice.getByRole('button',{name:'Reload'}).click();
 await expect(notice).toHaveCount(0);
 await expect(box).toHaveValue('Half a thought about the budget',{timeout:20000});
 await pin();
 await expect.poll(pinned,{timeout:20000}).toBe(true);
 await expect(notice).toHaveCount(0);
});
