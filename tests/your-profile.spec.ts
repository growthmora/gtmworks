import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { seededPassword, signIn } from './sign-in';

// #3418 (spec #3415), #3701: one door into Settings and a person's own profile. The rail's You, named with the person and
// their face, opens Your profile and Your account, and the gear above it opens Settings (on a phone the drawer's foot keeps
// the person row). Your profile changes the
// person's own name and photo, and nobody else's, an Administrator included; a photo over 2 MB or a file that is not an
// image is refused with why, and removing a photo brings the initial back. "More" opens the pages the sidebar has no entry
// for, and Your account holds the theme and language (ADR 0070: none to choose), the Plan board part and leaving. A changed name over a chat's
// messages is tests/team-chat-team.spec.ts's, and the Plan board's people view reading the name and photo is
// supabase/tests/person_name_photo.sql's.
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const slug='rs-learning';
// A person who shares no Company with Omar: signed in, they are told there is no photo of his.
const outsider={id:'34180000-0000-0000-0000-000000000001',email:'outsider-3418@example.test'};
const settingsOf=(page:Page)=>page.getByRole('main',{name:'Settings'});
const person=(page:Page)=>page.locator('#btn-you');
// Your profile, from the rail's You.
const openProfile=async(page:Page)=>{ await person(page).click(); await page.getByRole('menuitem',{name:'Your profile'}).click(); };
// A square PNG of one pixel: a photo the browser can draw and crop.
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==','base64');
const nameOf=async(id:string)=>(await laneRowsAsync<{name:string}>(`select name from public.people where id='${id}'`))[0]?.name;
const photoOf=async(id:string)=>(await laneRowsAsync<{photo:string|null}>(`select photo from public.people where id='${id}'`))[0]?.photo;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 await laneRunAsync(`update public.people set name=case id when '${omar}' then 'Omar' when '${manager}' then 'Nour' else name end,language='en',theme='device' where id in ('${omar}','${manager}')`);
 await laneRunAsync(`do $$ begin
  insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) values
   ('00000000-0000-0000-0000-000000000000','${outsider.id}','authenticated','authenticated','${outsider.email}',extensions.crypt('${seededPassword}',extensions.gen_salt('bf')),now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
  insert into auth.identities(id,user_id,identity_data,provider,provider_id,last_sign_in_at,created_at,updated_at)
   values ('${outsider.id}','${outsider.id}',jsonb_build_object('sub','${outsider.id}','email','${outsider.email}'),'email','${outsider.email}',now(),now(),now());
  insert into public.people(id,name,language) values ('${outsider.id}','Outsider','en');
 end $$;`);
});
test.afterEach(async()=>{ await laneRunAsync(`update public.people set name=case id when '${omar}' then 'Omar' else 'Nour' end,language='en',theme='device',photo=null where id in ('${omar}','${manager}')`); });

test('the rail\'s You opens Your profile and Your account, and the gear opens Settings, both named',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/${slug}/home`);
 const row=person(page), gear=page.locator('.shell-rail #btn-settings');
 await expect(row).toHaveAccessibleName(/^You: Omar, /);
 await expect(gear).toHaveAccessibleName('Settings');
 // The gear opens Settings itself; You opens its two pages, and no theme button is anywhere.
 await expect(gear).not.toHaveAttribute('aria-haspopup',/.+/);
 await expect(row).toHaveAttribute('aria-haspopup','menu');
 await expect(page.locator('#btn-theme')).toHaveCount(0);
 await row.click();
 await expect(page.getByRole('menuitem')).toHaveText(['Your profile','Your account']);
 await page.getByRole('menuitem',{name:'Your profile'}).click();
 const settings=settingsOf(page);
 await expect(settings).toBeVisible();
 await expect(page).toHaveURL(new RegExp(`/c/${slug}/settings\\?section=profile$`));
 await expect(settings.locator('#sov-nav-profile')).toHaveAttribute('aria-current','page');
 await expect(settings.getByLabel('Name',{exact:true})).toHaveValue('Omar');
 // Settings are a page of the frame (#3812): the rail stays in reach, and Back returns to the page before.
 await page.goBack();
 await expect(settings).toHaveCount(0);
 await expect(page).toHaveURL(new RegExp(`/c/${slug}/home$`));
 // The keyboard alone opens Settings from the gear.
 await gear.focus();
 await page.keyboard.press('Enter');
 await expect(settings).toBeVisible();
 await expect(page).toHaveURL(new RegExp(`/c/${slug}/settings$`));
});

// #3701: the rail's More holds the pages the rail has no place for (the Inbox and Agents are its places now).
test('More opens Home, Skills, Library and Usage',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/${slug}/chat`);
 const more=page.locator('#btn-more'), menu=page.getByRole('menu',{name:'More sections'});
 for(const [path,name] of [['home','Home'],['skills','Skills'],['library','Library'],['usage','Usage']]) {
  await expect(more).toHaveAttribute('aria-expanded','false');
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded','true');
  const link=menu.getByRole('menuitem',{name,exact:true});
  // Usage opens Settings' own address, never the old /usage that only redirects there (#3483): that redirect, left under
  // Settings, sent the router back to them over and over and could undo Close, leaving the page out of reach.
  if(path==='usage') await expect(link).toHaveAttribute('href',`/c/${slug}/settings?section=usage&period=30`);
  const from=new URL(page.url()).pathname;
  await link.click();
  // Opening a page closes the list.
  await expect(menu).toHaveCount(0);
  const settings=settingsOf(page);
  // Usage is Settings' section, drawn at Settings' address; Back returns to the page it was opened from, with More in
  // reach again.
  if(path==='usage') {
   await expect(page).toHaveURL(new RegExp(`/c/${slug}/settings\\?section=usage`));
   await expect(settings.locator('#sov-nav-usage')).toHaveAttribute('aria-current','page');
   await page.goBack();
   await expect(settings).toHaveCount(0);
   await expect(page).toHaveURL(new RegExp(`${from}$`));
  } else {
   await expect(page).toHaveURL(new RegExp(`/c/${slug}/${path}$`));
   await expect(settings).toHaveCount(0);
  }
 }
});

test('Your profile changes the person\'s own name, trimmed and never empty, and the sidebar shows it at once',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/${slug}/settings?section=profile`);
 const settings=settingsOf(page), name=settings.getByLabel('Name',{exact:true}), save=settings.getByRole('button',{name:'Save profile'});
 await expect(name).toHaveValue('Omar');
 await expect(name).toHaveAttribute('maxlength','80');
 await name.fill('   ');
 await expect(save).toBeDisabled();
 await name.fill('  Omar Said  ');
 await save.click();
 await expect(page.getByText('Your profile is saved.')).toBeVisible();
 await expect(name).toHaveValue('Omar Said');
 expect(await nameOf(omar)).toBe('Omar Said');
 // The rail beside the page names the person as they are now.
 await expect(person(page)).toHaveAccessibleName(/^You: Omar Said, /);
 // Members name them as they are now, and the old name is nowhere on it.
 await page.goto(`/c/${slug}/settings?section=members`);
 await expect(settings.getByText('Omar Said').first()).toBeVisible();
 await expect(settings.getByText(/^Omar$/)).toHaveCount(0);
 // The route refuses a blank name and one too long, as the database does.
 for(const [sent,error] of [['  ','nameRequired'],['a'.repeat(81),'nameTooLong']]) {
  const answer=await page.request.put('/api/profile',{headers:{'Content-Type':'application/json'},data:JSON.stringify({person:omar,name:sent})});
  expect(answer.status()).toBe(400);
  expect((await answer.json()).error).toBe(error);
 }
 expect(await nameOf(omar)).toBe('Omar Said');
});

test('nobody changes another person\'s name or photo, an Administrator included',async({page})=>{
 test.setTimeout(120000);
 // Omar is the Company's Administrator, Nour one of its Managers.
 await signIn(page,'omar@example.com',`/c/${slug}/home`);
 const named=await page.request.put('/api/profile',{headers:{'Content-Type':'application/json'},data:JSON.stringify({person:manager,name:'Changed'})});
 expect(named.status()).toBe(409);
 const nobody=await page.request.put('/api/profile',{headers:{'Content-Type':'application/json'},data:JSON.stringify({name:'Changed'})});
 expect(nobody.status()).toBe(409);
 for(const method of ['put','delete'] as const) {
  const photo=await page.request[method](`/api/profile/photo?person=${manager}`,method==='put'?{headers:{'Content-Type':'image/png'},data:pixel}:{});
  expect(photo.status()).toBe(409);
  expect((await photo.json()).error).toBe('profileOtherPerson');
 }
 expect(await nameOf(manager)).toBe('Nour');
 expect(await photoOf(manager)).toBeNull();
 expect(await nameOf(omar)).toBe('Omar');
});

test('a photo is uploaded, cropped square and shown for the initial; one too large or not an image is refused with why; removing it brings the initial back',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/${slug}/settings?section=profile`);
 const settings=settingsOf(page), file=settings.locator('#pf-photo-file'), alert=settings.locator('.pf-err[role=alert]');
 await expect(person(page).locator('.me__av')).toHaveText('O');
 // Refused in the page before anything is sent, with why.
 await file.setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('not a photo')});
 await expect(alert).toHaveText('That file isn’t a photo. Choose a PNG, JPEG or WebP image.');
 await file.setInputFiles({name:'large.png',mimeType:'image/png',buffer:Buffer.concat([pixel,Buffer.alloc(2*1024*1024)])});
 await expect(alert).toHaveText('That photo is over 2 MB. Choose a smaller one.');
 // The route refuses both again, whatever page sent them.
 const large=await page.request.put(`/api/profile/photo?person=${omar}`,{headers:{'Content-Type':'image/png'},data:Buffer.concat([pixel,Buffer.alloc(2*1024*1024)])});
 expect(large.status()).toBe(413);
 expect((await large.json()).error).toBe('photoTooLarge');
 const text=await page.request.put(`/api/profile/photo?person=${omar}`,{headers:{'Content-Type':'image/png'},data:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')});
 expect(text.status()).toBe(400);
 expect((await text.json()).error).toBe('photoNotImage');
 expect(await photoOf(omar)).toBeNull();
 // A photo: cropped in the square, moved by the keyboard, and saved.
 await file.setInputFiles({name:'me.png',mimeType:'image/png',buffer:pixel});
 await expect(alert).toHaveCount(0);
 const crop=settings.getByRole('img',{name:'Your photo in the square it is cropped to'});
 await expect(crop).toBeVisible();
 const [width,height]=await crop.evaluate(canvas=>[(canvas as HTMLCanvasElement).width,(canvas as HTMLCanvasElement).height]);
 expect(width).toBe(height);
 await crop.focus();
 await page.keyboard.press('ArrowLeft');
 await settings.getByRole('button',{name:'Save photo'}).click();
 await expect(page.getByText('Your photo is saved.')).toBeVisible();
 expect(String(await photoOf(omar))).toMatch(new RegExp(`^${omar}/[0-9a-f]{32}\\.jpg$`));
 await expect(settings.locator('.pf-av.me__av--photo')).toBeVisible();
 // The rail beside the page shows the photo where the initial was, and the photo is served to the person who may read it.
 const face=person(page).locator('img.me__av--photo');
 await expect(face).toBeVisible();
 const src=(await face.getAttribute('src'))!;
 const served=await page.request.get(src);
 expect(served.status()).toBe(200);
 expect(served.headers()['content-type']).toBe('image/jpeg');
 // The browser asks again each time, so the route's checks run for whoever is signed in then: an unchanged photo is a
 // 304, a browser with no session is given nothing, and a signed-in person who shares no Company with him is told there is
 // no photo, even when they ask with the tag an earlier account kept.
 expect(served.headers()['cache-control']).toBe('private, no-cache');
 const again=await page.request.get(src,{headers:{'If-None-Match':served.headers().etag}});
 expect(again.status()).toBe(304);
 const address=new URL(src,page.url()).href;
 const stranger=await page.context().browser()!.newContext();
 try {
  expect((await stranger.request.get(address)).status()).toBe(401);
  const strangerPage=await stranger.newPage();
  await signIn(strangerPage,outsider.email,`/c/${slug}/home`);
  expect((await strangerPage.request.get(address)).status()).toBe(404);
  expect((await strangerPage.request.get(address,{headers:{'If-None-Match':served.headers().etag}})).status()).toBe(404);
 } finally { await stranger.close(); }
 // The same browser, whose cache kept the photo it drew: signed out and signed in as the outsider, the page asks for the
 // same address as a browser does (its cache sends the kept tag by itself) and is given nothing of the photo.
 const signOut=()=>page.evaluate(async()=>(await fetch('/api/account/sign-out',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({all:false})})).status);
 expect(await signOut()).toBe(200);
 await signIn(page,outsider.email,`/c/${slug}/home`);
 expect(await page.evaluate(async at=>{ const answer=await fetch(at); return {status:answer.status,bytes:(await answer.arrayBuffer()).byteLength}; },address)).toEqual({status:404,bytes:0});
 expect(await signOut()).toBe(200);
 await signIn(page,'omar@example.com',`/c/${slug}/home`);
 // Removed, the initial is drawn again.
 await openProfile(page);
 await settingsOf(page).getByRole('button',{name:'Remove photo'}).click();
 await expect(page.getByText('Your photo is removed.')).toBeVisible();
 expect(await photoOf(omar)).toBeNull();
 await expect(person(page).locator('.me__av')).toHaveText('O');
 await expect(person(page).locator('img')).toHaveCount(0);
});

test('Your account has no theme and language box, and holds the Plan board part and leaving',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/${slug}/settings?section=account`);
 const settings=settingsOf(page);
 // ADR 0070 stands with no box saying there is nothing to choose (#4130); the page stays dark and English.
 await expect(settings.getByRole('region',{name:'Theme and language'})).toHaveCount(0);
 await expect(settings.getByText('there is no theme or language switch',{exact:false})).toHaveCount(0);
 await expect(settings.locator('[id^="ac-lang-"], [id^="ac-th-"]')).toHaveCount(0);
 await expect(page.locator('html')).toHaveAttribute('lang','en');
 await expect(page.locator('html')).toHaveAttribute('dir','ltr');
 await expect(settings.getByRole('heading',{name:'Plan board'})).toBeVisible();
 await expect(settings.getByRole('button',{name:'Log out of all',exact:true})).toBeVisible();
 await expect(settings.getByRole('button',{name:'Delete account'})).toBeVisible();
});
