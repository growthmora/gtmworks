import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { signIn } from './sign-in';
import { drawnWithoutReload } from './drawn-without-reload';
import { i18n, type Language } from '../lib/i18n.mjs';

// #3121: a person's own language, look and voice, chosen in Settings at their own address (/c/<slug>/settings?…) after a
// move inside them, are drawn without loading the whole page. Their saves revalidated the layout, which Next 16 answers
// there with a whole-page load (as router.refresh() in #3035): the screen flashed and anything unsaved was lost. Now the
// page draws them itself (useRedrawnSave, app/settings-redraw.ts), Settings take the language and look they were drawn in
// (app/settings-drawn-in.tsx), and the layout (the sidebar) is read once Settings close. Opened over a page, and at the
// address before any move, the layout is read at once, as before.
const query=(sql:string)=>laneRunAsync(sql);
const rows=(sql:string)=>laneRowsAsync(sql);
const omar='20000000-0000-0000-0000-000000000001';
const sidebar=(page:Page)=>page.locator('.sidebar');
const html=(page:Page)=>page.locator('html');
const overlayOf=(page:Page,language:Language='en')=>page.getByRole('dialog',{name:i18n(language).t('settings')});
// The person's own choices put back as the seed has them, whatever a case changed.
const putBack=()=>query(`update public.people set language='en',theme='device',voice_longest_recording=null,voice_turn_end=null,voice_thinking_sound=null where id='${omar}'`);

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });
test.afterEach(async()=>{ await putBack(); });

// Settings loaded at their own address on Company, then moved inside to `section`.
async function movedAtAddress(page:Page,section:string,language:Language='en') {
 await page.goto('/c/aleem/settings');
 const overlay=overlayOf(page,language);
 // A press made before the page has its script does nothing, so it is made again until the move is drawn.
 await expect(async()=>{ await overlay.locator(`#sov-nav-${section}`).click(); await expect(page).toHaveURL(new RegExp(`/c/aleem/settings\\?section=${section}$`),{timeout:2000}); }).toPass({timeout:30000});
 await expect(overlay.locator(`#sov-nav-${section}`)).toHaveAttribute('aria-current','page');
 return overlay;
}

for(const [from,to] of [['en','ar'],['ar','en']] as const) {
 test(`a language chosen in Your account at Settings' address, ${from} to ${to}, changes the page's language and direction with no reload`,async({page})=>{
  await query(`update public.people set language='${from}' where id='${omar}'`);
  await signIn(page,'omar@example.com','/c/aleem/home');
  const overlay=await movedAtAddress(page,'account',from);
  await expect(html(page)).toHaveAttribute('lang',from);
  const [said,before]=[i18n(to).t,i18n(from).t];
  await drawnWithoutReload(page,async()=>{
   await overlay.locator(`#ac-lang-${to}`).click();
   await expect(html(page)).toHaveAttribute('lang',to);
  });
  await expect(html(page)).toHaveAttribute('dir',to==='ar'?'rtl':'ltr');
  const chosen=overlayOf(page,to);
  // Settings' server parts and their own parts both speak the language chosen.
  await expect(chosen.locator('#ac-h-lang')).toContainText(said('interfaceLanguage'));
  await expect(chosen.locator('#sov-nav-members')).toContainText(said('members'));
  await expect(chosen.locator(`#ac-lang-${to}`)).toHaveAttribute('aria-checked','true');
  await expect(page).toHaveURL(/\/c\/aleem\/settings\?section=account$/);
  // The sidebar is the layout's, read as Settings close.
  await drawnWithoutReload(page,async()=>{
   await chosen.locator('#sov-close').click();
   await expect(chosen).toHaveCount(0);
  });
  await expect(sidebar(page).getByRole('link',{name:said('settingsKnowledge')})).toBeVisible();
  await expect(sidebar(page).getByRole('link',{name:before('settingsKnowledge'),exact:true})).toHaveCount(0);
  await expect(html(page)).toHaveAttribute('lang',to);
 });
}

test('a look chosen in Your account at Settings\' address is the page\'s look at once, with no reload',async({page})=>{
 await signIn(page,'omar@example.com','/c/aleem/home');
 const overlay=await movedAtAddress(page,'account');
 await expect(html(page)).toHaveAttribute('data-theme','device');
 await drawnWithoutReload(page,async()=>{
  await overlay.locator('#ac-th-dark').click();
  await expect(html(page)).toHaveAttribute('data-theme','dark');
 });
 await expect(overlay.locator('#ac-th-dark')).toHaveAttribute('aria-checked','true');
 await drawnWithoutReload(page,async()=>{
  await overlay.locator('#sov-close').click();
  await expect(overlay).toHaveCount(0);
 });
 // The page left under Settings keeps the look: the sidebar has no theme button of its own any more (#3418).
 await expect(html(page)).toHaveAttribute('data-theme','dark');
});

test('a Your voice choice at Settings\' address is kept, shown again when the section is reached again, with no reload',async({page})=>{
 await signIn(page,'omar@example.com','/c/aleem/home');
 const overlay=await movedAtAddress(page,'your-voice');
 const limit=overlay.locator('#yv-limit');
 await drawnWithoutReload(page,async()=>{
  await limit.selectOption('120');
  await expect(page.locator('.toast')).toBeVisible();
 });
 expect((await rows(`select voice_longest_recording from public.people where id='${omar}'`))[0].voice_longest_recording).toBe(120);
 // The section the router kept from before the change is read afresh when reached again. The page's frames come late, as
 // on a busy machine: a move followed a frame later, rather than read with the press, is overtaken by the next press,
 // which then reads the section kept from before or is pulled back to the one left (#3529).
 await page.evaluate(()=>{
  const frame=window.requestAnimationFrame.bind(window), unframe=window.cancelAnimationFrame.bind(window), late=new Map<number,()=>void>();
  let made=0;
  window.requestAnimationFrame=draw=>{
   const id=++made, wait=setTimeout(()=>{ const drawn=frame(time=>{ late.delete(id); draw(time); }); late.set(id,()=>unframe(drawn)); },300);
   late.set(id,()=>clearTimeout(wait));
   return id;
  };
  window.cancelAnimationFrame=id=>{ late.get(id)?.(); late.delete(id); };
 });
 await drawnWithoutReload(page,async()=>{
  await overlay.locator('#sov-nav-account').click();
  await expect(page).toHaveURL(/section=account$/);
  await overlay.locator('#sov-nav-your-voice').click();
  await expect(page).toHaveURL(/section=your-voice$/);
  await expect(overlay.locator('#sov-nav-your-voice')).toHaveAttribute('aria-current','page');
 });
 await expect(limit).toHaveValue('120');
});

test('opened over a page, and at Settings\' address before any move, a language, a look and a voice choice still show, with no reload',async({page})=>{
 await signIn(page,'omar@example.com','/c/aleem/home');
 // Over a page: a Settings link of the sidebar, then Your account. The sidebar follows at once.
 await expect(async()=>{ await sidebar(page).getByRole('link',{name:'Company knowledge'}).click(); await expect(overlayOf(page)).toBeVisible({timeout:2000}); }).toPass({timeout:30000});
 const overlay=overlayOf(page);
 await overlay.locator('#sov-nav-account').click();
 await expect(page).toHaveURL(/section=account$/);
 await drawnWithoutReload(page,async()=>{
  await overlay.locator('#ac-lang-ar').click();
  await expect(html(page)).toHaveAttribute('lang','ar');
 });
 await expect(sidebar(page).getByRole('link',{name:i18n('ar').t('settingsKnowledge')})).toBeVisible();
 const arabic=overlayOf(page,'ar');
 await drawnWithoutReload(page,async()=>{
  await arabic.locator('#ac-th-dark').click();
  await expect(html(page)).toHaveAttribute('data-theme','dark');
 });
 await arabic.locator('#sov-nav-your-voice').click();
 await expect(page).toHaveURL(/section=your-voice$/);
 await drawnWithoutReload(page,async()=>{
  await arabic.locator('#yv-pause').selectOption('2.5');
  await expect(page.locator('.toast')).toBeVisible();
 });
 expect(Number((await rows(`select voice_turn_end from public.people where id='${omar}'`))[0].voice_turn_end)).toBe(2.5);
 // At the address, before any move: each choice is drawn there too.
 await page.goto('/c/aleem/settings?section=account');
 await drawnWithoutReload(page,async()=>{
  await expect(async()=>{ await arabic.locator('#ac-lang-en').click(); await expect(html(page)).toHaveAttribute('lang','en',{timeout:3000}); }).toPass({timeout:30000});
 });
 await drawnWithoutReload(page,async()=>{
  await overlayOf(page).locator('#ac-th-light').click();
  await expect(html(page)).toHaveAttribute('data-theme','light');
 });
});
