import { test, expect, laneRunAsync, laneRowsAsync } from './fresh-seed';
import type { Request } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #3902, #3903: a Member writes in their Conversation; an Administrator finds it under People in All conversations, opens
// it with its composer and acts, writes there and stops the Turn; the Member reloads and sees the Administrator's message
// under the Administrator's name and photo. The Member's unread mark and read_at stay as they were, and the Conversation
// never counts in the Administrator's unread count.
const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001';
const member='20000000-0000-0000-0000-000000000003';
const profile=`co-${company.replaceAll('-','')}`;

test('an Administrator finds a Member\'s Conversation, writes in it and stops the Turn, and the Member reloads to see the writer\'s name and photo',async({browser})=>{
 test.setTimeout(180000);
 const fake=await laneHermes();
 const lead=randomUUID();
 let memberContext:Awaited<ReturnType<typeof browser.newContext>>|null=null;
 let adminContext:Awaited<ReturnType<typeof browser.newContext>>|null=null;
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  await laneRunAsync(`do $$ begin
   delete from public.conversations where company_id='${company}';
   delete from public.hermes_agents where company_id='${company}';
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
  await laneRunAsync(`update public.people set name='Mona', photo=null where id='${member}'; update public.people set name='Omar', photo='${owner}/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png' where id='${owner}';`);
  memberContext=await browser.newContext(); const writer=await memberContext.newPage();
  // The Member's own page marks its chat read as it opens and again as the reply lands, and the server still stores a
  // mark whose page has closed (#4625): each act the page sends is kept, and none leaves it once it is `leaving`.
  const acts:Request[]=[]; let leaving=false;
  await writer.route('**/c/rs-learning/**',async route=>{
   if(!route.request().headers()['next-action']) return route.fallback();
   if(leaving) return;
   acts.push(route.request()); await route.fallback();
  });
  await signIn(writer,'reviewer@example.com','/c/rs-learning/home');
  await writer.locator('.sidebar').getByRole('link',{name:'New chat',exact:true}).click();
  await expect(writer.locator('.chat .empty-chat h2')).toContainText('Lead');
  const mark=`Member starts this plan ${randomUUID().slice(0,6)}`;
  await writer.getByLabel('Message',{exact:true}).fill(`${mark}\nREPLY Started.`);
  await writer.getByRole('button',{name:'Send',exact:true}).click();
  await expect(writer).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
  const conversation=writer.url().split('/').pop()!;
  await expect(writer.locator('.msg[data-author=agent]')).toContainText('Started.',{timeout:20000});
  leaving=true;
  await Promise.all(acts.map(act=>act.response()));
  await memberContext.close(); memberContext=null;
  // The Member's Conversation is unread for them, and its reading is pinned at a known time the Administrator's act must
  // leave alone.
  await laneRunAsync(`update public.conversations set read_at=now()-interval '1 hour', pinned_at=null where id='${conversation}'`);
  const before=(await laneRowsAsync<{read_at:string|null,pinned_at:string|null}>(`select read_at::text,pinned_at::text from public.conversations where id='${conversation}'`))[0];
  expect(before.read_at).toBeTruthy();

  adminContext=await browser.newContext(); const admin=await adminContext.newPage();
  await signIn(admin,'omar@example.com','/c/rs-learning/conversations');
  await expect(admin.locator('#sb-recent')).toBeVisible();
  await expect(admin.locator('#sb-recent')).not.toContainText(mark);
  await expect(admin.locator('#sb-recent .lhead .lcount')).toHaveCount(0);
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
  // The composer and the acts are open to the Administrator (#3903).
  await expect(admin.getByLabel('Message',{exact:true})).toBeVisible();
  await expect(admin.getByRole('button',{name:'More: this conversation'})).toBeVisible();
  const adminMark=`Admin writes this plan ${randomUUID().slice(0,6)}`;
  await admin.getByLabel('Message',{exact:true}).fill(`${adminMark}\nDELAY 60\nREPLY Finished.`);
  await admin.getByRole('button',{name:'Send',exact:true}).click();
  await expect(admin.locator('.msg[data-author=person]').filter({hasText:adminMark})).toBeVisible({timeout:20000});
  await expect.poll(()=>fake.settings.chat.held.size,{timeout:20000}).toBeGreaterThan(0);
  await admin.getByRole('button',{name:'Stop Lead'}).click();
  await expect(admin.getByRole('button',{name:'Stop Lead'})).toHaveCount(0,{timeout:20000});
  // Nothing of the owner's changed, and the Administrator's unread count still counts none of it.
  const after=(await laneRowsAsync<{read_at:string|null,pinned_at:string|null}>(`select read_at::text,pinned_at::text from public.conversations where id='${conversation}'`))[0];
  expect(after).toEqual(before);
  await expect(admin.locator('#sb-recent .lhead .lcount')).toHaveCount(0);
  await adminContext.close(); adminContext=null;

  // The Member reloads the Conversation and sees the Administrator's message under the Administrator's name and photo.
  memberContext=await browser.newContext(); const reader=await memberContext.newPage();
  await signIn(reader,'reviewer@example.com',`/c/rs-learning/conversations/${conversation}`);
  const adminMessage=reader.locator('.msg[data-author=person]').filter({hasText:adminMark});
  await expect(adminMessage).toBeVisible({timeout:20000});
  await expect(adminMessage.locator('.sender bdi')).toHaveText('Omar');
  await expect(adminMessage.locator('.sender img')).toHaveAttribute('src',`/api/profile/photo/${owner}?v=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png`);

  // The Member leaves: their Conversation stays, still under their name, and People still finds it.
  await memberContext.close(); memberContext=null;
  await laneRunAsync(`update public.members set removed_at=now() where company_id='${company}' and person_id='${member}'`);
  adminContext=await browser.newContext(); const later=await adminContext.newPage();
  await signIn(later,'omar@example.com','/c/rs-learning/conversations');
  await later.getByRole('button',{name:'Filter conversations'}).click();
  await later.getByRole('dialog',{name:'Filter conversations'}).getByRole('group',{name:'Left the Company'}).getByRole('checkbox',{name:/Mona/}).click();
  const left=later.locator('.cv-list .cv-row').filter({hasText:mark});
  await expect(left).toHaveCount(1,{timeout:20000});
  await expect(left.locator('.cv-owner')).toContainText('Mona');
 } finally {
  await memberContext?.close().catch(()=>{});
  await adminContext?.close().catch(()=>{});
  await fake.close();
 }
});
