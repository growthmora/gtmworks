import type { Page } from '@playwright/test';

/** The next server action this page sends reaches the server, and its answer is lost on the way back, as on a dropped
 * connection: the browser sees a failed request for work that was done. */
export async function loseNextAnswer(page:Page) {
 let lost=false;
 await page.route('**/*',async route=>{
  const request=route.request();
  if(lost||request.method()!=='POST'||!request.headers()['next-action']) return route.fallback();
  lost=true;
  await route.fetch();
  await route.abort();
 });
}
