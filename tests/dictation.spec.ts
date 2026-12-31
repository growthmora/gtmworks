import { test, expect, freshSeed, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { holdsPage } from './held-page';
import { signIn } from './sign-in';
import { readFile } from 'node:fs/promises';
import { serverLogOf } from './lane.mjs';

// #160: voice dictation. The browser records with the microphone, the route sends that one recording to the Engine for
// the Agent's own profile, and the words land in the composer. A Contributor may dictate only for an Agent they see in
// their own Company: a hidden Agent and another Company are not found. The component tests cover hold, click, Escape,
// the cross, the longest recording, send and reduced motion; this drives the real browser microphone (a fake device)
// by a hold and by the shortcut (#1481).
test.use({ permissions: ['microphone'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

const company = '10000000-0000-0000-0000-000000000001';
const other = '10000000-0000-0000-0000-000000000002';

let fake: Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo);
 fake = await laneHermes();
 fake.settings.transcriptionTranscript = 'Draft the launch note';
 // The Company attached to its Engine, as the worker leaves it (ADR 0014): its own profile, which its Agent runs on, so
 // the Agent is among those the Engine handle finds for a reader who sees it (company_app_agents).
 await laneRunAsync(`insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','co-${company.replaceAll('-','')}',true,true)
  on conflict (company_id) do update set profile=excluded.profile`);
 await laneRunAsync(`delete from public.hermes_agents where company_id='${company}' and name='Hidden writer'`);
 await laneRunAsync(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile)
  values ('${randomUUID()}','${company}','${randomUUID()}','Hidden writer',false,'co-${company.replaceAll('-','')}')`);
});
test.afterAll(async () => { await fake?.close(); });

test('a Member holds the microphone and the Engine\'s words land in the composer', async ({ page }) => {
 await signIn(page, 'omar@example.com', '/c/pq-learning/chat');
 const box = page.getByRole('textbox', { name: 'Message' });
 await box.fill('Plan:');
 const mic = page.locator('.composer__mic');
 const at = (await mic.boundingBox())!;
 await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
 await page.mouse.down();
 await expect(page.locator('.composer.is-rec')).toBeVisible();
 await expect(page.locator('.wave__bar')).toHaveCount(28);
 await expect(page.locator('.composer__rec')).toContainText('0:0');
 // The recorder's own clock reaches a second: it has recorded what the release will send, and the press is a hold (400 ms).
 await expect(page.locator('.composer__rec')).toContainText('0:01');
 await expect(page.getByRole('button', { name: 'Finish recording' })).toHaveAttribute('aria-pressed', 'true');
 await page.mouse.up();
 await expect(box).toHaveValue('Plan: Draft the launch note');
 await expect(box).toBeFocused();
 await expect.poll(() => holdsPage(page)).toBe(false);
 expect(fake.settings.transcriptions.length).toBeGreaterThan(0);
});

// #3985: on a phone with the keyboard open, a press on the mic never takes the focus from the field, so the keyboard does
// not close and open again and the composer stays still under the finger: held two seconds by touch, the field is the
// focused element the whole time, the mic moves no more than 2 px, and the release ends the recording with its words.
test.describe('on a phone', () => {
 test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
 test('a two-second touch hold on the mic keeps the field focused and the mic still, and the words land (#3985)', async ({ page }) => {
  await signIn(page, 'omar@example.com', '/c/pq-learning/chat');
  const box = page.getByRole('textbox', { name: 'Message' });
  await box.fill('Plan:');
  await box.focus();
  const mic = page.locator('.composer__mic').first();
  const at = (await mic.boundingBox())!;
  // Every frame from the press to the release: whether the field holds the focus, where the mic is, and any cancel.
  await page.evaluate(() => {
   const seen = { frames: [] as { focused: boolean, x: number, y: number }[], cancels: 0, running: true };
   (window as unknown as { seen: typeof seen }).seen = seen;
   document.addEventListener('pointercancel', () => { seen.cancels += 1; }, true);
   const frame = () => {
    if (!seen.running) return;
    const field = document.querySelector('.composer__input'); const button = document.querySelector('.composer__mic')!.getBoundingClientRect();
    seen.frames.push({ focused: document.activeElement === field, x: button.x, y: button.y });
    requestAnimationFrame(frame);
   };
   requestAnimationFrame(frame);
  });
  const session = await page.context().newCDPSession(page);
  const x = at.x + at.width / 2; const y = at.y + at.height / 2;
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await expect(page.locator('.composer.is-rec')).toBeVisible();
  // Held two seconds of recording: the clock counts from the moment the microphone is open.
  await expect(page.locator('.composer__rec')).toContainText(/0:0[2-9]/);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(box).toHaveValue('Plan: Draft the launch note');
  const seen = await page.evaluate(() => { const held = (window as unknown as { seen: { frames: { focused: boolean, x: number, y: number }[], cancels: number, running: boolean } }).seen; held.running = false; return held; });
  expect(seen.frames.length).toBeGreaterThan(20);
  expect(seen.frames.every(frame => frame.focused), 'the field holds the focus in every frame of the hold').toBe(true);
  expect(Math.max(...seen.frames.map(frame => Math.max(Math.abs(frame.x - at.x), Math.abs(frame.y - at.y)))), 'the mic stays within 2 px').toBeLessThanOrEqual(2);
  expect(seen.cancels).toBe(0);
  await expect(box).toBeFocused();
 });
});

// #1481: Ctrl+Shift+Space starts dictation in the box that holds the focus and stops it, and the longest recording is the
// Agent profile's own `voice.max_recording_seconds`, which the route answers with the listening language.
test('a Member starts and stops dictation with Ctrl+Shift+Space, and the route answers the profile\'s longest recording', async ({ page }) => {
 const profile = `co-${company.replaceAll('-', '')}`;
 if (!fake.settings.profiles.has(profile)) fake.settings.profiles.set(profile, { soul: '', provider: 'openrouter', model: 'test/model', key: null, config: {}, credentials: {} });
 fake.settings.profiles.get(profile)!.config = { stt: { provider: 'groq' }, voice: { max_recording_seconds: 45 } };
 await signIn(page, 'omar@example.com', '/c/pq-learning/chat');
 const box = page.getByRole('textbox', { name: 'Message' });
 await box.fill('Plan:');
 await box.focus();
 const heard = fake.settings.transcriptions.length;
 // The box reads the Agent's listening language and longest recording as the recording starts.
 const read = page.waitForResponse(response => response.url().includes('/api/dictation?') && response.request().method() === 'GET');
 await page.keyboard.press('Control+Shift+Space');
 const answer = await read;
 expect(answer.status()).toBe(200);
 expect((await answer.json()).limit).toBe(45);
 await expect(page.locator('.composer.is-rec')).toBeVisible();
 await expect(page.locator('.wave__hint')).toContainText('Ctrl+Shift+Space to finish');
 // A second of sound, so the recorder has something to hand over.
 await expect(page.locator('.composer__rec')).toContainText('0:01');
 expect(await holdsPage(page), 'a page that records does not load itself (#5814)').toBe(true);
 await page.keyboard.press('Control+Shift+Space');
 await expect(box).toHaveValue('Plan: Draft the launch note');
 await expect(box).toBeFocused();
 expect(fake.settings.transcriptions.length).toBeGreaterThan(heard);
});

// #1481: a Member's own longest recording, chosen on Your voice, is their override on their own row (Omar, 2026-12-05):
// their dictation stops at it, a Contributor's still at the Agent profile's, and the shared profile keeps its own value.
test('a Member\'s own longest recording governs their dictation alone, and never reaches the Agent\'s profile', async ({ page, browser }) => {
 const profile = `co-${company.replaceAll('-', '')}`;
 if (!fake.settings.profiles.has(profile)) fake.settings.profiles.set(profile, { soul: '', provider: 'openrouter', model: 'test/model', key: null, config: {}, credentials: {} });
 fake.settings.profiles.get(profile)!.config = { stt: { provider: 'groq' }, voice: { max_recording_seconds: 45 } };
 await signIn(page, 'omar@example.com', '/c/pq-learning/settings?section=your-voice');
 await page.getByRole('combobox', { name: 'Longest recording' }).selectOption('30');
 await expect(page.getByText('Saved: recordings stop at 30 seconds')).toBeVisible();
 await page.getByRole('combobox', { name: 'End of your turn' }).selectOption('1.5');
 await expect(page.getByText('Saved: your turn ends after a 1.5s pause')).toBeVisible();
 await page.reload();
 await expect(page.getByRole('combobox', { name: 'Longest recording' })).toHaveValue('30');
 await expect(page.getByRole('combobox', { name: 'End of your turn' })).toHaveValue('1.5');
 const limitOf = async (on: typeof page) => {
  await on.goto('/c/pq-learning/chat');
  const box = on.getByRole('textbox', { name: 'Message' });
  await box.focus();
  const read = on.waitForResponse(response => response.url().includes('/api/dictation?') && response.request().method() === 'GET');
  await on.keyboard.press('Control+Shift+Space');
  const limit = (await (await read).json()).limit;
  await on.keyboard.press('Escape');
  await expect(on.locator('.composer.is-rec')).toHaveCount(0);
  return limit;
 };
 expect(await limitOf(page)).toBe(30);
 // The Company's one Agent is hidden; the Contributor is let see it for this test, then not, as the next test needs.
 const reviewerId = '20000000-0000-0000-0000-000000000003';
 const grant = `select company_id, '${reviewerId}'::uuid, id from public.hermes_agents where company_id='${company}' and name='Hidden writer'`;
 await laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) ${grant}`);
 try {
  const other = await browser.newContext({ permissions: ['microphone'] });
  const reviewer = await other.newPage();
  await signIn(reviewer, 'reviewer@example.com', '/c/pq-learning/chat');
  expect(await limitOf(reviewer)).toBe(45);
  await other.close();
 } finally {
  await laneRunAsync(`delete from public.member_agent_access where company_id='${company}' and person_id='${reviewerId}'`);
 }
 expect(fake.settings.profiles.get(profile)!.config.voice).toEqual({ max_recording_seconds: 45 });
 expect(await laneRowsAsync(`select voice_longest_recording, voice_turn_end::text as voice_turn_end from public.people where id=(select id from auth.users where email='omar@example.com')`)).toEqual([{ voice_longest_recording: 30, voice_turn_end: '1.5' }]);
 // Back to Each Agent's own clears the override on the person's own row; the Agent profile's pause holds again.
 await page.goto('/c/pq-learning/settings?section=your-voice');
 await page.getByRole('combobox', { name: 'End of your turn' }).selectOption('');
 await expect(page.getByText('Saved: your turn ends after each Agent’s own pause')).toBeVisible();
 expect(await laneRowsAsync(`select voice_longest_recording, voice_turn_end::text as voice_turn_end from public.people where id=(select id from auth.users where email='omar@example.com')`)).toEqual([{ voice_longest_recording: 30, voice_turn_end: null }]);
});

test('a Contributor cannot transcribe for a hidden Agent or in another Company', async ({ page }) => {
 await signIn(page, 'reviewer@example.com', '/c/pq-learning/chat');
 const hiddenId = (await laneRowsAsync<{ id: string }>(`select id from public.hermes_agents where company_id='${company}' and name='Hidden writer'`))[0]?.id;
 expect(hiddenId).toBeTruthy();
 const audio = { dataUrl: 'data:audio/webm;base64,dm9pY2U=', mimeType: 'audio/webm' };
 const hiddenAnswer = await page.request.post('/api/dictation', { data: { company, agent: hiddenId, ...audio } });
 expect(hiddenAnswer.status()).toBe(404);
 const otherAnswer = await page.request.post('/api/dictation', { data: { company: other, agent: hiddenId, ...audio } });
 expect(otherAnswer.status()).toBe(404);
 // The language read follows the same rule.
 expect((await page.request.get(`/api/dictation?company=${company}&agent=${hiddenId}`)).status()).toBe(404);
 expect((await page.request.get(`/api/dictation?company=${other}&agent=${hiddenId}`)).status()).toBe(404);
});

// #3587: each dictation's POST writes one `dictation_done` line, so a slow transcription can be measured: the recording's
// size and type, its state, and the Engine's own time, which holds the Engine's wait. A failing Engine writes `failed`.
test('a dictation writes one dictation_done line with its size, its state and the Engine\'s time', async ({ page }) => {
 await signIn(page, 'omar@example.com', '/c/pq-learning/chat');
 // The Owner sees every Agent of the Company, the one the Contributor does not see included.
 const agent = (await laneRowsAsync<{ id: string }>(`select id from public.hermes_agents where company_id='${company}' and name='Hidden writer'`))[0]?.id; expect(agent).toBeTruthy();
 const from = (await readFile(serverLogOf(), 'utf8').catch(() => '')).length;
 const lines = async () => (await readFile(serverLogOf(), 'utf8').catch(() => '')).slice(from).split('\n').filter(entry => entry.includes('"dictation_done"') && entry.includes(agent))
  .map(entry => JSON.parse(entry.slice(entry.indexOf('{'))) as { company: string, agent: string, bytes: number, mimeType: string, state: string, ms: { read: number, engine: number } });
 const audio = { dataUrl: `data:audio/webm;base64,${Buffer.from('a short recording').toString('base64')}`, mimeType: 'audio/webm' };
 const detail = fake.settings.transcriptionDetail;
 fake.settings.transcriptionDelayMs = 700;
 try {
  const answer = await page.request.post('/api/dictation', { data: { company, agent, ...audio } });
  expect(answer.status()).toBe(200);
  await expect.poll(async () => (await lines()).length).toBe(1);
  const [done] = await lines();
  expect({ company: done.company, agent: done.agent, bytes: done.bytes, mimeType: done.mimeType, state: done.state }).toEqual({ company, agent, bytes: 'a short recording'.length, mimeType: 'audio/webm', state: 'transcribed' });
  expect(done.ms.engine, 'the Engine\'s time holds its wait').toBeGreaterThanOrEqual(700);
  expect(done.ms.read).toBeGreaterThanOrEqual(0);
  const log = await readFile(serverLogOf(), 'utf8');
  expect(log.slice(from), 'never the words').not.toContain(fake.settings.transcriptionTranscript);
  fake.settings.transcriptionDelayMs = 0; fake.settings.transcriptionStatus = 500; fake.settings.transcriptionDetail = 'Internal Server Error';
  expect((await page.request.post('/api/dictation', { data: { company, agent, ...audio }, failOnStatusCode: false })).status()).toBe(502);
  await expect.poll(async () => (await lines()).map(entry => entry.state)).toEqual(['transcribed', 'failed']);
 } finally {
  fake.settings.transcriptionDelayMs = 0; fake.settings.transcriptionStatus = 200; fake.settings.transcriptionDetail = detail;
 }
});

// #5357: a recording made while the Engine restarts. Its listeners refuse the connection, as a stopped container's do: the
// route says so apart from a recording that could not be read, the box keeps the recording, and it becomes text by itself
// once the Engine is back.
test('a recording made while the Engine is away is kept, and becomes text once it is back (#5357)', async ({ page }) => {
 await signIn(page, 'omar@example.com', '/c/pq-learning/chat');
 const from = (await readFile(serverLogOf(), 'utf8').catch(() => '')).length;
 const box = page.getByRole('textbox', { name: 'Message' });
 await box.fill('Plan:');
 const line = page.locator('.composer-error');
 const heard = fake.settings.transcriptions.length;
 let sent = '';
 await fake.stop();
 try {
  const refused = page.waitForResponse(response => response.url().endsWith('/api/dictation') && response.request().method() === 'POST');
  await page.keyboard.press('Control+Shift+Space');
  await expect(page.locator('.composer__rec')).toContainText('0:01');
  await page.keyboard.press('Control+Shift+Space');
  const answer = await refused;
  sent = answer.request().postDataJSON().dataUrl;
  expect(answer.status()).toBe(503);
  expect(await answer.json()).toEqual({ state: 'unreachable', again: true });
  await expect(line).toHaveText(/isn’t answering right now. Your recording is kept/);
  await expect(line.getByRole('button', { name: 'Discard recording' })).toBeVisible();
  await expect.poll(async () => (await readFile(serverLogOf(), 'utf8')).slice(from)).toMatch(/"dictation_done".*"state":"unreachable"/);
  expect((await readFile(serverLogOf(), 'utf8')).slice(from), 'never the audio').not.toContain(sent.slice(sent.indexOf(',') + 1).slice(0, 200));
 } finally { await fake.start(); }
 const again = page.waitForRequest(request => request.url().endsWith('/api/dictation') && request.method() === 'POST');
 expect((await again).postDataJSON().dataUrl).toBe(sent);
 await expect(box).toHaveValue('Plan: Draft the launch note', { timeout: 40_000 });
 await expect(line).toHaveCount(0);
 expect(fake.settings.transcriptions.length).toBeGreaterThan(heard);
});

// #5357: Try again pressed by touch, with the keyboard open: the field keeps the focus (ADR 0074).
test.describe('on a phone, a recording that did not become text', () => {
 test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
 test('Try again and Discard are pressed by touch, keep the field focused, and the same recording becomes text (#5357)', async ({ page }) => {
  await signIn(page, 'omar@example.com', '/c/pq-learning/chat');
  const box = page.getByRole('textbox', { name: 'Message' });
  await box.fill('Plan:'); await box.focus();
  const detail = fake.settings.transcriptionDetail;
  fake.settings.transcriptionStatus = 500; fake.settings.transcriptionDetail = 'Internal Server Error';
  try {
   await page.keyboard.press('Control+Shift+Space');
   await expect(page.locator('.composer__rec')).toContainText('0:01');
   await page.keyboard.press('Control+Shift+Space');
   const line = page.locator('.composer-error');
   await expect(line).toContainText('The recording did not become text.');
   for (const name of ['Try again', 'Discard recording']) expect((await page.getByRole('button', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
   await page.evaluate(() => { const seen = window as unknown as { left: number }; seen.left = 0; document.querySelector('.composer__input')!.addEventListener('blur', () => { seen.left += 1; }); });
   await page.getByRole('button', { name: 'Discard recording' }).tap();
   await expect(line).toHaveCount(0);
   await expect(box).toBeFocused();
   await page.keyboard.press('Control+Shift+Space');
   await expect(page.locator('.composer__rec')).toContainText('0:01');
   await page.keyboard.press('Control+Shift+Space');
   await expect(line).toContainText('The recording did not become text.');
  } finally { fake.settings.transcriptionStatus = 200; fake.settings.transcriptionDetail = detail; }
  await page.getByRole('button', { name: 'Try again' }).tap();
  await expect(box).toHaveValue('Plan: Draft the launch note');
  await expect(box).toBeFocused();
  expect(await page.evaluate(() => (window as unknown as { left: number }).left), 'the field never lost the focus').toBe(0);
 });
});
