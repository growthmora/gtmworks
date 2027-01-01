import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { test, expect, freshSeed } from './fresh-seed';
import type { Locator, Page } from '@playwright/test';
import { answer, attach, boardWith, call, cardIn, clip, contentOf, en, fill, frame, phone, pictureOf, signedIn, submitted, waitingOn, wide } from './content-lane';
import { settled } from './settled';

// #5840: the open card's Content section: each channel with its logo, its text and its files, written there by the
// keyboard alone and by touch, and its versions behind one picker. Arabic and English are what people write in it; the
// interface is English. plan-board-content-channels.spec.ts holds what the store keeps.
const arabic='نبدأ يوم الأحد القادم.\nالتسجيل مفتوح للجميع.', english='We open on Sunday.\nEveryone is welcome.';
const channelIn=(section:Locator,name:string)=>section.locator(`.content-channel[data-channel="${name}"]`);
const filesIn=(part:Locator)=>part.locator('[data-file]').evaluateAll(all=>all.map(one=>(one as HTMLElement).dataset.file));
/** Presses Tab until a control has the keyboard. */
async function tabTo(page:Page,control:Locator,key='Tab') {
 await expect(control).toBeVisible();
 for(let left=80;left;left--) { if(await control.evaluate(one=>one===document.activeElement)) return; await page.keyboard.press(key); }
 throw new Error(`the keyboard never reached ${control}`);
}
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

for(const [width,viewport] of [[1440,wide],[390,phone]] as const) test(`at ${width} px a card of three versions and two channels shows only its present files until an older version is opened whole, by the keyboard alone (#5840)`,async({browser},testInfo)=>{
 test.setTimeout(150000);
 const admin=await signedIn(browser,'manager@example.com',{viewport}), reviewer=await signedIn(browser,'reviewer@example.com',{viewport});
 const {page,inner}=admin, shot=async(name:string)=>{ await testInfo.attach(`${name}-${width}`,{body:await page.screenshot({animations:'disabled'}),contentType:'image/png'}); };
 try {
  const {list}=await boardWith(admin.request,`Versions ${width}`), card=await cardIn(admin.request,list,'Spring piece');
  const made:Record<string,string>={};
  for(const [at,name] of ['first.png','second.png','shared.png','present.png','brief.png'].entries()) made[name]=(await attach(admin.request,card,name,'image/png',await pictureOf(page,120+at*20,120))).id;
  made['clip.mp4']=(await attach(admin.request,card,'clip.mp4','video/mp4',clip)).id;
  const pair=(said:string,one:string[],two:string[])=>[{name:'Harbour radio',platform:'instagram',text:`${said} ${english}`,attachments:one.map(name=>made[name])},{name:'نشرة الحي',text:`${said} ${arabic}`,attachments:two.map(name=>made[name])}];
  const answered=async(id:string,given:string,note:string)=>expect((await answer(reviewer.request,id,given,{note,comments:[{channel:'Harbour radio',quote:'Sunday',start:said(id).indexOf('Sunday'),note:'Which one?'}]})).status).toBe(200);
  const texts=new Map<string,string>(), said=(id:string)=>texts.get(id)!;
  const send=async(word:string,one:string[],two:string[])=>{ const channels=pair(word,one,two), id=await submitted(admin.request,card,channels); texts.set(id,channels[0].text); return id; };
  await answered(await send('First',['first.png','shared.png'],['clip.mp4']),'changes','Shorter, please');
  await answered(await send('Second',['second.png','shared.png'],['second.png']),'changes','Closer');
  await send('Third',['shared.png','present.png'],['present.png']);

  await page.goto(`${frame}/c/${card}`);
  const shown=inner.locator('.card-window'), section=inner.locator('.card-content');
  await settled(shown,'the open card');
  await expect(section.getByRole('heading',{name:en.contentSectionTitle,exact:true})).toBeVisible();
  // The present: two channels, each with its own files in their order; no older file is on the card anywhere but the brief's own.
  expect(await filesIn(channelIn(section,'Harbour radio'))).toEqual([made['shared.png'],made['present.png']]);
  expect(await filesIn(channelIn(section,'نشرة الحي'))).toEqual([made['present.png']]);
  await expect(channelIn(section,'Harbour radio').locator('.platform-logo')).toHaveCount(1);
  await expect(channelIn(section,'Harbour radio')).toContainText('Third We open on Sunday.');
  await expect(shown).toContainText('brief.png');
  for(const name of ['first.png','second.png','shared.png','present.png','clip.mp4']) await expect(shown.getByText(name,{exact:true})).toHaveCount(0);
  await expect(section.locator('.content-state')).toHaveAttribute('data-state','waiting');
  const versions=section.getByRole('group',{name:en.contentVersions}), pick=(version:number)=>versions.getByRole('button',{name:fill(en.contentVersion,version),exact:true});
  await expect(versions.getByRole('button')).toHaveText([3,2,1].map(one=>fill(en.contentVersion,one)));
  await expect(pick(3)).toHaveAttribute('aria-pressed','true');
  await section.scrollIntoViewIfNeeded();
  await shot('present');

  // The first version, whole: its texts, its files, its answer and its comments; nothing of it can be written.
  await tabTo(page,pick(1)); await page.keyboard.press('Enter');
  await expect(pick(1)).toHaveAttribute('aria-pressed','true');
  await expect(pick(1)).toBeFocused();
  await expect(section.locator('.content-submission')).toHaveAttribute('data-version','1');
  expect(await filesIn(channelIn(section,'Harbour radio'))).toEqual([made['first.png'],made['shared.png']]);
  expect(await filesIn(channelIn(section,'نشرة الحي'))).toEqual([made['clip.mp4']]);
  await expect(channelIn(section,'Harbour radio')).toContainText('First We open on Sunday.');
  await expect(section).toContainText('Shorter, please');
  await expect(section).toContainText('Which one?');
  await expect(section.locator('.content-state')).toHaveAttribute('data-state','changes');
  for(const word of [en.contentAddChannel,en.contentTakeBack,en.edit]) await expect(section.getByRole('button',{name:word})).toHaveCount(0);
  await shot('older');
  // Its files open in the viewer among themselves, a video too, and Escape gives the keyboard back.
  const video=section.locator(`[data-file="${made['clip.mp4']}"]`);
  await tabTo(page,video); await page.keyboard.press('Enter');
  await expect(inner.locator('.viewer video')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(inner.locator('.viewer')).toHaveCount(0);
  await expect(video).toBeFocused();
  // Back to the present, by the keyboard.
  await tabTo(page,pick(3),'Shift+Tab'); await page.keyboard.press('Space');
  expect(await filesIn(channelIn(section,'نشرة الحي'))).toEqual([made['present.png']]);
  expect(await shown.evaluate(one=>one.scrollWidth-one.clientWidth)).toBeLessThanOrEqual(0);
 } finally { await admin.context.close(); await reviewer.context.close(); }
});

for(const [width,viewport] of [[1440,wide],[390,phone]] as const) test(`at ${width} px the keyboard alone writes a card's first channels, orders their files, submits them and writes one again; someone else's newer words are shown before they are replaced (#5840)`,async({browser},testInfo)=>{
 test.setTimeout(150000);
 const admin=await signedIn(browser,'manager@example.com',{viewport}), reviewer=await signedIn(browser,'reviewer@example.com');
 const {page,inner}=admin, shot=async(name:string)=>{ await testInfo.attach(`${name}-${width}`,{body:await page.screenshot({animations:'disabled'}),contentType:'image/png'}); };
 try {
  const {board,list}=await boardWith(admin.request,`By keyboard ${width}`), card=await cardIn(admin.request,list,'Piece');
  for(const name of ['one.png','two.png']) await attach(admin.request,card,name,'image/png',await pictureOf(page,100,100));
  await page.goto(`${frame}/c/${card}`);
  const section=inner.locator('.card-content'), editor=section.locator('.content-editor');
  await settled(inner.locator('.card-window'),'the open card');
  await tabTo(page,section.getByRole('button',{name:en.contentSubmit})); await page.keyboard.press('Enter');
  // The first channel opens for writing with the keyboard in it; the platform gives it its name.
  await expect(editor.getByLabel(en.contentPlatform)).toBeFocused();
  await page.keyboard.type('Facebook');
  await expect(editor.getByLabel(en.contentChannel,{exact:true})).toHaveValue('Facebook');
  await tabTo(page,editor.getByLabel(en.contentChannel,{exact:true})); await page.keyboard.press('Control+a'); await page.keyboard.type('Harbour radio');
  await page.keyboard.press('Tab'); await page.keyboard.insertText(english);
  const button=(name:string)=>editor.getByRole('button',{name,exact:true});
  await tabTo(page,button(en.contentFromCard)); await page.keyboard.press('Enter');
  await tabTo(page,button(fill(en.contentFileAdd,'one.png'))); await page.keyboard.press('Enter');
  await expect(button(fill(en.contentFileAdd,'two.png'))).toBeFocused(); await page.keyboard.press('Enter');
  await tabTo(page,button(fill(en.contentFileEarlier,'two.png')),'Shift+Tab'); await page.keyboard.press('Enter');
  await expect(editor.locator('.content-form-chosen img')).toHaveCount(2);
  await shot('writing');
  // What is written is kept through a reload, until it is saved.
  await page.reload();
  await expect(editor.getByLabel(en.contentText)).toHaveValue(english);
  await tabTo(page,button(en.save)); await page.keyboard.press('Enter');
  await expect(channelIn(section,'Harbour radio')).toContainText('Everyone is welcome.');
  const add=section.getByRole('button',{name:en.contentAddChannel});
  await expect(add).toBeFocused(); await page.keyboard.press('Enter');
  await tabTo(page,editor.getByLabel(en.contentChannel,{exact:true})); await page.keyboard.insertText('نشرة الحي');
  await page.keyboard.press('Tab'); await page.keyboard.insertText(arabic);
  // Submitted while a channel is still being written, it says so: the piece never goes without those words.
  await tabTo(page,section.getByRole('button',{name:en.contentSubmit})); await page.keyboard.press('Enter');
  const checked=section.getByLabel(en.contentCheckedBy);
  await expect(checked).toBeFocused(); await page.keyboard.type('Sami'); await page.keyboard.press('Enter');
  await expect(section.locator('.content-submit [role="alert"]')).toHaveText(en.contentFinishWriting);
  expect((await contentOf(admin.request,card)).submissions).toEqual([]);
  await tabTo(page,button(en.save),'Shift+Tab'); await page.keyboard.press('Enter');
  await expect(channelIn(section,'نشرة الحي')).toContainText('التسجيل مفتوح للجميع.');
  await tabTo(page,checked); await page.keyboard.press('Enter');
  await expect(section.locator('.content-state')).toHaveAttribute('data-state','waiting');
  const [waits]=await waitingOn(reviewer.request,board);
  expect(waits.channels.map(one=>[one.name,one.platform??null,one.text,one.attachments.map(file=>file.name)])).toEqual([['Harbour radio','facebook',english,['two.png','one.png']],['نشرة الحي',null,arabic,[]]]);

  // One channel written again while a teammate writes the other: neither loses a word, and the card shows both.
  const edit=(name:string)=>section.getByRole('button',{name:fill(en.contentChannelEdit,name)});
  await tabTo(page,edit('Harbour radio'),'Shift+Tab'); await page.keyboard.press('Enter');
  await expect(editor.getByLabel(en.contentText)).toBeFocused();
  await page.keyboard.press('Control+a'); await page.keyboard.insertText('Mine');
  const read=(await contentOf(reviewer.request,card)) as unknown as {channels:{id:string,name:string,text:string,attachments:string[]}[]}, theirs=async(name:string,text:string)=>{ const had=read.channels.find(one=>one.name===name)!; expect((await call(reviewer.request,'PATCH',`cards/${card}/content/channels/${had.id}`,{text,opened:had})).status).toBe(200); };
  await theirs('نشرة الحي','كلمات زميلي');
  await expect(channelIn(section,'نشرة الحي')).toContainText('كلمات زميلي');
  await expect(editor.getByLabel(en.contentText)).toHaveValue('Mine');
  // And the same channel: the first save shows theirs, the second is over it, knowingly.
  await theirs('Harbour radio','Their newer words');
  await tabTo(page,button(en.save)); await page.keyboard.press('Enter');
  await expect(editor.getByRole('alert')).toHaveText(en.contentChannelNewer);
  await expect(editor.locator('.content-theirs')).toContainText('Their newer words');
  await shot('newer');
  await expect(button(en.save)).toBeFocused(); await page.keyboard.press('Enter');
  await expect(editor).toHaveCount(0);
  await expect(channelIn(section,'Harbour radio')).toContainText('Mine');
  // The version is still there whole, behind the picker, and what was changed says to submit again.
  await expect(section.locator('.content-state')).toHaveAttribute('data-state','changed');
  await expect(section.getByRole('group',{name:en.contentVersions}).getByRole('button')).toHaveText([en.contentVersionDraft,fill(en.contentVersion,1)]);
  await expect(section.getByRole('button',{name:en.contentSubmitAgain})).toBeVisible();
  // Escape leaves a channel as it was, and a channel is removed only once it is said again.
  await tabTo(page,edit('نشرة الحي')); await page.keyboard.press('Enter'); await page.keyboard.insertText('x'); await page.keyboard.press('Escape');
  await expect(edit('نشرة الحي')).toBeFocused();
  await expect(channelIn(section,'نشرة الحي').locator('.content-channel-text')).toHaveText('كلمات زميلي');
  await page.keyboard.press('Enter');
  await tabTo(page,button(en.contentChannelRemove)); await page.keyboard.press('Enter');
  await expect(button(en.cancel)).toBeFocused();
  await tabTo(page,button(en.remove),'Shift+Tab'); await page.keyboard.press('Enter');
  await expect(channelIn(section,'نشرة الحي')).toHaveCount(0);
  expect((await contentOf(admin.request,card)).submissions[0].channels).toHaveLength(2);
 } finally { await admin.context.close(); await reviewer.context.close(); }
});

for(const [width,viewport] of [[1440,wide],[390,phone]] as const) test(`at ${width} px a finger writes a channel, uploads, chooses and orders its pictures, submits it, opens an older version and removes a channel, on a phone each on a target of 44 px (#5840)`,async({browser},testInfo)=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com',{viewport,hasTouch:true,isMobile:width===390});
 const {page,inner}=admin, shot=async(name:string)=>{ await testInfo.attach(`${name}-${width}`,{body:await page.screenshot({animations:'disabled'}),contentType:'image/png'}); };
 try {
  const {list}=await boardWith(admin.request,`By touch ${width}`), card=await cardIn(admin.request,list,'Piece'), other=await cardIn(admin.request,list,'Another');
  await attach(admin.request,card,'there.png','image/png',await pictureOf(page,90,90));
  await page.goto(`${frame}/c/${card}`);
  const section=inner.locator('.card-content'), editor=section.locator('.content-editor');
  const large=async()=>{ if(width!==390) return; const small=await section.locator('button:visible, input:visible:not(.visually-hidden), select:visible').evaluateAll(all=>all.map(one=>({said:one.getAttribute('aria-label')??one.textContent,...(({width,height})=>({width,height}))(one.getBoundingClientRect())})).filter(one=>one.width<44||one.height<44)); expect(small).toEqual([]); };
  await section.getByRole('button',{name:en.contentSubmit}).tap();
  await editor.getByLabel(en.contentChannel,{exact:true}).tap(); await page.keyboard.insertText('نشرة الحي');
  await editor.getByLabel(en.contentText).tap(); await page.keyboard.insertText(arabic);
  const picker=page.waitForEvent('filechooser');
  await editor.getByRole('button',{name:en.contentUpload,exact:true}).tap();
  await (await picker).setFiles([{name:'up.png',mimeType:'image/png',buffer:await pictureOf(page,200,200)}]);
  await expect(editor.locator('.content-form-chosen li')).toHaveCount(1);
  await editor.getByRole('button',{name:en.contentFromCard}).tap();
  await editor.getByRole('button',{name:fill(en.contentFileAdd,'there.png')}).tap();
  const order=()=>filesIn(editor.locator('.content-form-chosen')), first=await order();
  await editor.getByRole('button',{name:fill(en.contentFileEarlier,'there.png')}).tap();
  expect(await order()).toEqual([...first].reverse());
  await editor.getByRole('button',{name:fill(en.contentFileLater,'there.png')}).tap();
  expect(await order()).toEqual(first);
  await large();
  await editor.getByRole('button',{name:fill(en.contentFileOut,'there.png')}).tap();
  await expect(editor.locator('.content-form-chosen li')).toHaveCount(1);
  await editor.scrollIntoViewIfNeeded(); await shot('writing-touch');
  await editor.getByRole('button',{name:en.save,exact:true}).tap();
  await expect(channelIn(section,'نشرة الحي').locator('img')).toBeVisible();
  await expect(inner.locator('.card-window').getByText('up.png',{exact:true})).toHaveCount(0);
  await section.getByRole('button',{name:en.contentSubmit}).tap();
  await section.getByLabel(en.contentCheckedBy).tap(); await page.keyboard.insertText('Sami');
  await large(); await shot('submitting-touch');
  await section.locator('.content-submit').getByRole('button',{name:en.contentSubmit}).tap();
  await expect(section.locator('.content-state')).toHaveAttribute('data-state','waiting');
  await section.getByRole('button',{name:fill(en.contentChannelEdit,'نشرة الحي')}).tap();
  await editor.getByLabel(en.contentText).fill('كلام أحدث');
  await editor.getByRole('button',{name:en.save,exact:true}).tap();
  await section.getByRole('button',{name:fill(en.contentVersion,1),exact:true}).tap();
  await expect(channelIn(section,'نشرة الحي')).toContainText('التسجيل مفتوح للجميع.');
  await large(); await shot('older-touch');
  // Back on the present, one is begun and left, and the channel is removed once it is said again.
  await section.getByRole('button',{name:en.contentVersionDraft}).tap();
  await section.getByRole('button',{name:en.contentAddChannel}).tap();
  await editor.getByRole('button',{name:en.cancel,exact:true}).tap();
  await expect(editor).toHaveCount(0);
  await section.getByRole('button',{name:fill(en.contentChannelEdit,'نشرة الحي')}).tap();
  await editor.getByRole('button',{name:en.contentChannelRemove}).tap();
  await large();
  await editor.getByRole('button',{name:en.remove,exact:true}).tap();
  await expect(section.locator('.content-channel')).toHaveCount(0);
  // Another card opens on its own present, and nothing of this one's.
  await page.goto(`${frame}/c/${other}`);
  await expect(section.locator('.content-channel')).toHaveCount(0);
 } finally { await admin.context.close(); }
});

// A card with no channel on a board with a reviewer, held to the outline `main` drew before this ticket (391ade3), written
// there by this test with GTMWORKS_WRITE_OUTLINE=1. Boards with no reviewer have plan-board-content-plain.spec.ts.
const kept='tests/fixtures/plan-board-card-no-content.json';
test('a card with no channel looks as it did, its files under Attachments and Submit for review below its description (#5840)',async({browser})=>{
 const drawn:Record<string,string[]>={};
 for(const [width,viewport] of [[1440,wide],[390,phone]] as const) {
  const admin=await signedIn(browser,'manager@example.com',{viewport});
  try {
   const {list}=await boardWith(admin.request,`Nothing yet ${width}`), card=await cardIn(admin.request,list,'Piece');
   expect((await call(admin.request,'PATCH',`cards/${card}`,{description:'The brief'})).status).toBe(200);
   for(const [name,type,data] of [['one.png','image/png',await pictureOf(admin.page,80,80)],['clip.mp4','video/mp4',clip]] as const) await attach(admin.request,card,name,type,data);
   await admin.page.goto(`${frame}/c/${card}`);
   const shown=admin.inner.locator('.card-window');
   await settled(shown,'the open card');
   await expect(shown.locator('.card-content')).toBeVisible();
   drawn[width]=await shown.evaluate(root=>{
    const steady=(said:string)=>said.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g,'<id>').replace(/\b(?:just now|\d+ (?:second|minute)s? ago)\b/gi,'<when>').replace(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}\b(?:, \d{4})?/g,'<day>').replace(/\b\d{1,2}:\d{2}(?::\d{2})?\s?(?:AM|PM)\b/g,'<time>').replace(/\s+/g,' ').trim(), lines:string[]=[];
    const walk=(one:Element,depth:number)=>{
     if((one as HTMLElement).hidden) return;
     const own=steady([...one.childNodes].filter(node=>node.nodeType===3).map(node=>node.textContent).join(' ')), label=one.getAttribute('aria-label'), classes=[...one.classList].sort().join('.');
     lines.push(`${' '.repeat(depth)}${one.tagName.toLowerCase()}${classes?`.${classes}`:''}${label?` [${steady(label)}]`:''}${own?` ${own}`:''}`);
     if(one.tagName.toLowerCase()!=='svg') for(const child of one.children) walk(child,depth+1);
    };
    walk(root,0);
    return lines;
   });
  } finally { await admin.context.close(); }
 }
 if(process.env.GTMWORKS_WRITE_OUTLINE) writeFileSync(kept,`${JSON.stringify(drawn,null,1)}\n`);
 expect(existsSync(kept)).toBe(true);
 expect(drawn).toEqual(JSON.parse(readFileSync(kept,'utf8')));
});
