import { test, expect, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// One post, the whole way (lab), through the server and the database: a Contributor writes it and sends it, a Manager
// decides it on Today, it goes out by hand and its numbers come back; and what each Role may not do is refused by the
// server itself, not only left off the page. What the pages draw is tests/components/{studio,today}.test.tsx's.
const company='10000000-0000-0000-0000-000000000001', studio='/c/rs-learning/studio';
const post=async()=>(await laneRowsAsync<{status:string,url:string|null,title:string}>(`select status,published_url as url,content->>'title' as title from public.posts where company_id='${company}' order by created_at desc limit 1`))[0];
const ask=(page:Page,data:object)=>page.request.post('/api/studio/posts',{data:{company,...data}});
test.beforeAll(async()=>{ await laneRunAsync(`delete from public.posts where company_id='${company}'`); });
test.afterAll(async()=>{ await laneRunAsync(`delete from public.posts where company_id='${company}'`); });

test('a Contributor writes a post, a Manager approves it on Today, it is published by hand and its numbers are kept',async({browser})=>{
 test.setTimeout(120000);
 const fake=await laneHermes(), writer=await (await browser.newContext()).newPage(), manager=await (await browser.newContext()).newPage();
 try {
  await signIn(writer,'reviewer@example.com',studio);
  await writer.getByRole('button',{name:'New post',exact:true}).click();
  const editor=writer.getByRole('dialog');
  await editor.getByRole('textbox',{name:'Title',exact:true}).fill('Cold brew in winter');
  await editor.getByRole('textbox',{name:'Caption',exact:true}).fill('Slow, cold and sweet. Come and taste it.');
  await expect(editor.getByRole('status').filter({hasText:/^Saved$/})).toBeVisible();
  await expect(editor.getByRole('button',{name:'Approve',exact:true})).toHaveCount(0);
  await editor.getByRole('button',{name:'Send for review'}).click();
  await expect.poll(post).toMatchObject({status:'review',title:'Cold brew in winter'});
  const id=new URL(writer.url()).searchParams.get('post')!;
  // The server refuses what the page does not offer.
  const refused=await ask(writer,{post:id,act:'approve',expected:2});
  expect(refused.status()).toBe(403); expect((await post()).status).toBe('review');

  // It is the Manager's to decide: counted on the rail and the Inbox, drawn whole on Today.
  await signIn(manager,'manager@example.com','/c/rs-learning/home');
  const deck=manager.locator('.td-deck');
  await expect(deck.getByRole('heading',{name:'Cold brew in winter'}).first()).toBeVisible();
  await expect(manager.locator('[data-place="inbox"]:visible .rail-badge')).toHaveText('1');
  await deck.getByRole('button',{name:/^Approve/}).first().click();
  await expect.poll(async()=>(await post()).status).toBe('approved');
  await expect(manager.getByRole('heading',{name:'Nothing needs you'})).toBeVisible();

  // Any writer takes it out by hand, and adds what it did.
  await writer.goto(`${studio}?post=${id}`);
  await editor.getByRole('textbox',{name:/^Link to the published post/}).fill('instagram.com/p/abc');
  await editor.getByRole('button',{name:'Mark as published'}).click();
  await expect.poll(post).toMatchObject({status:'published',url:'https://instagram.com/p/abc'});
  await expect(editor.getByText('How did it do?')).toBeVisible();
 } finally { await fake.close(); await writer.context().close(); await manager.context().close(); }
});

test('a Viewer reads the Studio and the server refuses every write of theirs; a stranger to the Company reads nothing',async({page,browser})=>{
 await laneRunAsync(`insert into public.posts(id,company_id,content) values (gen_random_uuid(),'${company}','{"title":"Sour or bitter?","caption":"Sour is a fast shot."}')`);
 await signIn(page,'viewer@example.com',studio);
 await expect(page.getByRole('button',{name:'New post',exact:true})).toHaveCount(0);
 await page.goto(`${studio}?view=pipeline`);
 await expect(page.getByText('Sour or bitter?').first()).toBeVisible();
 expect((await ask(page,{post:crypto.randomUUID(),act:'save',content:{title:'Mine'},at:null,expected:0})).status()).toBe(403);
 expect((await page.request.post('/api/studio/brand',{data:{company,kit:{},expected:0}})).status()).toBe(403);
 const other=await browser.newContext(), stranger=await other.newPage();
 try {
  const read=await stranger.request.get(`/api/studio/posts?company=${company}`);
  expect([401,403,404]).toContain(read.status()); expect(await read.text()).not.toContain('Sour');
 } finally { await other.close(); }
});
