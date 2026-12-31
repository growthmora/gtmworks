import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Locator } from '@playwright/test';
import { laneHermes } from './lane-hermes';
import { holdsPage } from './held-page';
import { settled } from './settled';
import { signIn } from './sign-in';

// #3421: a Plan board's text boxes take dictation. The page records with the browser's microphone (a fake device here),
// the gate asks the Add-on whether the person may write in that box, then sends the one recording to the Company's
// Engine under its main Agent's profile, and the words land in the box. With no speech provider it says so; one who may
// not write in a box is refused. #4105: a comment's Save is Stop and send while it records, waits while the words are
// being written, and Stop keeps them to edit; a recording with no words or that fails posts nothing and says why.
test.use({permissions:['microphone'],launchOptions:{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}});

const frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon';
const {en}=cataloguesOf('addons/plan-board/messages');
const company='10000000-0000-0000-0000-000000000001', mainAgent='a3421000-0000-4000-8000-0000000000aa', reviewer='20000000-0000-0000-0000-000000000003';
const desktop={name:'computer',viewport:{width:1280,height:900},touch:false} as const;
const phone={name:'phone',viewport:{width:390,height:844},touch:true} as const;

let fake:Awaited<ReturnType<typeof laneHermes>>;
test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.transcriptionTranscript='Ship the launch post';
 // The Company attached to its Engine, as the worker leaves it (ADR 0014), and its main Agent on the Company's own
 // profile, as the Administrator's first visit makes it: the profile whose speech-to-text a board's recording goes to.
 const profile=`co-${company.replaceAll('-','')}`;
 if(!fake.settings.profiles.has(profile)) fake.settings.profiles.set(profile,{soul:'',provider:'openrouter',model:'test/model',key:null,config:{},credentials:{}});
 // It names who hears it: since Hermes v1 one that names nobody, and holds no key, has no speech-to-text (#4864).
 fake.settings.profiles.get(profile)!.config={stt:{provider:'groq'}};
 await query(`insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${profile}',true,true)
  on conflict (company_id) do update set profile=excluded.profile;
  insert into public.hermes_agents(id,company_id,name,is_default,profile) select '${mainAgent}','${company}','Main',true,'${profile}'
  where not exists(select 1 from public.hermes_agents where company_id='${company}' and is_default);`);
});
test.afterAll(async()=>{ await fake?.close(); });

async function signedIn(browser:Browser,email:string,size:typeof desktop|typeof phone=desktop) {
 const context=await browser.newContext(size.touch?{viewport:size.viewport,isMobile:true,hasTouch:true}:{viewport:size.viewport});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
async function boardWith(request:APIRequestContext,name:string,cardName='Launch') {
 const board=(await call(request,'POST','boards',{name})).body.id as string;
 const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;
 const card=(await call(request,'POST',`lists/${list}/cards`,{name:cardName})).body.id as string;
 return {board,card};
}
const commentsOn=(card:string)=>laneRowsAsync<{body:string,edited:boolean}>(`select body, edited_at is not null as edited from plan_board.comments where card_id='${card}' order by made_at`);
const commentCount=async(card:string)=>(await laneRowsAsync<{n:number}>(`select count(*)::int as n from plan_board.comments where card_id='${card}'`))[0].n;

/** The comment composer opened on the card, and its box, Save and microphone. */
async function commentBox(inside:FrameLocator) {
 await inside.locator('[data-focus="compose"]').first().click();
 const editor=inside.locator('.comment-editor').first();
 const area=editor.locator('textarea');
 await expect(area).toBeVisible();
 return {editor,area,save:editor.locator('.primary'),mic:editor.locator('.dictation-mic')};
}
function editorIn(root:Locator) {
 const editor=root.locator('.comment-editor');
 return {editor,area:editor.locator('textarea'),save:editor.locator('.primary'),mic:editor.locator('.dictation-mic')};
}
/** Starts a recording and waits for its clock to count, so there is something for the recorder to hand over. */
async function startRecording(editor:Locator,area:Locator,mic:Locator,how:'mic'|'shortcut'='shortcut') {
 if(how==='mic') await mic.click();
 else { await area.focus(); await area.press('Control+Shift+Space'); }
 await expect(mic).toHaveAttribute('aria-pressed','true');
 await expect(editor.locator('.dictation-rec')).toContainText('0:01');
 expect(await holdsPage(area.page()),'a page whose board records does not load itself (#5814)').toBe(true);
}

for(const size of [desktop,phone]) {
 test(`${size.name}: Stop and send posts once with the box and the words; Stop puts them in to edit and Escape cancels`,async({browser})=>{
  test.setTimeout(180000);
  const one=await signedIn(browser,'omar@example.com',size);
  try {
   const {card}=await boardWith(one.request,`Dictate ${size.name}`);
   await one.page.goto(`${frame}/c/${card}`);
   const inside=one.page.frameLocator('iframe');
   const {editor,area,save,mic}=await commentBox(inside);
   const recorded=fake.settings.transcriptions.length;
   // Stop (the microphone): the words go in at the caret and nothing is posted.
   await area.fill('Plan:');
   await startRecording(editor,area,mic,'mic');
   await expect(save).toHaveText(en.dictationStopAndSend);
   await expect(save).toBeEnabled();
   await mic.click();
   await expect(mic).toHaveAttribute('aria-pressed','false');
   await expect(area).toHaveValue('Plan: Ship the launch post');
   await expect(save).toHaveText(en.postComment);
   expect(await commentCount(card)).toBe(0);
   expect(fake.settings.transcriptions.length).toBe(recorded+1);
   // Stop (Ctrl+Shift+Space) does the same.
   await area.fill('Again:');
   await startRecording(editor,area,mic);
   await area.press('Control+Shift+Space');
   await expect(area).toHaveValue('Again: Ship the launch post');
   expect(await commentCount(card)).toBe(0);
   expect(fake.settings.transcriptions.length).toBe(recorded+2);
   // Escape cancels the recording: the box keeps what it held and nothing is posted.
   await area.fill('Cancelled:');
   await startRecording(editor,area,mic);
   await area.press('Escape');
   await expect(mic).toHaveAttribute('aria-pressed','false');
   await expect(area).toBeVisible();
   await expect(area).toHaveValue('Cancelled:');
   await expect(save).toHaveText(en.postComment);
   expect(await commentCount(card)).toBe(0);
   expect(fake.settings.transcriptions.length).toBe(recorded+2);
   // Stop and send: Save finishes recording and posts the box's words with what was said, once.
   await area.fill('Ready:');
   await startRecording(editor,area,mic);
   await expect(save).toHaveText(en.dictationStopAndSend);
   await save.click();
   await expect(inside.locator('.history-item.comment')).toHaveCount(1);
   await expect(inside.locator('.history-item.comment .comment-text')).toHaveText('Ready: Ship the launch post');
   // Sent, the box closes (#5455).
   await expect(area).toHaveCount(0);
   await expect.poll(()=>commentCount(card)).toBe(1);
   expect(await commentsOn(card)).toEqual([{body:'Ready: Ship the launch post',edited:false}]);
   expect(fake.settings.transcriptions.length).toBe(recorded+3);
   // Ctrl+Enter (⌘+Enter on a Mac) saves a recording the same way.
   for(const key of ['Control+Enter','Meta+Enter']) {
    const label=key==='Control+Enter'?'Control':'Meta';
    await inside.locator('[data-focus="compose"]').click();
    await area.fill(`${label}:`);
    await startRecording(editor,area,mic);
    await expect(save).toHaveText(en.dictationStopAndSend);
    await area.press(key);
    await expect.poll(()=>commentCount(card)).toBe(label==='Control'?2:3);
    expect((await commentsOn(card)).map(one=>one.body)).toContain(`${label}: Ship the launch post`);
    await expect(area).toHaveCount(0);
   }
   await expect(inside.locator('.history-item.comment')).toHaveCount(3);
   expect(fake.settings.transcriptions.length).toBe(recorded+5);
  } finally { await one.context.close(); }
 });

 test(`${size.name}: an edit can Stop and send, Stop, or cancel, and its Save says Stop and send while it records`,async({browser})=>{
  test.setTimeout(180000);
  const one=await signedIn(browser,'omar@example.com',size);
  try {
   const {card}=await boardWith(one.request,`Dictate edit ${size.name}`);
   expect((await call(one.request,'POST',`cards/${card}/comments`,{body:'Original words'})).status).toBe(201);
   await one.page.goto(`${frame}/c/${card}`);
   const inside=one.page.frameLocator('iframe');
   const item=inside.locator('.history-item.comment').first();
   await expect(item).toContainText('Original words');
   await item.getByRole('button',{name:en.edit,exact:true}).click();
   const {editor,area,save,mic}=editorIn(item);
   await expect(area).toHaveValue('Original words');
   const recorded=fake.settings.transcriptions.length;
   // Stop keeps the words in the edit, and stops short of saving.
   await area.fill('Edited:');
   await startRecording(editor,area,mic);
   await expect(save).toHaveText(en.dictationStopAndSend);
   await mic.click();
   await expect(area).toHaveValue('Edited: Ship the launch post');
   await expect(editor).toBeVisible();
   expect(await commentsOn(card)).toEqual([{body:'Original words',edited:false}]);
   expect(fake.settings.transcriptions.length).toBe(recorded+1);
   // Escape cancels the recording alone: the edit stays open, unsaved, with what it held.
   await area.fill('Kept:');
   await startRecording(editor,area,mic);
   await area.press('Escape');
   await expect(editor).toBeVisible();
   await expect(area).toHaveValue('Kept:');
   expect(await commentsOn(card)).toEqual([{body:'Original words',edited:false}]);
   expect(fake.settings.transcriptions.length).toBe(recorded+1);
   // Stop and send saves the edit, once.
   await startRecording(editor,area,mic);
   await expect(save).toHaveText(en.dictationStopAndSend);
   await save.click();
   await expect.poll(()=>commentsOn(card)).toEqual([{body:'Kept: Ship the launch post',edited:true}]);
   await expect(item.locator('.comment-editor')).toHaveCount(0);
   await expect(item.locator('.comment-text')).toHaveText('Kept: Ship the launch post');
   await expect(item.getByText(`(${en.edited})`)).toBeVisible();
   expect(await commentCount(card)).toBe(1);
   expect(fake.settings.transcriptions.length).toBe(recorded+2);
   // Ctrl+Enter saves another dictated edit the same way.
   await item.getByRole('button',{name:en.edit,exact:true}).click();
   const again=editorIn(item);
   await again.area.fill('Final:');
   await startRecording(again.editor,again.area,again.mic);
   await expect(again.save).toHaveText(en.dictationStopAndSend);
   await again.area.press('Control+Enter');
   await expect.poll(()=>commentsOn(card)).toEqual([{body:'Final: Ship the launch post',edited:true}]);
   await expect(item.locator('.comment-editor')).toHaveCount(0);
   await expect(item.locator('.comment-text')).toHaveText('Final: Ship the launch post');
   expect(await commentCount(card)).toBe(1);
   expect(fake.settings.transcriptions.length).toBe(recorded+3);
  } finally { await one.context.close(); }
 });

 test(`${size.name}: Save pressed while the words are still being written waits for them and then posts`,async({browser})=>{
  test.setTimeout(180000);
  const holds:Array<()=>void>=[];
  fake.settings.transcriptionHold=()=>new Promise<void>(resolve=>{ holds.push(resolve); });
  const one=await signedIn(browser,'omar@example.com',size);
  try {
   const {card}=await boardWith(one.request,`Dictate writing ${size.name}`);
   await one.page.goto(`${frame}/c/${card}`);
   const inside=one.page.frameLocator('iframe');
   const {editor,area,save,mic}=await commentBox(inside);
   const recorded=fake.settings.transcriptions.length;
   await area.fill('Waiting:');
   await startRecording(editor,area,mic);
   await area.press('Control+Shift+Space');
   await expect(editor.locator('.dictation-said')).toHaveText(en.dictationWriting);
   await expect.poll(()=>holds.length).toBe(1);
   await expect(save).toHaveText(en.postComment);
   await expect(save).toBeEnabled();
   // Pressed while the words are written: Save waits, marks itself busy and posts nothing yet.
   await save.click();
   await expect(save).toBeDisabled();
   await expect(save).toHaveAttribute('aria-busy','true');
   expect(await commentCount(card)).toBe(0);
   await expect(inside.locator('.history-item.comment')).toHaveCount(0);
   holds.shift()?.();
   await expect.poll(()=>commentCount(card)).toBe(1);
   expect(await commentsOn(card)).toEqual([{body:'Waiting: Ship the launch post',edited:false}]);
   await expect(inside.locator('.history-item.comment')).toHaveCount(1);
   await expect(inside.locator('.history-item.comment .comment-text')).toHaveText('Waiting: Ship the launch post');
   await expect(area).toHaveCount(0);
   expect(fake.settings.transcriptions.length).toBe(recorded+1);
   // The same on an edit: pressing Save while its words are written waits and updates the comment once.
   const item=inside.locator('.history-item.comment').first();
   await item.getByRole('button',{name:en.edit,exact:true}).click();
   const edit=editorIn(item);
   await edit.area.fill('Waiting edit:');
   await startRecording(edit.editor,edit.area,edit.mic);
   await edit.area.press('Control+Shift+Space');
   await expect(edit.editor.locator('.dictation-said')).toHaveText(en.dictationWriting);
   await expect.poll(()=>holds.length).toBe(1);
   await expect(edit.save).toHaveText(en.save);
   await expect(edit.save).toBeEnabled();
   await edit.save.click();
   await expect(edit.save).toBeDisabled();
   await expect(edit.save).toHaveAttribute('aria-busy','true');
   expect(await commentsOn(card)).toEqual([{body:'Waiting: Ship the launch post',edited:false}]);
   holds.shift()?.();
   await expect.poll(()=>commentsOn(card)).toEqual([{body:'Waiting edit: Ship the launch post',edited:true}]);
   await expect(item.locator('.comment-editor')).toHaveCount(0);
   await expect(item.locator('.comment-text')).toHaveText('Waiting edit: Ship the launch post');
   expect(await commentCount(card)).toBe(1);
   expect(fake.settings.transcriptions.length).toBe(recorded+2);
  } finally {
   for(const release of holds.splice(0)) release();
   fake.settings.transcriptionHold=null;
   await one.context.close();
  }
 });

 test(`${size.name}: a recording that gives no words or fails posts nothing, says why, and keeps the box`,async({browser})=>{
  test.setTimeout(180000);
  const transcript=fake.settings.transcriptionTranscript, status=fake.settings.transcriptionStatus;
  const one=await signedIn(browser,'omar@example.com',size);
  try {
   const {card}=await boardWith(one.request,`Dictate empty ${size.name}`);
   await one.page.goto(`${frame}/c/${card}`);
   const inside=one.page.frameLocator('iframe');
   const {editor,area,save,mic}=await commentBox(inside);
   // No words heard: the recording is not posted, the box keeps what it held, and the line says why.
   fake.settings.transcriptionTranscript='';
   await area.fill('Held:');
   await startRecording(editor,area,mic);
   await expect(save).toHaveText(en.dictationStopAndSend);
   await save.click();
   await expect(editor.locator('.dictation-said')).toHaveText(en.dictationNothingHeard);
   await expect(area).toHaveValue('Held:');
   await expect(save).toHaveText(en.postComment);
   await expect(save).toBeEnabled();
   expect(await commentCount(card)).toBe(0);
   await expect(inside.locator('.history-item.comment')).toHaveCount(0);
   // A recording that fails: the same, with the line that it could not be turned into text.
   fake.settings.transcriptionStatus=500;
   await area.focus();
   await startRecording(editor,area,mic);
   await expect(save).toHaveText(en.dictationStopAndSend);
   await save.click();
   await expect(editor.locator('.dictation-said')).toHaveText(en.dictationFailed);
   await expect(area).toHaveValue('Held:');
   await expect(save).toHaveText(en.postComment);
   await expect(save).toBeEnabled();
   expect(await commentCount(card)).toBe(0);
   await expect(inside.locator('.history-item.comment')).toHaveCount(0);
  } finally {
   fake.settings.transcriptionTranscript=transcript;
   fake.settings.transcriptionStatus=status;
   await one.context.close();
  }
 });
}

/** Each microphone the page is given, kept so a test sees whether it is still on or takes it away. */
const heard=()=>{ const media=navigator.mediaDevices, given=(window as unknown as {given:MediaStream[]}).given=[]; const ask=media.getUserMedia.bind(media);
 media.getUserMedia=async wanted=>{ const stream=await ask(wanted); (given as MediaStream[]).push(stream); return stream; }; };
const micsOn=(inside:FrameLocator)=>inside.locator('body').evaluate(()=>(window as unknown as {given:MediaStream[]}).given.filter(stream=>stream.getTracks().some(track=>track.readyState==='live')).length);

for(const size of [desktop,phone]) {
 test(`${size.name}: a card closed while its box records turns the microphone off, and the words wait in the description's draft`,async({browser})=>{
  test.setTimeout(120000);
  const one=await signedIn(browser,'omar@example.com',size);
  try {
   await one.context.addInitScript(heard);
   const {card}=await boardWith(one.request,`Closed ${size.name}`);
   await one.page.goto(`${frame}/c/${card}`);
   const inside=one.page.frameLocator('iframe');
   await inside.locator('[data-focus="description-edit"]').first().click();
   const area=inside.locator('textarea.description-input');
   await area.fill('Plan:');
   await inside.locator('.description-editor .dictation-mic').click();
   await expect(inside.locator('.description-editor .dictation-rec')).toContainText('0:01');
   expect(await micsOn(inside)).toBe(1);
   await inside.getByRole('button',{name:en.closeCard}).click();
   await expect(area).toHaveCount(0);
   await expect.poll(()=>micsOn(inside),{message:'no microphone stays on behind a closed card'}).toBe(0);
   // The card opened again shows its draft at once, with the words in it.
   await inside.locator(`li[data-card="${card}"]`).click();
   await expect(area).toHaveValue('Plan: Ship the launch post');
  } finally { await one.context.close(); }
 });

 test(`${size.name}: a description saved while it is spoken is saved with the words, and Cancel lets the microphone go`,async({browser})=>{
  test.setTimeout(120000);
  const one=await signedIn(browser,'omar@example.com',size);
  try {
   await one.context.addInitScript(heard);
   const {card}=await boardWith(one.request,`Described ${size.name}`);
   const described=async()=>(await laneRowsAsync<{description:string|null}>(`select description from plan_board.cards where id='${card}'`))[0].description;
   await one.page.goto(`${frame}/c/${card}`);
   const inside=one.page.frameLocator('iframe');
   const area=inside.locator('textarea.description-input'), editor=inside.locator('.description-editor');
   const speak=async(words:string)=>{ await inside.locator('[data-focus="description-edit"]').first().click(); await area.fill(words); await editor.locator('.dictation-mic').click(); await expect(editor.locator('.dictation-rec')).toContainText('0:01'); };
   await speak('Plan:');
   await editor.locator('[data-focus="description-save"]').click();
   await expect(area).toHaveCount(0);
   await expect.poll(described).toBe('Plan: Ship the launch post');
   await expect(inside.locator('.card-description .markdown')).toHaveText('Plan: Ship the launch post');
   const recorded=fake.settings.transcriptions.length;
   await speak('Never mind');
   await editor.getByRole('button',{name:en.cancel,exact:true}).click();
   await expect(area).toHaveCount(0);
   await expect.poll(()=>micsOn(inside),{message:'no microphone stays on behind a cancelled description'}).toBe(0);
   expect(await described()).toBe('Plan: Ship the launch post');
   expect(fake.settings.transcriptions.length,'what was said is sent nowhere').toBe(recorded);
  } finally { await one.context.close(); }
 });
}

test('words that come while the person types in another box go into their own, and the keyboard stays where it is',async({browser})=>{
 test.setTimeout(120000);
 const holds:Array<()=>void>=[];
 fake.settings.transcriptionHold=()=>new Promise<void>(resolve=>{ holds.push(resolve); });
 const one=await signedIn(browser,'omar@example.com');
 try {
  const {card}=await boardWith(one.request,'Two boxes');
  await one.page.goto(`${frame}/c/${card}`);
  const inside=one.page.frameLocator('iframe');
  const {editor,area,mic}=await commentBox(inside);
  await startRecording(editor,area,mic,'mic');
  await mic.click();
  await expect.poll(()=>holds.length).toBe(1);
  await inside.locator('[data-focus="description-edit"]').first().click();
  const description=inside.locator('textarea.description-input');
  await description.pressSequentially('The brief');
  holds.shift()?.();
  await expect(area).toHaveValue('Ship the launch post');
  await one.page.keyboard.type(' goes on');
  await expect(description).toHaveValue('The brief goes on');
  await expect(area).toHaveValue('Ship the launch post');
 } finally { for(const release of holds.splice(0)) release(); fake.settings.transcriptionHold=null; await one.context.close(); }
});

test('a microphone taken away ends the recording by itself, what it heard is written, and the box can be sent',async({browser})=>{
 test.setTimeout(120000);
 const one=await signedIn(browser,'omar@example.com');
 try {
  await one.context.addInitScript(heard);
  const {card}=await boardWith(one.request,'Unplugged');
  await one.page.goto(`${frame}/c/${card}`);
  const inside=one.page.frameLocator('iframe');
  const {editor,area,save,mic}=await commentBox(inside);
  await startRecording(editor,area,mic);
  await inside.locator('body').evaluate(()=>(window as unknown as {given:MediaStream[]}).given.forEach(stream=>stream.getTracks().forEach(track=>track.stop())));
  await expect(mic).toHaveAttribute('aria-pressed','false');
  await expect(area).toHaveValue('Ship the launch post');
  await save.click();
  await expect.poll(()=>commentsOn(card)).toEqual([{body:'Ship the launch post',edited:false}]);
 } finally { await one.context.close(); }
});

test('a Member dictates a comment with Ctrl+Shift+Space and a description with the microphone, through the gate to the Engine',async({browser})=>{
 test.setTimeout(120000);
 const one=await signedIn(browser,'omar@example.com');
 try {
  const {board,card}=await boardWith(one.request,'Spoken');
  // The box listens in the main Agent's language, the longest recording its profile's.
  fake.settings.profiles.get(`co-${company.replaceAll('-','')}`)!.config={stt:{provider:'groq'},voice:{max_recording_seconds:45}};
  expect((await call(one.request,'GET',`boards/${board}/dictation?box=comment`)).body).toEqual({language:'en',limit:45});
  await one.page.goto(`${frame}/c/${card}`);
  const inside=one.page.frameLocator('iframe');
  const heard=fake.settings.transcriptions.length;
  // A comment: the shortcut starts the recording in the box that holds the focus, and stops it.
  await inside.locator('[data-focus="compose"]').first().click();
  const comment=inside.locator('.comment-editor textarea').first();
  await comment.fill('Plan:');
  await comment.press('Control+Shift+Space');
  await expect(inside.locator('.comment-editor .dictation-mic')).toHaveAttribute('aria-pressed','true');
  await expect(inside.locator('.comment-editor .dictation-rec')).toContainText('0:01');
  await comment.press('Control+Shift+Space');
  await expect(comment).toHaveValue('Plan: Ship the launch post');
  expect(fake.settings.transcriptions.length).toBe(heard+1);
  // A description: the microphone beside the box, pressed to start and again to finish; its Save stays Save while it
  // records (#4105: a card's description and the other boxes stay as they are).
  await inside.locator('.add-description').click();
  const description=inside.locator('.description-input');
  const mic=inside.locator('.description-editor .dictation-mic');
  await expect(mic).toHaveAttribute('aria-label',en.dictationName);
  await expect(mic).toHaveAttribute('title',en.dictationStart);
  await mic.click();
  await expect(inside.locator('.description-editor .dictation-rec')).toContainText('0:01');
  await expect(inside.locator('.description-editor .primary')).toHaveText(en.save);
  await mic.click();
  await expect(description).toHaveValue('Ship the launch post');
  expect(fake.settings.transcriptions.length).toBe(heard+2);
  // Escape cancels the recording alone: the draft stays open as it was, and nothing is sent.
  await description.focus();
  await description.press('Control+Shift+Space');
  await expect(mic).toHaveAttribute('aria-pressed','true');
  await expect(inside.locator('.description-editor .dictation-rec')).toContainText('0:01');
  await description.press('Escape');
  await expect(mic).toHaveAttribute('aria-pressed','false');
  await expect(description).toBeVisible();
  await expect(description).toHaveValue('Ship the launch post');
  expect(fake.settings.transcriptions.length).toBe(heard+2);
 } finally { await one.context.close(); }
});

test('with no speech provider the box says so, and one who may not write in a box is refused its dictation',async({browser})=>{
 test.setTimeout(120000);
 const one=await signedIn(browser,'omar@example.com');
 try {
  const {board,card}=await boardWith(one.request,'Unspoken');
  fake.settings.transcriptionStatus=400;
  try {
   await one.page.goto(`${frame}/c/${card}`);
   const inside=one.page.frameLocator('iframe');
   await inside.locator('[data-focus="compose"]').first().click();
   const comment=inside.locator('.comment-editor textarea').first();
   const asked=fake.settings.transcriptions.length;
   await comment.press('Control+Shift+Space');
   await expect(inside.locator('.comment-editor .dictation-rec')).toContainText('0:01');
   await comment.press('Control+Shift+Space');
   // Omar owns the Company: the box says where to choose a provider.
   await expect(inside.locator('.dictation-said')).toHaveText(en.dictationNoProviderOwner);
   await expect(comment).toHaveValue('');
   // The Engine was asked, and said it has no provider.
   expect(fake.settings.transcriptions.length).toBe(asked+1);
  } finally { fake.settings.transcriptionStatus=200; }
  // An Observer of the board may not write in its card's description: the gate refuses before the Engine is asked.
  expect((await call(one.request,'POST',`boards/${board}/members`,{person:reviewer,role:'observer'})).status).toBe(201);
  const observer=await signedIn(browser,'reviewer@example.com');
  try {
   const heard=fake.settings.transcriptions.length;
   const answer=await observer.request.post(`${addon}/api/boards/${board}/dictation?box=card`,{data:{dataUrl:'data:audio/webm;base64,AAAA',mimeType:'audio/webm'}});
   expect(answer.status()).toBe(403);
   expect(fake.settings.transcriptions.length).toBe(heard);
  } finally { await observer.context.close(); }
 } finally { await one.context.close(); }
});

/** The Review content feed of a board whose reviewer is `reviewer`, with one card's content waiting: its note, microphone and answers. */
async function feedWith(admin:APIRequestContext,name:string) {
 const {board,card}=await boardWith(admin,name);
 expect((await call(admin,'POST',`boards/${board}/members`,{person:reviewer,role:'member'})).status).toBe(201);
 expect((await call(admin,'PUT',`boards/${board}/content-reviewer`,{person:reviewer})).status).toBe(200);
 expect((await call(admin,'POST',`cards/${card}/content`,{channels:[{name:'Instagram',text:'Ready'}],checkedBy:'Sami'})).status).toBe(201);
 const answered=async()=>((await call(admin,'GET',`cards/${card}/content`)).body.submissions as {answer:{answer:string,note:string|null}|null}[])[0].answer;
 return {board,card,answered};
}
const feedIn=(inside:FrameLocator)=>({words:inside.locator('.content-words'),note:inside.locator('#content-note'),mic:inside.locator('.content-words .dictation-mic'),
 accept:inside.locator('#content-accept'),request:inside.locator('#content-request'),reject:inside.locator('#content-reject')});

for(const size of [desktop,phone]) {
 test(`${size.name}: a reviewer speaks the note of an answer in Review content, edits the words, and Request changes is saved with exactly those (#5809)`,async({browser},testInfo)=>{
  test.setTimeout(180000);
  const admin=await signedIn(browser,'manager@example.com'), one=await signedIn(browser,'reviewer@example.com',size);
  try {
   const {board,answered}=await feedWith(admin.request,`Spoken review ${size.name}`);
   await one.page.goto(`${frame}/b/${board}/content`);
   const inside=one.page.frameLocator('iframe');
   await settled(inside.locator('#content-feed'),'Review content');
   const {words,note,mic,accept,request,reject}=feedIn(inside);
   await expect(accept).toBeEnabled();
   // Beside the note, a finger's target on a phone.
   await expect(mic).toHaveAttribute('aria-label',en.dictationName);
   if(size.touch) { const at=(await mic.boundingBox())!; expect(Math.min(at.width,at.height)).toBeGreaterThanOrEqual(44); expect(at.x+at.width).toBeLessThanOrEqual(size.viewport.width); }
   // No answer is pressed while it records; Escape cancels, and the note is as it was.
   await note.fill('Before Friday:');
   await startRecording(words,note,mic,'mic');
   for(const press of [accept,request,reject]) await expect(press).toBeDisabled();
   await testInfo.attach(`review-note-recording-${size.name}`,{body:await one.page.screenshot({animations:'disabled'}),contentType:'image/png'});
   await note.press('Escape');
   for(const press of [accept,request,reject]) await expect(press).toBeEnabled();
   await expect(note).toHaveValue('Before Friday:');
   // The shortcut starts it and finishes it too; the words go in after what was typed, and are kept over a reload as typed ones are.
   await startRecording(words,note,mic);
   await note.press('Control+Shift+Space');
   await expect(note).toHaveValue('Before Friday: Ship the launch post');
   await one.page.reload();
   await settled(inside.locator('#content-feed'),'Review content');
   await expect(note).toHaveValue('Before Friday: Ship the launch post');
   await note.fill('Before Friday: ship the launch post, calmer');
   await request.click();
   await expect(inside.locator('#content-none-left')).toBeVisible();
   expect(await answered()).toMatchObject({answer:'changes',note:'Before Friday: ship the launch post, calmer'});
  } finally { await admin.context.close(); await one.context.close(); }
 });
}

test('in Review content, an answer pressed while the words are being written is not saved without them, and a recording that fails or holds no words frees the answers and leaves the note (#5809)',async({browser})=>{
 test.setTimeout(180000);
 const holds:Array<()=>void>=[], transcript=fake.settings.transcriptionTranscript, status=fake.settings.transcriptionStatus;
 const admin=await signedIn(browser,'manager@example.com'), one=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,answered}=await feedWith(admin.request,'Held review');
  await one.page.goto(`${frame}/b/${board}/content`);
  const inside=one.page.frameLocator('iframe');
  await settled(inside.locator('#content-feed'),'Review content');
  const {words,note,mic,accept,request,reject}=feedIn(inside);
  await expect(accept).toBeEnabled();
  await note.fill('Plan:');
  // Nothing heard, then a failure: said under the note, which keeps what it held.
  for(const [heard,code,said] of [['',200,en.dictationNothingHeard],[transcript,500,en.dictationFailed]] as const) {
   fake.settings.transcriptionTranscript=heard; fake.settings.transcriptionStatus=code;
   await startRecording(words,note,mic,'mic');
   await mic.click();
   await expect(words.locator('.dictation-said')).toHaveText(said);
   await expect(note).toHaveValue('Plan:');
   for(const press of [accept,request,reject]) await expect(press).toBeEnabled();
  }
  fake.settings.transcriptionTranscript=transcript; fake.settings.transcriptionStatus=status;
  fake.settings.transcriptionHold=()=>new Promise<void>(resolve=>{ holds.push(resolve); });
  await startRecording(words,note,mic,'mic');
  await mic.click();
  await expect(words.locator('.dictation-said')).toHaveText(en.dictationWriting);
  await expect.poll(()=>holds.length).toBe(1);
  for(const press of [accept,request,reject]) { await expect(press).toBeDisabled(); await press.click({force:true}); }
  expect(await answered()).toBeNull();
  holds.splice(0).forEach(release=>release());
  await expect(note).toHaveValue('Plan: Ship the launch post');
  await expect(words.locator('.dictation-said')).toHaveCount(0);
  await request.click();
  await expect(inside.locator('#content-none-left')).toBeVisible();
  expect(await answered()).toMatchObject({answer:'changes',note:'Plan: Ship the launch post'});
 } finally {
  for(const release of holds.splice(0)) release();
  fake.settings.transcriptionHold=null; fake.settings.transcriptionTranscript=transcript; fake.settings.transcriptionStatus=status;
  await admin.context.close(); await one.context.close();
 }
});
