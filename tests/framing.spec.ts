import { test, expect } from './fresh-seed';
import type { Page } from '@playwright/test';
import { signIn } from './sign-in';

// #1954: no other site frames gtmworks or its Plan board. Every response gtmworks serves, a page, an API route, a file and
// the Plan board Add-on's answer through the gate, says only gtmworks's own pages may frame it (lib/frame-ancestors.mjs,
// addons/plan-board/frame-ancestors.mjs); a page of another origin that frames a signed-in person's page to trick them
// into pressing Allow, Approve or Delete gets an empty frame. gtmworks's own frame of the Plan board, and reply cards'
// sandboxed frames, are proved by their own journeys (tests/plan-board.spec.ts, the Conversation's specs), unchanged.
const plan='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';

test('every response gtmworks serves refuses frames from another site: a page, an API route, a file and the Plan board through its gate',async({page})=>{
 await signIn(page,'viewer@example.com',plan);
 for(const [path,status] of [[plan,200],[addon,200],[`${addon}/api/me`,200],['/api/health',200],['/icons/icon-192.png',200],['/manifest.webmanifest',200],['/sign-in',200],['/no-such-page',404],['/c/no-such-company/plan/addon',404]] as const) {
  const answer=await page.request.get(path,{maxRedirects:0});
  expect(answer.status(),path).toBe(status);
  expect(answer.headers()['content-security-policy'],path).toBe("frame-ancestors 'self'");
  expect(answer.headers()['x-frame-options'],path).toBe('SAMEORIGIN');
 }
});

// Another origin of the same site (another port of the same address), so the browser sends the person's cookie with the
// frame's request as it would to a sibling site's page: the page comes back signed in, and is still not shown.
async function framedElsewhere(page:Page,path:string) {
 const own=new URL(page.url());
 const elsewhere=`${own.protocol}//${own.hostname}:${Number(own.port)+1000}/`;
 await page.route(elsewhere,route=>route.fulfill({contentType:'text/html',body:`<!doctype html><title>Elsewhere</title><iframe src="${own.origin}${path}" width="800" height="600"></iframe>`}));
 const answered=page.waitForResponse(response=>new URL(response.url()).pathname===path);
 await page.goto(elsewhere);
 const answer=await answered;
 return {answer,frame:page.frames().find(frame=>frame!==page.mainFrame())};
}

for(const [what,path] of [['a gtmworks page',plan],['a Plan board page',addon]]) {
 test(`a page of another origin cannot frame ${what}: the frame stays empty`,async({page})=>{
  await signIn(page,'viewer@example.com',plan);
  const {answer,frame}=await framedElsewhere(page,path);
  // gtmworks answered the frame's request as the signed-in person, and the browser refused to show it.
  expect(answer.status()).toBe(200);
  expect(frame).toBeDefined();
  await expect.poll(()=>frame!.url()).not.toBe(new URL(path,page.url()).href);
  await expect(page.frameLocator('iframe').locator('body')).not.toContainText(/Plan board|Sign in/);
 });
}
