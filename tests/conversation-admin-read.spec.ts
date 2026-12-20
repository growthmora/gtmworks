import { test, expect, laneRunAsync, laneRowsAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #3902: a Member writes in their Conversation and its live Turn is held; an Administrator finds it under People in All
// conversations, opens it with its composer and acts hidden, follows the live Turn and reads the reply. The Member's
// unread mark and read_at stay as they were, and the Conversation never counts in the Administrator's unread count.
const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001';
const member='20000000-0000-0000-0000-000000000003';
const profile=`co-${company.replaceAll('-','')}`;

test('an Administrator finds, opens and reads a Member\'s Conversation, live Turn included, leaving the Member\'s unread mark unchanged',async({browser})=>{
 test.setTimeout(180000);
 const fake=await laneHermes();
 const lead=randomUUID();
 let memberContext:Awaited<ReturnType<typeof browser.newContext>>|null=null;
 let adminContext:Awaited<ReturnType<typeof browser.newContext>>|null=null;
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  await laneRunAsync(`do $$ begin
   delete from public.conversations where company_id='${company}';
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
  await laneRunAsync(`update public.people set name='Mona' where id='${member}'; update public.people set name='Omar' where id='${owner}';`);
  memberContext=await browser.newContext(); const writer=await memberContext.newPage();
  await signIn(writer,'reviewer@example.com','/c/rs-learning/home');
  await writer.locator('.sidebar').getByRole('link',{name:'New chat',exact:true}).click();
  await expect(writer.locator('.chat .empty-chat h2')).toContainText('Lead');
  const mark=`Admin reads this plan ${randomUUID().slice(0,6)}`;
  await writer.getByLabel('Message',{exact:true}).fill(`${mark}\nDELAY 60\nREPLY Finished.`);
  await writer.getByRole('button',{name:'Send',exact:true}).click();
  await expect(writer).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
  const conversation=writer.url().split('/').pop()!;
  await expect.poll(()=>fake.settings.chat.held.size,{timeout:20000}).toBeGreaterThan(0);
  await memberContext.close(); memberContext=null;
  // The Member's Conversation is unread for them, and its reading is pinned at a known time the Administrator's read must
  // leave alone.
  await laneRunAsync(`update public.conversations set read_at=now()-interval '1 hour', pinned_at=null where id='${conversation}'`);
  const before=(await laneRowsAsync<{read_at:string|null,pinned_at:string|null}>(`select read_at::text,pinned_at::text from public.conversations where id='${conversation}'`))[0];
  expect(before.read_at).toBeTruthy();

  adminContext=await browser.newContext(); const admin=await adminContext.newPage();
  await signIn(admin,'omar@example.com','/c/rs-learning/conversations');
  await expect(admin.locator('#sb-recent')).toBeVisible();
  await expect(admin.locator('#sb-recent')).not.toContainText(mark);
  await expect(admin.locator('#sb-recent .lhead .lcount')).toHaveCount(0);
  await expect(admin.locator('.cv-list .cv-row')).toHaveCount(0);
  await admin.getByRole('button',{name:'Filter conversations'}).click();
  const panel=admin.getByRole('dialog',{name:'Filter conversations'});
  await expect(panel.getByRole('checkbox',{name:'Me'})).toHaveAttribute('aria-checked','true');
  await expect(panel.getByRole('checkbox',{name:/Everyone/})).toBeVisible();
  await panel.getByRole('checkbox',{name:/Mona/}).click();
  const row=admin.locator('.cv-list .cv-row').filter({hasText:mark});
  await expect(row).toHaveCount(1,{timeout:20000});
  await expect(row.locator('.cv-owner')).toContainText('Mona');
  await expect(row.locator('.cv-owner .me__av')).toHaveCount(1);
  await row.getByRole('link').click();
  await expect(admin).toHaveURL(new RegExp(`/c/rs-learning/conversations/${conversation}$`));
  await expect(admin.locator('.msg[data-author=person]')).toContainText(mark,{timeout:20000});
  // The live Turn is followed, Steps and all, and then its reply is read as it lands.
  await expect(admin.locator('li[data-live]')).toBeVisible({timeout:20000});
  for(const live of [...fake.settings.chat.held.keys()]) fake.settings.chat.release(live);
  await expect(admin.locator('.msg[data-author=agent]:not([data-live])')).toContainText('Finished.',{timeout:20000});
  // The composer and the acts on another person's Conversation stay hidden (#3903 opens them).
  await expect(admin.getByLabel('Message',{exact:true})).toHaveCount(0);
  await expect(admin.getByRole('button',{name:'More: this conversation'})).toHaveCount(0);
  await expect(admin.getByRole('button',{name:'Read aloud'})).toHaveCount(0);
  await expect(admin.locator('[data-act="regenerate"], [data-act="edit"]')).toHaveCount(0);
  // Nothing of the owner's changed, and the Administrator's unread count still counts none of it.
  const after=(await laneRowsAsync<{read_at:string|null,pinned_at:string|null}>(`select read_at::text,pinned_at::text from public.conversations where id='${conversation}'`))[0];
  expect(after).toEqual(before);
  await expect(admin.locator('#sb-recent .lhead .lcount')).toHaveCount(0);
 } finally {
  await memberContext?.close().catch(()=>{});
  await adminContext?.close().catch(()=>{});
  await fake.close();
 }
});
