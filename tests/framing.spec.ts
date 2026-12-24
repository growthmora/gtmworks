import { test, expect } from './fresh-seed';
import type { Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { signIn } from './sign-in';
import { drawnFromHere } from '../next.config.mjs';

// #1954: no other site frames gtmworks or its Plan board. Every response gtmworks serves, a page, an API route, a file and
// the Plan board Add-on's answer through the gate, says only gtmworks's own pages may frame it (lib/frame-ancestors.mjs,
// addons/plan-board/frame-ancestors.mjs); a page of another origin that frames a signed-in person's page to trick them
// into pressing Allow, Approve or Delete gets an empty frame. gtmworks's own frame of the Plan board, and reply cards'
// sandboxed frames, are proved by their own journeys (tests/plan-board.spec.ts, the Conversation's specs), unchanged.
const plan='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';

// The refusal stands alone, or beside the policy gtmworks's own pages carry for what they draw (#1489, next.config.mjs): two
// policies in one header, which a browser enforces both. Each answer's whole header is said, so neither policy is lost to the other.
const refusal="frame-ancestors 'self'", pagePolicy=`${drawnFromHere}, ${refusal}`;

test('every response gtmworks serves refuses frames from another site: a page, an API route, a file and the Plan board through its gate',async({page})=>{
 await signIn(page,'viewer@example.com',plan);
 for(const [path,status,policy] of [
  [plan,200,pagePolicy],[addon,200,refusal],[`${addon}/api/me`,200,refusal],['/api/health',200,refusal],
  ['/icons/icon-192.png',200,pagePolicy],['/manifest.webmanifest',200,pagePolicy],['/sign-in',200,pagePolicy],
  ['/no-such-page',404,pagePolicy],['/c/no-such-company/plan/addon',404,refusal],
 ] as const) {
  const answer=await page.request.get(path,{maxRedirects:0});
  expect(answer.status(),path).toBe(status);
  expect(answer.headers()['content-security-policy'],path).toBe(policy);
  expect(answer.headers()['x-frame-options'],path).toBe('SAMEORIGIN');
 }
});

// Another origin of the same site (a server of the test's own on another port of the same address), so the browser sends
// the person's cookie with the frame's request as it would to a sibling site's page, and treats both as local addresses
// (a page the test fulfilled itself would be a public one, refused for that alone). The browser shows nothing: Chromium
// puts its error page in the frame in place of a page that refuses it.
let elsewhere:Server|undefined;
test.afterEach(()=>{ elsewhere?.close(); elsewhere=undefined; });
async function framedElsewhere(page:Page,path:string) {
 const own=new URL(page.url());
 elsewhere=createServer((_,response)=>response.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
  .end(`<!doctype html><title>Elsewhere</title><iframe src="${own.origin}${path}" width="800" height="600"></iframe>`));
 await new Promise<void>(resolve=>elsewhere!.listen(0,own.hostname,resolve));
 const asked=page.waitForRequest(request=>{ const url=new URL(request.url()); return `${url.pathname}${url.search}`===path; });
 await page.goto(`${own.protocol}//${own.hostname}:${(elsewhere.address() as AddressInfo).port}/`);
 await asked;
 return page.frames().find(frame=>frame.parentFrame()===page.mainFrame());
}

for(const [what,path] of [['a gtmworks page',plan],['a Plan board page',addon]]) {
 test(`a page of another origin cannot frame ${what}: the frame stays empty`,async({page})=>{
  await signIn(page,'viewer@example.com',plan);
  const frame=await framedElsewhere(page,path);
  expect(frame).toBeDefined();
  await expect.poll(()=>frame!.url()).toBe('chrome-error://chromewebdata/');
  await expect(page.frameLocator('iframe').locator('body')).not.toContainText(/Plan board|Sign in|Content plan/);
 });
}

// #1789: a Plan card's embed view is the one page another site may frame — a page of the Add-on through the gate, with
// nothing of gtmworks's Shell — and every other page of the Plan board stays empty in a foreign frame.
test('a page of another origin frames a Plan card\'s embed and sees the card, and frames nothing else of the Plan board (#1789)',async({page})=>{
 await signIn(page,'reviewer@example.com',plan);
 const made=async(path:string,body:unknown)=>await (await page.request.post(`${addon}/api/${path}`,{data:body})).json();
 const board=(await made('boards',{name:'Framed embed',visibility:'public'})).id;
 const list=(await made(`boards/${board}/lists`,{name:'Ideas'})).id;
 const card=(await made(`lists/${list}/cards`,{name:'Framed card'})).id;
 const origin=new URL(page.url()).origin;
 const embed=await framedElsewhere(page,`${addon}/c/${card}?embed`);
 expect(embed).toBeDefined();
 await expect.poll(()=>embed!.url()).toBe(`${origin}${addon}/c/${card}?embed`);
 await expect(page.frameLocator('iframe').locator('body')).toContainText('Framed card');
 await expect(page.frameLocator('iframe').getByRole('navigation')).toHaveCount(0);
});
