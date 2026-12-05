import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { signIn } from './sign-in';

// #1646: Labels in the board menu. The board's labels with their colours and names, searched; a Member makes, edits and
// deletes one there, each change an activity entry with its author, and the change reaches a card open in someone
// else's browser; an Observer reads them and changes none. Through gtmworks's gate, in English and in Arabic.
const people={ reviewer:'20000000-0000-0000-0000-000000000003', manager:'20000000-0000-0000-0000-000000000002', viewer:'20000000-0000-0000-0000-000000000004' };
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const en=JSON.parse(readFileSync('addons/plan-board/messages/en.json','utf8')) as Record<string,string>;
const ar=JSON.parse(readFileSync('addons/plan-board/messages/ar.json','utf8')) as Record<string,string>;
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qAtc',sql],{encoding:'utf8'});
const fill=(said:string,...values:Array<string|number>)=>said.replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string) {
 const context=await browser.newContext({viewport:{width:1400,height:900}});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
}

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`a Member makes, edits and deletes the board's labels from the board menu, and the change reaches a card open elsewhere, in ${language==='en'?'English':'Arabic'} (#1646)`,async({browser})=>{
  query(`update public.people set language='${language}' where id in ('${people.reviewer}','${people.manager}','${people.viewer}')`);
  const admin=await signedIn(browser,'reviewer@example.com');
  const member=await signedIn(browser,'manager@example.com');
  const observer=await signedIn(browser,'viewer@example.com');
  try {
   const board=(await call(admin.request,'POST','boards',{name:`Labels ${language}`,visibility:'private'})).body.id as string;
   expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
   expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.viewer,role:'observer'})).status).toBe(201);
   const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Reel'})).body.id as string;
   const green=(await call(admin.request,'GET',`boards/${board}`)).body.labels[0].id as string;
   expect((await call(admin.request,'POST',`cards/${card}/labels`,{label:green})).status).toBe(200);

   // The Admin has the card open in their own browser.
   await admin.page.goto(`${frame}/c/${card}`);
   const theirs=admin.page.frameLocator('iframe').getByRole('dialog',{name:'Reel'});
   await expect(theirs.locator('.card-field .chip.label')).toHaveAttribute('title',t.hueGreen);

   // An Observer has Labels open: they read the board's labels, have nothing to change them with, and see each change
   // as it is made.
   await observer.page.goto(`${frame}/b/${board}`);
   const read=observer.page.frameLocator('iframe');
   await read.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await read.locator('#menu-labels').click();
   const theirMenu=read.getByRole('dialog',{name:t.labels});
   await expect(theirMenu.locator('.picks .chip')).toHaveCount(6);
   await expect(theirMenu.getByRole('button',{name:t.createLabel})).toHaveCount(0);
   await expect(theirMenu.locator('.edit')).toHaveCount(0);
   await expect(theirMenu.locator('.panel-body')).not.toContainText('null');

   // The Member opens Labels from the board menu: the board's six labels, each with its colour's name.
   await member.page.goto(`${frame}/b/${board}`);
   const inner=member.page.frameLocator('iframe');
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   await inner.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await inner.locator('#menu-labels').click();
   const menu=inner.getByRole('dialog',{name:t.labels});
   await expect(menu).toBeVisible();
   await expect(menu.locator('.picks .chip')).toHaveCount(6);
   await expect(menu.locator('.picks .chip').first()).toHaveAttribute('title',t.hueGreen);
   // Read right to left in Arabic: the drawer opens at the board's end side.
   const box=(await inner.locator('#board-menu').boundingBox())!, page=(await member.page.locator('iframe').boundingBox())!;
   if(language==='ar') expect(Math.abs(box.x-page.x)).toBeLessThan(2); else expect(Math.abs(box.x+box.width-page.x-page.width)).toBeLessThan(2);
   await expect(menu.getByRole('checkbox',{name:t.colourBlind})).toBeVisible();

   // Made: from what was searched, a name and a colour; the Observer's Labels show it at once.
   await menu.getByRole('searchbox',{name:t.searchLabels}).fill('Launch');
   await expect(menu.getByText(t.noMatches)).toBeVisible();
   await menu.getByRole('button',{name:t.createLabel}).click();
   const made=inner.getByRole('dialog',{name:t.createLabelTitle});
   await expect(made.getByRole('textbox',{name:t.labelTitle,exact:true})).toHaveValue('Launch');
   await made.getByRole('radio',{name:fill(t.shadeBold,t.hueSky)}).click();
   await made.getByRole('button',{name:t.create}).click();
   await expect(menu.locator('.picks .chip')).toHaveCount(1);
   await expect(menu.locator('.picks .chip')).toHaveText('Launch');
   await menu.getByRole('searchbox',{name:t.searchLabels}).fill('');
   await expect(menu.locator('.picks .chip')).toHaveCount(7);
   await expect(theirMenu.locator('.picks .chip')).toHaveCount(7);
   await expect(theirMenu.locator('.picks .chip').last()).toHaveText('Launch');

   // Edited: the green label named and turned red; the card open in the Admin's browser shows it at once.
   await menu.getByRole('button',{name:fill(t.editLabel,t.hueGreen)}).click();
   const edited=inner.getByRole('dialog',{name:t.editLabelTitle});
   await edited.getByRole('textbox',{name:t.labelTitle,exact:true}).fill('Approved');
   await edited.getByRole('radio',{name:fill(t.shadeSubtle,t.hueRed)}).click();
   await edited.getByRole('button',{name:t.save}).click();
   await expect(menu.locator('.picks .chip').first()).toHaveText('Approved');
   await expect(theirs.locator('.card-field .chip.label')).toHaveText('Approved');
   await expect(theirMenu.locator('.picks .chip').first()).toHaveText('Approved');

   // Escape, and the drawer's own Back, leave a label being edited for the list, the focus on its edit button.
   const editLaunch=menu.getByRole('button',{name:fill(t.editLabel,'Launch')});
   await editLaunch.click();
   await edited.getByRole('textbox',{name:t.labelTitle,exact:true}).press('Escape');
   await expect(editLaunch).toBeFocused();
   await editLaunch.click();
   await inner.locator('#board-menu-back').click();
   await expect(editLaunch).toBeFocused();

   // A label deleted by someone else while it is being edited: the save changes nothing, and the Member is told.
   const purple=((await call(admin.request,'GET',`boards/${board}`)).body.labels as Array<{id:string,colour:string}>).find(label=>label.colour==='purple')!.id;
   await menu.getByRole('button',{name:fill(t.editLabel,t.huePurple)}).click();
   expect((await call(admin.request,'DELETE',`labels/${purple}`)).status).toBe(200);
   await edited.getByRole('textbox',{name:t.labelTitle,exact:true}).fill('Too late');
   await edited.getByRole('button',{name:t.save}).click();
   await expect(inner.locator('#status')).toHaveText(t.labelGone);
   await expect(menu.locator('.picks .chip')).toHaveCount(6);
   expect(((await call(admin.request,'GET',`boards/${board}`)).body.labels as Array<{name:string}>).some(label=>label.name==='Too late')).toBe(false);

   // A name is kept with its spaces folded, as the store keeps it, and found by that name at once.
   await menu.getByRole('button',{name:t.createLabel}).click();
   await made.getByRole('textbox',{name:t.labelTitle,exact:true}).fill('Ready   now');
   await made.getByRole('button',{name:t.create}).click();
   await menu.getByRole('searchbox',{name:t.searchLabels}).fill('Ready now');
   await expect(menu.locator('.picks .chip')).toHaveText(['Ready now']);
   // A label the store says is gone before the page heard of it: the Member is told, not that the save failed.
   await member.page.route('**/api/labels/*',route=>route.request().method()==='PATCH'?route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({error:'notFound'})}):route.fallback());
   // The message the earlier step left is cleared first, so only this save's answer can say it.
   await inner.locator('#status').evaluate(status=>{ status.textContent=''; });
   await menu.getByRole('button',{name:fill(t.editLabel,'Ready now')}).click();
   const refused=member.page.waitForResponse(answer=>answer.url().includes('/api/labels/')&&answer.request().method()==='PATCH');
   await edited.getByRole('button',{name:t.save}).click();
   expect((await refused).status()).toBe(404);
   await expect(inner.locator('#status')).toHaveText(t.labelGone);
   await member.page.unroute('**/api/labels/*');
   await menu.getByRole('searchbox',{name:t.searchLabels}).fill('');
   await menu.getByRole('button',{name:fill(t.editLabel,'Ready now')}).click();
   await edited.getByRole('button',{name:t.deleteLabel}).click();
   await expect(menu.locator('.picks .chip')).toHaveCount(6);

   // Deleted: gone from the menu and the Observer's; the Approved one deleted too leaves the open card without it.
   await editLaunch.click();
   await edited.getByRole('button',{name:t.deleteLabel}).click();
   await expect(menu.locator('.picks .chip')).toHaveCount(5);
   await menu.getByRole('button',{name:fill(t.editLabel,'Approved')}).click();
   await edited.getByRole('button',{name:t.deleteLabel}).click();
   await expect(menu.locator('.picks .chip')).toHaveCount(4);
   await expect(theirs.locator('.card-field .chip.label')).toHaveCount(0);
   await expect(theirMenu.locator('.picks .chip')).toHaveCount(4);

   // Each change an activity entry, by whoever made it.
   await expect.poll(async()=>((await call(admin.request,'GET',`boards/${board}/activity`)).body as Array<{kind:string,person:{id:string}}>)
    .filter(entry=>entry.kind.startsWith('label.')).map(entry=>[entry.kind,entry.person.id]))
    .toEqual([['label.deleted',people.manager],['label.deleted',people.manager],['label.deleted',people.manager],['label.created',people.manager],['label.deleted',people.reviewer],['label.changed',people.manager],['label.created',people.manager]]);
   await read.locator('#board-menu').screenshot({path:test.info().outputPath(`labels-${language}.png`)});
  } finally {
   query(`update public.people set language='en' where id in ('${people.reviewer}','${people.manager}','${people.viewer}')`);
   for(const one of [admin,member,observer]) await one.context.close();
  }
 });
}
