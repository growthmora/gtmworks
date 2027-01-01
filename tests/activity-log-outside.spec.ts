import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// What Agents changed outside, in the Activity log (#5939), through both doors: the filter of its own full, empty and unread, a line
// that opens its details and leads to where it came from, and the reader who may not read that chat. Whose lines a reader is given
// is tests/screen-log-outside.test.mjs's, and what a line holds tests/plugin-outward-acts.test.mjs's.
const company='10000000-0000-0000-0000-000000000001', owner='20000000-0000-0000-0000-000000000001', lead=randomUUID(), chat=randomUUID();
const profile=`co-${company.replaceAll('-','')}`, log='/c/pq-learning/log';
let fake:Awaited<ReturnType<typeof laneHermes>>, task:string;
test.describe.configure({mode:'default'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo); fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.kanban.makeBoard({slug:'launch',name:'Launch'}); task=fake.settings.kanban.on('launch')!.task({title:'Plan the launch',status:'ready'}).id;
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${chat}','${company}','${owner}','${lead}','Lead','s-outside');
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });
const act=(seq:number,said:object)=>({seq,id:`a${seq}`,at:Date.now()/1000-600+seq,ended:null,agent:profile,agent_name:'Lead',place:'chat',place_id:'s-outside',board:'',sessions:['s-outside'],app:'meta-ads',
 tool:'update_entities',marked:true,message:false,target:'campaign_id 120',fields:[],amount:null,link:'',state:'done',why:'',yes:'message',yes_id:'',...said});
test.beforeEach(()=>{ fake.settings.outwardActsFail=false; fake.settings.outwardActs=[
 act(1,{tool:'archive_page',app:'notion',marked:false,target:'page_id 7f21',yes:'standing'}),
 act(2,{state:'refused',place:'task',place_id:task,board:'launch',sessions:[],why:'approvals.tools "mcp__meta_ads__update_entities"',yes:'nobody'}),
 act(3,{app:'gmail',tool:'send_email',message:true,target:'to mona@example.com',fields:[{name:'body',chars:412},{name:'api_key',hidden:true}],yes:'request',place:'team'}),
 act(4,{fields:[{name:'status',after:'PAUSED',before:'ACTIVE'},{name:'daily_budget',after:'5000'}],amount:{name:'daily_budget',value:'5000',currency:'EGP'},link:'https://ads.example.com/120'}),
]; });
const rows=(page:Page)=>page.locator('.lgp-body .lg-row');
const line=(page:Page,words:string)=>rows(page).filter({hasText:words});
const open=async(page:Page,words:string)=>{ await line(page,words).locator('summary').click(); return line(page,words).locator('dl'); };

for(const width of [1440,390]) test(`what Agents changed outside is a filter of its own, whose line opens its details and leads to its chat, at ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});
 await signIn(page,'omar@example.com',log);
 await expect(rows(page).first()).toBeVisible();
 const before=await rows(page).count(); expect(before).toBeGreaterThan(4);
 await expect(page.getByText('changed something in Meta Ads')).toHaveCount(0);
 await page.getByLabel('Kind',{exact:true}).selectOption({label:'Changed outside'});
 await expect(page).toHaveURL(/\/log\?kind=outside$/);
 await expect(rows(page)).toHaveCount(4);
 await expect(rows(page).locator('.lg-line')).toHaveText(['Lead changed something in Meta Ads','Lead sent a message through gmail','Lead was refused a change in Meta Ads','Lead may have changed something in Notion']);
 await expect(page.getByText('What an agent does on its screen or by a script is not seen here.')).toBeVisible();

 const sent=await open(page,'sent a message');
 await expect(sent).toContainText('412 characters, not kept'); await expect(sent).toContainText('Hidden, because it may be a secret'); await expect(sent).toContainText('A permission request a person answered');
 const refused=await open(page,'was refused');
 await expect(refused).toContainText('approvals.tools "mcp__meta_ads__update_entities"'); await expect(refused.getByRole('link',{name:'Open the task'})).toHaveAttribute('href',`/c/pq-learning/work/kanban?card=${task}&board=launch`);
 const done=await open(page,'changed something in Meta Ads');
 await expect(done).toContainText('5000 EGP'); await expect(done).toContainText('ACTIVE'); await expect(done).toContainText('PAUSED');
 await expect(done.getByRole('link',{name:'Open in Meta Ads'})).toHaveAttribute('href','https://ads.example.com/120');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)).toBeLessThanOrEqual(0);
 await done.getByRole('link',{name:'Open the chat'}).click();
 await expect(page).toHaveURL(new RegExp(`/c/pq-learning/conversations/${chat}$`));
});

test('a Member who may not read the chat is led nowhere by its line',async({page})=>{
 await signIn(page,'viewer@example.com',`${log}?kind=outside`);
 const done=await open(page,'changed something in Meta Ads');
 await expect(done).toContainText('In a private chat'); await expect(done.getByRole('link',{name:'Open the chat'})).toHaveCount(0);
});

test('with nothing changed outside the filter says so, and an Engine that does not answer is said and asked again',async({page})=>{
 fake.settings.outwardActs=[];
 await signIn(page,'omar@example.com',`${log}?kind=outside`);
 await expect(page.getByText('No agent has changed anything outside yet.')).toBeVisible();
 fake.settings.outwardActsFail=true;
 await page.reload();
 await expect(page.getByText('What agents changed outside could not be read just now.')).toBeVisible(); await expect(page.locator('.lgp-count')).toBeEmpty();
 fake.settings.outwardActsFail=false; fake.settings.outwardActs=[act(1,{})];
 await page.getByRole('link',{name:'Try again'}).click();
 await expect(rows(page)).toHaveCount(1);

});
