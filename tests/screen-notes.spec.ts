import { test, expect, freshSeed, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { signIn, openMore } from './sign-in';
import { boxOf } from './box-of';
import { pageRequests } from './page-quiet';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { lane, workdirOf } from './lane.mjs';
import { keepScreenNotePictures } from '../lib/screen-note-pictures.mjs';
import type { Page } from '@playwright/test';

// #4104 (spec #4103, ADR 0077): Screen notes, whole in the browser. A Member leaves many notes in a row on any screen,
// pointing at anything, typing or recording what is wrong; the notes of one session are kept across reloads and screens,
// sent together, and their states read in a list with their pictures, links, questions and reasons.
test.use({ permissions: ['microphone'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

const company = '10000000-0000-0000-0000-000000000001';
const lead = 'a4104000-0000-4000-8000-000000000001';
const contributor = '20000000-0000-0000-0000-000000000005';
let fake: Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo);
 fake = await laneHermes();
 fake.settings.transcriptionTranscript = 'Spoken note words';
 const profile = `co-${company.replaceAll('-', '')}`;
 await laneRunAsync(`insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${profile}',true,true)
  on conflict (company_id) do update set profile=excluded.profile,skills_shared=true;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile)
  values ('${lead}','${company}','44104000-0000-4000-8000-000000000001','Lead',true,'${profile}');`);
});
test.afterAll(async () => { await fake?.close(); });

const layerShown = async (page: Page) => { await expect(page.locator('.sn-layer')).toHaveCount(1); };
const start = async (page: Page) => { await page.keyboard.press('Control+Period'); await expect(page.locator('.sn-bar')).toBeVisible(); };
const pick = async (page: Page, selector: string, text: string, position = { x: 12, y: 12 }) => {
 await page.locator(selector).first().click({ position });
 await expect(page.locator('.sn-box')).toBeVisible();
 await page.locator('.sn-box textarea').fill(text);
 await page.keyboard.press('Enter');
 await expect(page.locator('.sn-box')).toBeHidden({ timeout: 20000 });
};
const savedCount = async (page: Page) => {
 const answer = await page.request.get(`/api/screen-notes?${new URLSearchParams({ company })}`);
 expect(answer.ok()).toBe(true);
 return ((await answer.json()) as { notes: Array<{ id: string; words: string; state: string; session: string }> }).notes;
};

test('twenty notes over three screens stay one session across reloads, are edited, deleted and sent, and wait for approval', async ({ page }) => {
 test.setTimeout(300000);
 await signIn(page, 'multi@example.com', '/c/rs-learning/log');
 await layerShown(page);
 await start(page);
 // Eight notes on the Activity log.
 for (let at = 1; at <= 8; at++) {
  await pick(page, '.lgp-body .lg-row', `Log note ${at} on the log`);
  await expect(page.locator('.sn-bar [data-sn="send"]')).toHaveText(`Send ${at}`);
 }
 // Escape pauses; a reload keeps all eight saved notes in the one session.
 await page.keyboard.press('Escape');
 await expect(page.locator('.sn-bar [data-sn="pick"]')).toContainText('Paused');
 await page.reload();
 await layerShown(page);
 await start(page);
 await expect(page.locator('.sn-bar [data-sn="send"]')).toHaveText('Send 8');
 await page.locator('.sn-bar [data-sn="list"]').click();
 await expect(page.locator('.sn-list .sn-item')).toHaveCount(8);
 await expect(page.locator('.sn-list img.sn-pic').first()).toBeVisible();
 // Edit the newest note, then delete the oldest.
 await page.locator('.sn-list .sn-item').first().locator('[data-sn="edit"]').click();
 await page.locator('.sn-list [data-sn-edit]').fill('Edited note on the log');
 await page.locator('.sn-list [data-sn="keep"]').click();
 await expect(page.locator('.sn-list')).toContainText('Edited note on the log');
 const oldest = page.locator('.sn-list .sn-item', { hasText: 'Log note 1 on the log' });
 await oldest.locator('[data-sn="del"]').click();
 await expect(page.locator('.sn-list .sn-item')).toHaveCount(7);
 // Six more notes on Home after moving screens, then seven on Numbers: twenty over three screens in one session.
 await page.goto('/c/rs-learning/home');
 await layerShown(page);
 await start(page);
 await expect(page.locator('.sn-bar [data-sn="send"]')).toHaveText('Send 7');
 for (let at = 1; at <= 6; at++) await pick(page, 'main .home-recent .panel', `Home note ${at}`);
 await page.goto('/c/rs-learning/numbers');
 await layerShown(page);
 await start(page);
 await expect(page.locator('.sn-bar [data-sn="send"]')).toHaveText('Send 13');
 // A part every Role is drawn: the four figures are an Administrator's and a Manager's alone (#4198).
 for (let at = 1; at <= 7; at++) await pick(page, 'main :is(h2, h3):has-text("What the agents did this week")', `Numbers note ${at}`);
 await expect(page.locator('.sn-bar [data-sn="send"]')).toHaveText('Send 20');
 // Numbered marks show this session's notes on the screen they were left on.
 await expect(page.locator('.sn-pin')).toHaveCount(7);
 await expect(page.locator('.sn-pin').first()).toHaveText('14');
 // Send sends the session; a Contributor's notes wait for an Administrator.
 await page.locator('.sn-bar [data-sn="send"]').click();
 await expect(page.locator('.sn-bar')).toBeHidden();
 await expect(page.locator('.sn-toast')).toContainText('20 sent');
 await start(page);
 await page.locator('.sn-bar [data-sn="list"]').click();
 await expect(page.locator('.sn-list .sn-item')).toHaveCount(20);
 await expect(page.locator('.sn-list .sn-item[data-state="waiting"]')).toHaveCount(20);
 await expect(page.locator('.sn-list [data-sn="approve"]')).toHaveCount(0);
 await expect(page.locator('.sn-list')).toContainText('Waiting for approval');
});

test('on a heavy Plan board with one card open the box is ready to type within 200 ms while the picture is still being taken', async ({ page }) => {
 test.setTimeout(180000);
 const heavyBoard = '70000000-0000-4000-8000-000000004104';
 const heavyList = '71000000-0000-4000-8000-000000004104';
 const heavyCard = '72000000-0000-4000-8000-000000004104';
 await laneRunAsync(`insert into plan_board.boards(id,company_id,name,made_by,cards_numbered) values ('${heavyBoard}','${company}','Heavy board','20000000-0000-0000-0000-000000000001',301);
  insert into plan_board.lists(id,company_id,board_id,name,position,created_by) values ('${heavyList}','${company}','${heavyBoard}','Ideas',1,'20000000-0000-0000-0000-000000000001');
  insert into plan_board.cards(id,company_id,board_id,list_id,name,position,number,created_by)
   select gen_random_uuid(),'${company}','${heavyBoard}','${heavyList}','Card '||n,n,n,'20000000-0000-0000-0000-000000000001' from generate_series(1,300) n;
  insert into plan_board.cards(id,company_id,board_id,list_id,name,position,number,created_by)
   values ('${heavyCard}','${company}','${heavyBoard}','${heavyList}','Open this card',301,301,'20000000-0000-0000-0000-000000000001');`);
 await page.addInitScript(() => {
  const top = window.top as unknown as { __snMeasure?: { down: number; focus: number } };
  const seen = top.__snMeasure ?? (top.__snMeasure = { down: 0, focus: 0 });
  window.addEventListener('pointerdown', () => { if (!seen.down) seen.down = Date.now(); }, true);
  document.addEventListener('focusin', event => { if (!seen.focus && event.target instanceof HTMLTextAreaElement && event.target.closest('.sn-box')) seen.focus = Date.now(); }, true);
 });
 await signIn(page, 'omar@example.com', `/c/rs-learning/plan/c/${heavyCard}`);
 await layerShown(page);
 const frame = page.frameLocator('iframe');
 await expect(frame.locator('.card-window')).toBeVisible({ timeout: 30000 });
 await start(page);
 // The card's window is drawn again as its parts arrive: its place is read from one that stands.
 let card = { x: 0, y: 0, width: 0, height: 0 };
 await expect.poll(async () => { const box = await frame.locator('.card-window').boundingBox(); if (box) card = box; return !!box; }).toBe(true);
 await page.mouse.click(card.x + card.width / 2, card.y + 60);
 await expect(page.locator('.sn-box textarea')).toBeFocused();
 const ready = await page.evaluate(() => { const seen = (window as unknown as { __snMeasure: { down: number; focus: number } }).__snMeasure; return seen.focus - seen.down; });
 console.log(`screen notes heavy board box ready: ${ready.toFixed(1)} ms`);
 expect(ready).toBeGreaterThanOrEqual(0);
 expect(ready).toBeLessThan(200);
 await page.locator('.sn-box textarea').fill('Measured on a heavy board');
 await page.keyboard.press('Enter');
 await expect(page.locator('.sn-box')).toBeHidden({ timeout: 30000 });
});
test('Close stays beside Send: it puts the bar away with nothing sent, and the button opens the same notes again', async ({ page }) => {
 test.setTimeout(120000);
 await signIn(page, 'omar@example.com', '/c/rs-learning/home');
 await layerShown(page);
 await start(page);
 await expect(page.locator('.sn-bar [data-sn="send"]')).toHaveCount(0);
 await pick(page, 'main .home-recent .panel', 'Kept, not sent');
 await expect(page.locator('.sn-bar [data-sn="send"]')).toHaveText('Send 1');
 const sent: string[] = [];
 page.on('request', request => { if (request.url().includes('/api/screen-notes/send')) sent.push(request.url()); });
 await page.locator('.sn-bar').getByRole('button', { name: 'Close', exact: true }).click();
 await expect(page.locator('.sn-bar')).toBeHidden();
 await expect(page.locator('.sn-toast')).toContainText('Your notes are kept');
 await page.locator('.shell-top .top-notes .sn-open-btn').click();
 await expect(page.locator('.sn-bar [data-sn="send"]')).toHaveText('Send 1');
 expect(sent).toEqual([]);
});
test('the shortcut and a pick work on the Plan board however it was opened: as it begins to load, and after a move to another board in it', async ({ page }) => {
 test.setTimeout(180000);
 await signIn(page, 'omar@example.com', '/c/rs-learning/home');
 const made = async (name: string) => ((await (await page.request.post('/c/rs-learning/plan/addon/api/boards', { data: { name } })).json()) as { id: string }).id;
 const first = await made('First notes board'); const second = await made('Second notes board');
 const head = page.frameLocator('iframe').locator('.board-head');
 await page.goto(`/c/rs-learning/plan/b/${first}`);
 await layerShown(page);
 await expect(head).toContainText('First notes board');
 await page.evaluate(to => { document.querySelector('iframe')!.contentWindow!.location.href = to; }, `/c/rs-learning/plan/addon/b/${second}`);
 await expect(head).toContainText('Second notes board');
 // The keyboard is inside the board, as after a press in it.
 await page.frameLocator('iframe').locator('body').press('Control+Period');
 await expect(page.locator('.sn-bar')).toBeVisible();
 await head.click({ position: { x: 5, y: 5 } });
 await expect(page.locator('.sn-box')).toBeVisible();
});
test('the button and shortcut work over the page, the Plan board, Lead\'s dock and an open window, and picking uses nothing on the page', async ({ page }) => {
 test.setTimeout(180000);
 await signIn(page, 'omar@example.com', '/c/rs-learning/home');
 await layerShown(page);
 // The round button is beside the bell in the top bar.
 await expect(page.locator('.shell-top .top-notes .sn-open-btn')).toBeVisible();
 // An open menu stays open when the mode starts and a press while picking uses nothing.
 await openMore(page);
 const menu = page.locator('.shell-rail [role="menu"]');
 await expect(menu).toBeVisible();
 await start(page);
 const link = page.locator('.app-content a[href]:visible').first();
 const name = ((await link.getAttribute('aria-label')) || (await link.innerText()) || '').trim().slice(0, 30);
 const at = (await link.boundingBox())!;
 await page.mouse.move(at.x + Math.min(8, at.width / 2), at.y + Math.min(8, at.height / 2));
 await expect(page.locator('.sn-hot')).toBeVisible();
 if (name) await expect(page.locator('.sn-hot span')).toContainText(name.slice(0, 12));
 const before = page.url();
 await page.mouse.click(at.x + Math.min(8, at.width / 2), at.y + Math.min(8, at.height / 2));
 await expect(page.locator('.sn-box')).toBeVisible();
 expect(page.url()).toBe(before);
 await expect(menu).toBeVisible();
 await page.locator('.sn-box [data-sn="cancel"]').click();
 await expect(page.locator('.sn-box')).toBeHidden();
 // Escape pauses the mode; the shortcut resumes it.
 await page.keyboard.press('Escape');
 await expect(page.locator('.sn-bar [data-sn="pick"]')).toContainText('Paused');
 await page.keyboard.press('Escape');
 await page.keyboard.press('Control+Period');
 await expect(page.locator('.sn-bar [data-sn="pick"]')).toContainText('Pick a spot');
 // A drag picks an area; Whole page picks the page.
 const content = (await page.locator('.app-content').boundingBox())!;
 await page.mouse.move(content.x + 60, content.y + 80);
 await page.mouse.down();
 await page.mouse.move(content.x + 260, content.y + 200, { steps: 4 });
 await page.mouse.up();
 await expect(page.locator('.sn-box .sn-what')).toHaveText('Area');
 await page.locator('.sn-box [data-sn="cancel"]').click();
 await page.locator('.sn-bar [data-sn="whole"]').click();
 await expect(page.locator('.sn-box .sn-what')).toHaveText('Whole page');
 await page.locator('.sn-box [data-sn="cancel"]').click();
 // The keyboard alone moves from element to element and picks with Enter.
 await page.keyboard.press('Tab');
 await expect(page.locator('.sn-hot')).toBeVisible();
 await expect(page.locator('.sn-hot span')).not.toBeEmpty();
 await page.keyboard.press('Enter');
 await expect(page.locator('.sn-box')).toBeVisible();
 await expect(page.locator('.sn-box .sn-what')).not.toBeEmpty();
 await page.locator('.sn-box [data-sn="cancel"]').click();

 // The Plan board inside its own same-origin frame.
 const boardAnswer = await page.request.post('/c/rs-learning/plan/addon/api/boards', { data: { name: 'Notes board' } });
 expect(boardAnswer.status()).toBe(201);
 const board = ((await boardAnswer.json()) as { id: string }).id;
 await page.goto(`/c/rs-learning/plan/b/${board}`);
 await layerShown(page);
 const planFrame = page.frameLocator('iframe');
 await expect(planFrame.locator('.board-head')).toBeVisible();
 await start(page);
 const head = await boxOf(page, '.board-head', 'iframe');
 await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2);
 await expect(page.locator('.sn-hot')).toBeVisible();
 await page.mouse.click(head.x + head.width / 2, head.y + head.height / 2);
 await expect(page.locator('.sn-box')).toBeVisible();
 await page.locator('.sn-box textarea').fill('A Plan board note');
 await page.keyboard.press('Enter');
 await expect(page.locator('.sn-box')).toBeHidden();

 // Lead's dock inside its own same-origin frame, with the shortcut starting and resuming there.
 await page.goto(`/c/rs-learning/chat/${lead}`);
 await layerShown(page);
 await page.keyboard.press('Control+KeyJ');
 await expect(page.locator('.lead-dock')).toBeVisible();
 const dock = page.frameLocator('iframe.dock-frame');
 await expect(dock.locator('.composer')).toBeVisible();
 await dock.locator('.composer__input').click();
 await start(page);
 await page.keyboard.press('Escape');
 await expect(page.locator('.sn-bar [data-sn="pick"]')).toContainText('Paused');
 await page.keyboard.press('Control+Period');
 await expect(page.locator('.sn-bar [data-sn="pick"]')).toContainText('Pick a spot');
 const composer = await boxOf(page, '.composer', 'iframe.dock-frame');
 await page.mouse.click(composer.x + composer.width / 2, composer.y + composer.height / 2);
 await expect(page.locator('.sn-box')).toBeVisible();
 await expect(page.locator('.sn-box .sn-what')).not.toBeEmpty();
 await page.locator('.sn-box [data-sn="cancel"]').click();

 // An open modal window: the layer lives inside it, its bar and box can be pressed there, and it returns to the page.
 await page.goto('/c/rs-learning/work/new');
 await layerShown(page);
 const dialog = page.getByRole('dialog', { name: 'New task' });
 await expect(dialog).toBeVisible();
 await start(page);
 await expect(dialog.locator('.sn-layer')).toHaveCount(1);
 await expect(dialog.locator('.sn-bar')).toBeVisible();
 await dialog.getByLabel('Title').click({ position: { x: 8, y: 8 } });
 await expect(dialog.locator('.sn-box')).toBeVisible();
 await page.locator('.sn-box textarea').fill('A note in an open window');
 await page.keyboard.press('Enter');
 await expect(page.locator('.sn-box')).toBeHidden();
 await page.keyboard.press('Escape');
 await expect(page.locator('.sn-bar [data-sn="pick"]')).toContainText('Paused');
 await page.keyboard.press('Escape');
 await expect(dialog).toHaveCount(0);
 await expect.poll(() => page.locator('.sn-layer').evaluate(node => node.parentElement === document.body)).toBe(true);
 await expect(page.locator('.sn-bar')).toBeVisible();
});

test('a new note never opens the microphone by itself, pressing it records, Stop edits the words, Save while recording saves, and the failures are said on the note', async ({ page }) => {
 test.setTimeout(180000);
 await page.setViewportSize({ width: 1440, height: 900 });
 // Every time a page of this tab opens the microphone, counted from the page's start.
 await page.addInitScript(() => {
  const counted = window as unknown as { micOpened: number };
  counted.micOpened = 0;
  const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = constraints => { counted.micOpened++; return open(constraints); };
 });
 const micOpened = () => page.evaluate(() => (window as unknown as { micOpened: number }).micOpened);
 const panel = 'main .home-recent .panel';
 /** Picks `part`: the box opens ready to type, and the microphone is still shut once the layer has read that it could be used. */
 const newNote = async (part = panel) => {
  const before = await micOpened();
  const read = page.waitForResponse(answer => answer.request().method() === 'GET' && answer.frame() === page.mainFrame() && new URL(answer.url()).pathname === '/api/dictation');
  await page.locator(part).first().click({ position: { x: 12, y: 12 } });
  await expect(page.locator('.sn-box textarea')).toBeFocused();
  // The same read again from the page: by its answer the layer has had its own and acted on it.
  const answer = await read;
  expect(answer.ok()).toBe(true);
  await page.evaluate(url => fetch(url).then(again => again.text()), answer.url());
  await expect(page.locator('.sn-box .sn-rec')).toHaveCount(0);
  await expect(page.locator('.sn-box textarea')).toBeFocused();
  expect(await micOpened(), 'the microphone opened by itself').toBe(before);
 };
 /** Presses the microphone, and returns once a second of sound is in the recording. */
 const record = async () => {
  await page.locator('.sn-box [data-sn="rec"]').click();
  await expect(page.locator('.sn-box .sn-rec')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.sn-box [data-sn-clock]')).toContainText('0:01', { timeout: 10000 });
 };
 const saveByEnter = async () => {
  await page.keyboard.press('Enter');
  await expect(page.locator('.sn-box')).toBeHidden({ timeout: 15000 });
 };
 await signIn(page, 'omar@example.com', '/c/rs-learning/home');
 await layerShown(page);
 // A tab from before #4475 still holds that its last note was spoken: nothing reads it.
 await page.evaluate(() => sessionStorage.setItem('gw-screen-notes-voice', '1'));
 await page.reload();
 await layerShown(page);
 await start(page);
 await newNote();
 await page.locator('.sn-box textarea').fill('First typed note');
 await saveByEnter();
 // After a typed note. Record and Stop: the words are shown to edit, then Enter saves them.
 await newNote();
 await record();
 await page.locator('.sn-box [data-sn="recstop"]').click();
 await expect(page.locator('.sn-box textarea')).toHaveValue('Spoken note words', { timeout: 10000 });
 await page.locator('.sn-box textarea').fill('Spoken note words, edited');
 await saveByEnter();
 // After a spoken note. Enter or Save while recording saves at once with the words following.
 await newNote();
 await record();
 await saveByEnter();
 await newNote();
 await record();
 await page.locator('.sn-box [data-sn="save"]').click();
 await expect(page.locator('.sn-box')).toBeHidden({ timeout: 15000 });
 const saved = await savedCount(page);
 expect(saved.some(note => note.words === 'Spoken note words, edited')).toBe(true);
 expect(saved.filter(note => note.words === 'Spoken note words').length).toBeGreaterThanOrEqual(2);
 // After a spoken note and a reload, and on another page of the same tab.
 await page.reload();
 await layerShown(page);
 await start(page);
 await newNote();
 await page.locator('.sn-box [data-sn="cancel"]').click();
 await page.goto('/c/rs-learning/log');
 await layerShown(page);
 await start(page);
 await newNote('.lgp-body .lg-row');
 await page.locator('.sn-box [data-sn="cancel"]').click();
 await page.goto('/c/rs-learning/home');
 await layerShown(page);
 await start(page);
 // A recording that gives no words, and one the Engine fails on, say so on their notes.
 const saidOnNote = async (line: string) => {
  await newNote();
  await record();
  await saveByEnter();
  await page.locator('.sn-bar [data-sn="list"]').click();
  await expect(page.locator('.sn-list .sn-item').first()).toContainText(line);
  await page.locator('.sn-bar [data-sn="list"]').click();
  await page.keyboard.press('Control+Period');
 };
 fake.settings.transcriptionTranscript = '';
 try { await saidOnNote('The recording gave no words'); } finally { fake.settings.transcriptionTranscript = 'Spoken note words'; }
 fake.settings.transcriptionStatus = 500;
 try { await saidOnNote('The recording could not be turned into words'); } finally { fake.settings.transcriptionStatus = 200; }
 // With no speech-to-text the microphone says why it is off, and who can set it.
 fake.settings.transcriptionStatus = 400;
 try {
  await newNote();
  await record();
  await page.locator('.sn-box [data-sn="recstop"]').click();
  await expect(page.locator('.sn-box .sn-mic-off')).toContainText('Speech-to-text is off for this Company', { timeout: 10000 });
  await expect(page.locator('.sn-box .sn-mic-off a')).toHaveText('Set it in Settings › Providers');
  await page.locator('.sn-box [data-sn="cancel"]').click();
 } finally { fake.settings.transcriptionStatus = 200; }
});

test('the list shows each note with its picture, states, link, answer and reason; Still not fixed, answering, Approve and Drop work, and only an Administrator reads the Company\'s notes', async ({ browser }) => {
 test.setTimeout(180000);
 // A Contributor sends a note: it waits, is their own, and is not an Administrator's to read a picture of.
 const member = await browser.newContext({ viewport: { width: 1280, height: 900 } });
 const memberPage = await member.newPage();
 try {
  await signIn(memberPage, 'multi@example.com', '/c/rs-learning/home');
  await layerShown(memberPage);
  await start(memberPage);
  await pick(memberPage, 'main .home-recent .panel', 'Member note waiting for an answer');
  await memberPage.locator('.sn-bar [data-sn="send"]').click();
  await expect(memberPage.locator('.sn-bar')).toBeHidden();
  await start(memberPage);
  await memberPage.locator('.sn-bar [data-sn="list"]').click();
  const waiting = memberPage.locator('.sn-list .sn-item', { hasText: 'Member note waiting for an answer' });
  await expect(waiting).toHaveAttribute('data-state', 'waiting');
  await expect(waiting.locator('[data-sn="approve"]')).toHaveCount(0);
  const waitingId = (await waiting.getAttribute('data-note'))!;
  // Another Member's own list shows none of an Administrator's notes.
  const theirs = await savedCount(memberPage);
  expect(theirs.every(note => !note.words.startsWith('Admin own note'))).toBe(true);
  await memberPage.locator('.sn-list [data-sn="closelist"]').click();

  const admin = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await admin.newPage();
  try {
   await signIn(page, 'omar@example.com', '/c/rs-learning/home');
   await layerShown(page);
   await start(page);
   // An Administrator's own note goes on when sent, with its picture.
   await pick(page, 'main .home-recent .panel', 'Admin own note');
   await page.locator('.sn-bar [data-sn="send"]').click();
   await expect(page.locator('.sn-bar')).toBeHidden();
   await start(page);
   await page.locator('.sn-bar [data-sn="list"]').click();
   await expect(page.locator('.sn-list')).toContainText('Member note waiting for an answer');
   const memberItem = page.locator('.sn-list .sn-item', { hasText: 'Member note waiting for an answer' });
   await expect(memberItem).toHaveAttribute('data-state', 'waiting');
   // The waiting note has Approve and Drop; Approve sends it on.
   await memberItem.locator('[data-sn="approve"]').click();
   await expect(page.locator('.sn-list .sn-item', { hasText: 'Member note waiting for an answer' })).toHaveAttribute('data-state', 'sent');
   // A second waiting note is dropped, closed with its reason.
   const dropped = 'c4104000-0000-4000-8000-000000000020';
   await laneRunAsync(`insert into public.screen_notes(id,company_id,person_id,session_id,words,picked_kind,picked_name,page_path,viewport,version,state)
    values ('${dropped}','${company}','${contributor}',gen_random_uuid(),'Drop this waiting note.','page','Whole page','/home','{}','test','waiting')`);
   await page.locator('.sn-list [data-sn="closelist"]').click();
   await page.locator('.sn-bar [data-sn="list"]').click();
   const dropItem = page.locator('.sn-list .sn-item', { hasText: 'Drop this waiting note.' });
   await expect(dropItem).toHaveAttribute('data-state', 'waiting');
   await dropItem.locator('[data-sn="drop"]').click();
   await expect(page.locator('.sn-list .sn-item', { hasText: 'Drop this waiting note.' })).toHaveAttribute('data-state', 'closed');
   await expect(page.locator('.sn-list .sn-item', { hasText: 'Drop this waiting note.' })).toContainText('Dropped by an Administrator');
   // No assistant has read the sent notes yet, and the note's picture is visible; another Member cannot read the picture route.
   await expect(page.locator('.sn-no-assistant')).toHaveText('No assistant has read the sent notes yet.');
   const adminItem = page.locator('.sn-list .sn-item', { hasText: 'Admin own note' });
   await expect(adminItem).toHaveAttribute('data-state', 'sent');
   const picture = adminItem.locator('img.sn-pic');
   await expect(picture).toBeVisible();
   const pictureUrl = (await picture.getAttribute('src'))!;
   const adminId = (await adminItem.getAttribute('data-note'))!;
   expect((await memberPage.request.get(`/api/screen-notes/${adminId}/picture?company=${company}`)).status()).toBe(404);
   expect((await page.request.get(`/api/screen-notes/${adminId}/picture?company=${company}`)).status()).toBe(200);
   // Ready with a link: Still not fixed goes back with the same picture and the new words.
   await laneRunAsync(`update public.screen_notes set state='ready', ready_at=now(), state_link='https://example.test/pr/4104' where id='${adminId}'`);
   await page.locator('.sn-list [data-sn="closelist"]').click();
   await page.locator('.sn-bar [data-sn="list"]').click();
   const ready = page.locator('.sn-list .sn-item', { hasText: 'Admin own note' });
   await expect(ready).toHaveAttribute('data-state', 'ready');
   await expect(ready.locator('.sn-link')).toHaveAttribute('href', 'https://example.test/pr/4104');
   await ready.locator('[data-sn="still"]').click();
   await page.locator('.sn-list [data-sn-still]').fill('Still not fixed on my screen');
   await page.locator('.sn-list [data-sn="sendback"]').click();
   const sentBack = page.locator('.sn-list .sn-item', { hasText: 'Admin own note' });
   await expect(sentBack).toHaveAttribute('data-state', 'sent');
   await expect(sentBack).toContainText('Still not fixed on my screen');
   await expect(sentBack.locator('img.sn-pic')).toHaveAttribute('src', pictureUrl);
   // A question needs an answer: the answer box sends the note back.
   await laneRunAsync(`update public.screen_notes set state='needs_answer', question='Which button?' where id='${adminId}'`);
   await page.locator('.sn-list [data-sn="closelist"]').click();
   await page.locator('.sn-bar [data-sn="list"]').click();
   const asking = page.locator('.sn-list .sn-item', { hasText: 'Admin own note' });
   await expect(asking).toHaveAttribute('data-state', 'needs_answer');
   await expect(asking).toContainText('Which button?');
   await asking.locator('[data-sn-answer]').fill('The Filter button');
   await asking.locator('[data-sn="answer"]').click();
   await expect(page.locator('.sn-list .sn-item', { hasText: 'Admin own note' })).toHaveAttribute('data-state', 'sent');
   await expect(page.locator('.sn-list .sn-item', { hasText: 'Admin own note' })).toContainText('Your answer: The Filter button');
   // The waiting note's owner still cannot see another person's note through the routes.
   const memberAgain = await savedCount(memberPage);
   expect(memberAgain.some(note => note.words === 'Admin own note')).toBe(false);
   expect(memberAgain.some(note => note.id === waitingId)).toBe(true);
  } finally { await admin.close(); }
 } finally { await member.close(); }
});

// #4275: the worker's pass runs as service_role against the real database and the private bucket: a closed note's
// picture past its thirty days is let go, its row cleared, and its path removed from storage.
test('the worker lets go of a closed note\'s picture past its thirty days as service_role', async () => {
 test.setTimeout(120000);
 const env = (await promisify(execFile)('npx', ['--no-install', 'supabase', 'status', '-o', 'env', ...(lane ? ['--workdir', workdirOf(lane)] : [])], { encoding: 'utf8', timeout: 30000 })).stdout;
 const value = (name: string) => env.match(new RegExp(`^${name}="(.*)"$`, 'm'))![1];
 const service = createClient(value('API_URL'), value('SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
 const id = randomUUID();
 const path = `${company}/${contributor}/${randomUUID().replaceAll('-', '')}.png`;
 const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
 expect((await service.storage.from('screen-notes').upload(path, png, { contentType: 'image/png', upsert: true })).error).toBeNull();
 // Closed 29 days before now, and the pass's clock two days ahead: past its thirty days for this pass alone, never
 // for the lane's worker running the same pass beside this test on the real clock.
 const closedAt = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000).toISOString();
 await laneRunAsync(`insert into public.screen_notes(id,company_id,person_id,session_id,words,picked_kind,picked_name,page_path,viewport,version,state,reason,closed_at,picture)
  values ('${id}','${company}','${contributor}','${randomUUID()}','Old picture note.','page','Whole page','/','{"width":1280}'::jsonb,'test','closed','Dropped by an Administrator','${closedAt}','${path}')`);
 const later = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
 expect(await keepScreenNotePictures(service, { now: () => later })).toBeGreaterThanOrEqual(1);
 const [row] = await laneRowsAsync<{ picture: string | null; picture_deleted_at: string | null }>(`select picture, picture_deleted_at from public.screen_notes where id='${id}'`);
 expect(row.picture).toBeNull();
 expect(row.picture_deleted_at).not.toBeNull();
 expect(await laneRowsAsync(`select name from storage.objects where bucket_id='screen-notes' and name='${path}'`)).toEqual([]);
 expect(await laneRowsAsync(`select path from public.screen_note_picture_drops where path='${path}'`)).toEqual([]);
});

test.describe('on a phone', () => {
 test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
 test('Leave a note is in the side menu, a tap picks with the box at the bottom, and the layer joins the one overlay owner', async ({ page }) => {
  test.setTimeout(120000);
  await signIn(page, 'multi@example.com', '/c/rs-learning/home');
  await layerShown(page);
  await page.locator('.mobile-menu').click();
  await expect(page.locator('#sidebar')).toHaveClass(/is-open/);
  await page.locator('#drawer-notes').click();
  await expect(page.locator('.sn-bar')).toBeVisible();
  await expect(page.locator('#sidebar')).not.toHaveClass(/is-open/);
  await expect(page.locator('.lead-dock')).toHaveCount(0);
  // A tap picks and the box opens at the bottom.
  await page.mouse.click(200, 360);
  await expect(page.locator('.sn-box')).toBeVisible();
  const box = (await page.locator('.sn-box').boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(844);
  expect(box.y).toBeGreaterThan(400);
  await expect(page.locator('.sn-box textarea')).toBeFocused();
  await page.locator('.sn-box textarea').fill('A note left on a phone');
  await page.locator('.sn-box [data-sn="save"]').click();
  await expect(page.locator('.sn-box')).toBeHidden();
  // Opening the drawer closes the notes layer; leaving a note from the drawer closes the drawer instead.
  await page.locator('.mobile-menu').click();
  await expect(page.locator('#sidebar')).toHaveClass(/is-open/);
  await expect(page.locator('.sn-bar')).toBeHidden();
  await page.locator('#drawer-notes').click();
  await expect(page.locator('.sn-bar')).toBeVisible();
  await expect(page.locator('#sidebar')).not.toHaveClass(/is-open/);
 });
 // #4399: the page under the notes is what the person points at, so it is never inert, and a finger reaches it as a mouse
 // does on a computer. A real touch at the middle of the part, not a mouse press: the browser's own touch events are what
 // the layer has to keep from the page.
 type Saved = { words: string; picture: string | null; pictureFailed: boolean; picked: { kind: string; name: string; role: string | null; markup: string | null; box: { left: number; top: number; width: number; height: number } } };
 /** A part of the page, or of the page in `frame`, by its selector: the board draws its cards again whenever it likes, so
  * where a part is is found and measured in one task of the page's (#4422). */
 type Part = { selector: string; frame?: string };
 const middle = async (page: Page, { selector, frame }: Part) => {
  await expect((frame ? page.frameLocator(frame) : page).locator(selector)).toBeVisible();
  const box = await boxOf(page, selector, frame);
  return { box, x: box.x + box.width / 2, y: box.y + box.height / 2 };
 };
 /** One finger on the middle of `part`, its note saved, and the note with the part's place as the finger found it. */
 const tapNote = async (page: Page, part: Part, name: string, words: string) => {
  const at = await middle(page, part);
  await page.touchscreen.tap(at.x, at.y);
  await expect(page.locator('.sn-box .sn-what')).toHaveText(name);
  await page.locator('.sn-box textarea').fill(words);
  await page.locator('.sn-box [data-sn="save"]').tap();
  await expect(page.locator('.sn-box')).toBeHidden({ timeout: 20000 });
  const note = (await savedCount(page) as unknown as Saved[]).find(one => one.words === words)!;
  expect(note.picked).toMatchObject({ kind: 'element', name });
  for (const [side, value] of [['left', at.box.x], ['top', at.box.y], ['width', at.box.width], ['height', at.box.height]] as const) expect(Math.abs(note.picked.box[side] - value), `${name}: ${side}`).toBeLessThan(2);
  return { note, at };
 };
 /** The same, with a picture in the part's shape, and what the note holds of the part. */
 const noteOn = async (page: Page, part: Part, name: string, words: string) => {
  const { note, at } = await tapNote(page, part, name, words);
  // The picture is the part's own: its shape, not the whole screen's.
  expect(note.picture).not.toBeNull();
  const shape = await page.evaluate(async src => { const image = new Image(); image.src = src; await image.decode(); return image.naturalWidth / image.naturalHeight; }, note.picture!);
  expect(Math.abs(shape / (at.box.width / at.box.height) - 1), `${name}: the picture's shape`).toBeLessThan(0.1);
  return note.picked;
 };
 test('a tap picks the part under the finger, in the page, its top bar and the tab bar, and presses nothing', async ({ page }) => {
  test.setTimeout(180000);
  // A chat with nothing said: what it draws comes with the page, where Home's figures arrive later and move its parts.
  await signIn(page, 'omar@example.com', `/c/rs-learning/chat/${lead}`);
  await layerShown(page);
  await expect(page.locator('.try-one__btn')).toBeVisible();
  await start(page);
  // The keyboard passes over the closed drawer: it starts at the first part that is seen.
  await page.keyboard.press('Tab');
  await expect(page.locator('.sn-hot span')).toContainText('Open menu');
  const heading = await noteOn(page, { selector: '.main-h' }, 'LeadMain', 'The heading');
  expect(heading.role).toBe('heading');
  expect(heading.markup).toMatch(/^<h2/);
  const here = page.url();
  const composer = page.locator('.composer__input');
  await expect(composer).toHaveValue('');
  const suggestion = { selector: '.try-one__btn' };
  const name = (await page.locator(suggestion.selector).innerText()).trim().replace(/\s+/g, ' ');
  const button = await noteOn(page, suggestion, name, 'A button in the page');
  expect(button.role).toBe('button');
  expect(button.markup).toMatch(/^<button/);
  // An icon alone: the button is picked, not its drawing.
  const searchButton = { selector: '.m-top button[aria-label="Search"]' };
  const search = await noteOn(page, searchButton, 'Search', 'A button in the top bar');
  expect(search.role).toBe('button');
  const more = await noteOn(page, { selector: '#tab-more' }, 'More sections', 'A button in the tab bar');
  expect(more.role).toBe('button');
  // Nothing pressed did what it does: no words in the box, no search, no menu, no other page.
  await expect(composer).toHaveValue('');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('.shell-tabbar [role="menu"]')).toHaveCount(0);
  expect(page.url()).toBe(here);
  // Nor does a tap beside the open box: the note being written stays, with its words.
  const link = await middle(page, searchButton);
  await page.touchscreen.tap(link.x, link.y);
  await page.locator('.sn-box textarea').fill('Half a note');
  await page.touchscreen.tap(link.x, link.y);
  await expect(page.locator('.sn-box textarea')).toHaveValue('Half a note');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  const menu = await middle(page, { selector: '.mobile-menu' });
  await page.touchscreen.tap(menu.x, menu.y);
  await expect(page.locator('.sn-box textarea')).toHaveValue('Half a note');
  await expect(page.locator('#sidebar')).not.toHaveClass(/is-open/);
  await page.locator('.sn-box [data-sn="cancel"]').tap();
  // Picking again, the bar is its Pick button alone (#4419): pressed, it pauses and the rest is back.
  await page.locator('.sn-bar [data-sn="pick"]').tap();
  // Nor one beside the list, a sheet over the page.
  await page.locator('.sn-bar [data-sn="list"]').tap();
  await expect(page.locator('.sn-list .sn-item').first()).toBeVisible();
  await page.touchscreen.tap(link.x, link.y);
  await expect(page.locator('.sn-list .sn-item').first()).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.locator('.sn-list [data-sn="closelist"]').tap();
  // Paused, the page is used as before, and the notes go on to the next page, where Back closes them and stays.
  await expect(page.locator('.sn-bar [data-sn="pick"]')).toContainText('Paused');
  await page.locator('.shell-tabbar').getByRole('link', { name: 'Inbox' }).tap();
  await expect(page).not.toHaveURL(here);
  await expect(page.locator('.page-title, .m-title').first()).toContainText('Inbox');
  const there = page.url();
  await expect(page.locator('.sn-bar')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.sn-bar')).toBeHidden();
  expect(page.url()).toBe(there);
  await page.goBack();
  await expect(page).toHaveURL(here);
 });
 // #4419: while picking, the bar is one button under the page's head row, so nothing in that row is behind it.
 test('while picking the bar folds to the button that ends it, the page\'s head row can be picked, and the whole bar comes back', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 384, height: 798 });
  // Lead's team chat is made on its profile in the Engine.
  fake.settings.profiles.set(`co-${company.replaceAll('-', '')}`, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
  await signIn(page, 'omar@example.com', `/c/rs-learning/team/${lead}`);
  await layerShown(page);
  const name = 'New private conversation with Lead';
  await expect(page.getByRole('link', { name })).toBeVisible();
  await start(page);
  const bar = page.getByRole('toolbar', { name: 'Screen notes' });
  const pickButton = bar.getByRole('button', { name: 'Pick a spot' });
  await expect(bar.getByRole('button')).toHaveCount(1);
  await expect(pickButton).toHaveAttribute('aria-pressed', 'true');
  const here = page.url();
  await tapNote(page, { selector: '.head-pen' }, name, 'A link in the head row');
  expect(page.url()).toBe(here);
  // Saved, picking goes on and the bar is folded again; pressed, it pauses and every control is back.
  await expect(bar.getByRole('button')).toHaveCount(1);
  await pickButton.tap();
  for (const control of ['Paused', 'Whole page', 'Notes 1', 'Send 1', 'Close']) await expect(bar.getByRole('button', { name: control, exact: true })).toBeVisible();
  await bar.getByRole('button', { name: 'Paused' }).tap();
  await expect(bar.getByRole('button')).toHaveCount(1);
 });
 /** A phone's Plan board of one card, open and drawn for good, with the notes started. */
 const boardOfOneCard = async (page: Page, idTail: string, cardName: string) => {
  const board = `70000000-0000-4000-8000-00000000${idTail}`, list = `71000000-0000-4000-8000-00000000${idTail}`;
  await laneRunAsync(`insert into plan_board.boards(id,company_id,name,made_by,cards_numbered) values ('${board}','${company}','Phone notes board ${idTail}','20000000-0000-0000-0000-000000000001',1);
   insert into plan_board.lists(id,company_id,board_id,name,position,created_by) values ('${list}','${company}','${board}','Ideas',1,'20000000-0000-0000-0000-000000000001');
   insert into plan_board.cards(id,company_id,board_id,list_id,name,position,number,created_by) values (gen_random_uuid(),'${company}','${board}','${list}','${cardName}',1,1,'20000000-0000-0000-0000-000000000001');`);
  // An Administrator's board draws its cards a second time once their acts on it are read, after it says it has settled:
  // the card is picked once that is drawn, never one about to leave the page (#4422, #4484).
  const ofActs = (url: URL) => url.pathname.endsWith(`/api/boards/${board}/acts`);
  const acts = await pageRequests(page, ofActs);
  const asked = page.waitForRequest(request => ofActs(new URL(request.url())));
  await signIn(page, 'omar@example.com', `/c/rs-learning/plan/b/${board}`);
  await layerShown(page);
  // The board's one card.
  const card = { selector: '.card .card-name', frame: 'iframe[name="gw-plan"]' };
  const inner = page.frameLocator(card.frame);
  await asked;
  await acts.quiet('the person\'s acts on the board');
  await expect(inner.locator(card.selector)).toHaveText(cardName);
  await start(page);
  return { board, card, inner };
 };
 test('a tap inside the Plan board picks the card under the finger and does not open it', async ({ page }) => {
  test.setTimeout(120000);
  const { board, card, inner } = await boardOfOneCard(page, '4399', 'Point at this card');
  const picked = await noteOn(page, card, 'Point at this card', 'A card on a phone');
  expect(picked.role).toBe('part');
  expect(picked.markup).toMatch(/^<span[^>]*class="card-name"/);
  await expect(inner.locator('.card-window')).toBeHidden();
  expect(page.url()).toContain(`/plan/b/${board}`);
 });
 // #4484: the board draws its cards again whenever a change arrives, also between the pick and its picture.
 test('a card drawn again as the note\'s box opens is still the note\'s picture, its place is when the card has gone, and one with no size is a failed picture', async ({ page }) => {
  test.setTimeout(120000);
  const { card, inner } = await boardOfOneCard(page, '4484', 'Drawn again');
  /** Does `what` to the board's cards once, as soon as the note's box opens and before its picture is taken. */
  const asBoxOpens = (what: 'copy' | 'remove' | 'hide') => page.evaluate(({ what, frame }) => {
   const box = document.querySelector('.sn-box')!;
   const seen = new MutationObserver(() => {
    if (box.hasAttribute('hidden')) return;
    seen.disconnect();
    for (const one of document.querySelector<HTMLIFrameElement>(frame)!.contentDocument!.querySelectorAll<HTMLElement>('.card')) {
     if (what === 'copy') one.replaceWith(one.cloneNode(true)); else if (what === 'remove') one.remove(); else one.style.display = 'none';
    }
    document.documentElement.dataset.cardsDid = what;
   });
   seen.observe(box, { attributes: true, attributeFilter: ['hidden'] });
  }, { what, frame: card.frame });
  const did = (what: string) => expect(page.locator('html')).toHaveAttribute('data-cards-did', what);
  await asBoxOpens('copy');
  await noteOn(page, card, 'Drawn again', 'A card drawn again');
  await did('copy');
  // Still in the page with no size: said as a picture that failed, never kept as one empty pixel.
  await asBoxOpens('hide');
  const { note } = await tapNote(page, card, 'Drawn again', 'A card with no size');
  await did('hide');
  expect(note).toMatchObject({ picture: null, pictureFailed: true });
  await inner.locator('.card').evaluate(one => { (one as HTMLElement).style.display = ''; });
  // Gone, with nothing of its name in its place: the picked box of the page, as an area is.
  await asBoxOpens('remove');
  await noteOn(page, card, 'Drawn again', 'A card gone');
  await did('remove');
 });
});
