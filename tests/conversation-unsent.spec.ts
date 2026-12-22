import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { settled } from './settled';

// #1940: a send whose prompt.submit answer is lost and whose message the session never receives is drawn as not sent,
// with "Send again" and a line saying it may then appear twice; nothing is sent on its own. A press sends the words and
// the files this tab still holds once, as a new Turn, and after a reload the words are offered again.
const query=(sql:string)=>promisify(execFile)('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`update public.people set language='en' where id='${omar}'`);
 await query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ fake.settings.chat.holdOnSubmit=0; await fake.close(); });

const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const unsent=(page:Page)=>page.locator('[data-outcome=unsent]');
const mine=(page:Page,text:string)=>page.locator('.msg[data-author=person]').filter({hasText:text});
const open=async(page:Page,conversation:string)=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 // The live transcript, not the server's first-messages preview or the loading skeleton (#2185, #3028): a send pressed
 // before it is drawn waits for it, and its Turn is only followed from there. A loaded shard lands the transcript after
 // the press (16s, seen on #2185), so the page is waited for before anything is sent. The two frames let the transcript
 // hand its live value to the composer.
 await settled(page.locator('.transcript:not(.sk-hold):not(.transcript--first)'),'the Conversation',{timeout:30000});
 await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
};

test('a lost send offers Send again with its words and file, sends only on the press, and offers its words again after a reload',async({page,context})=>{
 test.setTimeout(300000);
 const first=randomUUID(); const second=randomUUID();
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
  ('${first}','${company}','${omar}','${lead}','Lead',null),('${second}','${company}','${omar}','${lead}','Lead',null)`);
 const other=await context.newPage();
 await Promise.all([open(page,first),open(other,second)]);
 // A file the first send carries, as the tab chose it. The send reads the files the box holds, so wait until the
 // chosen one is in it (#2185): a loaded shard can still be reading the file, and a press before it lands sends the words alone.
 await page.locator('.composer input[type=file]').setInputFiles([{name:'brief.txt',mimeType:'text/plain',buffer:Buffer.from('The brief.')}]);
 await expect(page.locator('.composer .att')).toContainText('brief.txt');
 // Both handles the submit without taking it or answering: the Engine's socket stays open, and the session keeps no row.
 fake.settings.chat.holdOnSubmit=2;
 await box(page).fill('Plan the lost launch');
 // The Send button is the box's own send after the file is in: Enter can reach a key handler from before the file was
 // taken, and the message is then sent without it.
 await expect(page.locator('.composer__send')).toBeEnabled({timeout:20000});
 await page.locator('.composer__send').click();
 await box(other).fill('Plan the lost digest');
 await box(other).press('Enter');
 await expect(mine(page,'Plan the lost launch')).toBeVisible({timeout:20000});
 await expect(mine(other,'Plan the lost digest')).toBeVisible({timeout:20000});
 // Their answers were lost and no Turn began: both are drawn as not sent, with their words and no send of their own.
 await expect(unsent(page)).toContainText('Not sent',{timeout:180000});
 await expect(unsent(other)).toContainText('Not sent',{timeout:180000});
 await expect(mine(page,'Plan the lost launch')).toBeVisible();
 await expect(mine(other,'Plan the lost digest')).toBeVisible();
 await expect(page.getByRole('button',{name:'Send again'})).toBeVisible();
 await expect(other.getByRole('button',{name:'Send again'})).toBeVisible();
 expect(fake.settings.chat.submitted,'nothing is sent again on its own').toHaveLength(0);
 // The second page opened again: the words are still offered, and only the press sends them.
 await other.reload();
 await expect(unsent(other)).toContainText('Not sent',{timeout:30000});
 await expect(mine(other,'Plan the lost digest')).toBeVisible();
 expect(fake.settings.chat.submitted,'a reload sends nothing').toHaveLength(0);
 // Send again from the first page: the words and the file go once, as one Turn.
 await unsent(page).getByRole('button',{name:'Send again'}).click();
 await expect.poll(()=>fake.settings.chat.submitted.length,{timeout:30000}).toBe(1);
 expect(fake.settings.chat.submitted[0].text).toContain('Plan the lost launch');
 expect(fake.settings.chat.submitted[0].text).toMatch(/brief(-\d+)?\.txt/);
 expect(fake.settings.chat.attached.some(file=>file.name==='brief.txt'),'the file went with the words').toBe(true);
 // And from the reloaded page: its words once, as its own Turn.
 await unsent(other).getByRole('button',{name:'Send again'}).click();
 await expect.poll(()=>fake.settings.chat.submitted.length,{timeout:30000}).toBe(2);
 expect(fake.settings.chat.submitted[1].text).toContain('Plan the lost digest');
 await expect(unsent(page)).toHaveCount(0);
 await expect(unsent(other)).toHaveCount(0);
});
