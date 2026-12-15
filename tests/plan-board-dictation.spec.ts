import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser } from '@playwright/test';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #3421: a Plan board's text boxes take dictation. The page records with the browser's microphone (a fake device here),
// the gate asks the Add-on whether the person may write in that box, then sends the one recording to the Company's
// Engine under its main Agent's profile, and the words land in the box. With no speech provider it says so; one who may
// not write in a box is refused.
test.use({permissions:['microphone'],launchOptions:{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}});

const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const {en}=cataloguesOf('addons/plan-board/messages');
const company='10000000-0000-0000-0000-000000000001', mainAgent='a3421000-0000-4000-8000-0000000000aa', reviewer='20000000-0000-0000-0000-000000000003';

let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.transcriptionTranscript='Ship the launch post';
 // The Company attached to its Engine, as the worker leaves it (ADR 0014), and its main Agent on the Company's own
 // profile, as the Administrator's first visit makes it: the profile whose speech-to-text a board's recording goes to.
 const profile=`co-${company.replaceAll('-','')}`;
 if(!fake.settings.profiles.has(profile)) fake.settings.profiles.set(profile,{soul:'',provider:'openrouter',model:'test/model',key:null,config:{},credentials:{}});
 await query(`insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${profile}',true,true)
  on conflict (company_id) do update set profile=excluded.profile;
  insert into public.hermes_agents(id,company_id,name,is_default,profile) select '${mainAgent}','${company}','Main',true,'${profile}'
  where not exists(select 1 from public.hermes_agents where company_id='${company}' and is_default);`);
});
test.afterAll(async()=>{ await fake?.close(); });

async function signedIn(browser:Browser,email:string) {
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
async function boardWith(request:APIRequestContext,name:string) {
 const board=(await call(request,'POST','boards',{name})).body.id as string;
 const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;
 const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Launch'})).body.id as string;
 return {board,card};
}

test('a Member dictates a comment with Ctrl+Shift+Space and a description with the microphone, through the gate to the Engine',async({browser})=>{
 test.setTimeout(120000);
 const one=await signedIn(browser,'omar@example.com');
 try {
  const {board,card}=await boardWith(one.request,'Spoken');
  // The box listens in the main Agent's language, the longest recording its profile's.
  fake.settings.profiles.get(`co-${company.replaceAll('-','')}`)!.config={voice:{max_recording_seconds:45}};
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
  // A description: the microphone beside the box, pressed to start and again to finish.
  await inside.locator('.add-description').click();
  const description=inside.locator('.description-input');
  const mic=inside.locator('.description-editor .dictation-mic');
  await expect(mic).toHaveAttribute('aria-label',en.dictationName);
  await expect(mic).toHaveAttribute('title',en.dictationStart);
  await mic.click();
  await expect(inside.locator('.description-editor .dictation-rec')).toContainText('0:01');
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
