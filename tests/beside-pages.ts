import { randomUUID } from 'node:crypto';
import { expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import type { FrameLocator, TestInfo } from '@playwright/test';

// What the specs of two pages beside each other share (#5172): one of each kind of page that stands in a side, with something of its own
// to see, and the ways to open them and to read the two sides.
export const company = '10000000-0000-0000-0000-000000000001', slug = 'rs-learning', at = `/c/${slug}`, profile = `co-${company.replaceAll('-', '')}`;
export const omar = '20000000-0000-0000-0000-000000000001';
export const lead = randomUUID(), chats = [randomUUID(), randomUUID(), randomUUID()], titles = ['The brief', 'The budget', 'The menu'];
export const sessionOf = (n: number) => `session-${chats[n]}`;
export type Fake = Awaited<ReturnType<typeof laneHermes>>;

export async function besideSeed(testInfo: TestInfo): Promise<Fake> {
 freshSeed(testInfo); const fake = await laneHermes(); const now = Math.floor(Date.now() / 1000) - 1000;
 fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 chats.forEach((chat, n) => { fake.settings.sessions.set(`session-${chat}`, { profile, messages: [{ role: 'user', content: titles[n], timestamp: now + n * 10 }, { role: 'assistant', content: `Done with ${titles[n].toLowerCase()}.`, timestamp: now + n * 10 + 1 }] }); fake.settings.sessionTitles.set(`${profile}:session-${chat}`, titles[n]); });
 fake.settings.kanban.task({ title: 'The default board task', status: 'ready' }); fake.settings.kanban.makeBoard({ slug: 'launch', name: 'Launch' }); fake.settings.kanban.on('launch')!.task({ title: 'Plan the launch', status: 'ready' });
 await laneRunAsync(`do $$ begin update public.people set language='en' where id='${omar}'; delete from public.conversations where company_id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,read_at) values ${chats.map((chat, n) => `('${chat}','${company}','${omar}','${lead}','Lead','session-${chat}',to_timestamp(${now + n * 10}),now())`).join(',')}; end $$;`);
 return fake;
}

export const ask = async (page: Page, method: string, path: string, body?: object) => {
 const answer = await page.request.fetch(path, { method, headers: { 'content-type': 'application/json', origin: new URL(page.url()).origin }, data: body && JSON.stringify(body) }); const text = await answer.text();
 expect(answer.ok(), `${method} ${path} ${answer.status()} ${text}`).toBe(true); return text ? JSON.parse(text) : null;
};
export const plan = (page: Page, method: string, path: string, body?: object) => ask(page, method, `${at}/plan/addon/api/${path}`, body);
/** A Plan board with a list, and a card for each name. */
export async function planBoard(page: Page, name: string, cards: string[] = []) {
 const id = (await plan(page, 'POST', 'boards', { name, visibility: 'company' })).id as string; const list = (await plan(page, 'POST', `boards/${id}/lists`, { name: 'Doing' })).id as string; await plan(page, 'POST', `boards/${id}/lists`, { name: 'Done' });
 const made: string[] = []; for (const card of cards) made.push((await plan(page, 'POST', `lists/${list}/cards`, { name: card })).id); return { id, list, cards: made };
}
/** A whiteboard with a node for each name under its first. */
export async function whiteboard(page: Page, title: string, nodes = ['One', 'Two']) {
 const id = (await ask(page, 'POST', '/api/whiteboards', { company })).id as string; const root = (await ask(page, 'GET', `/api/whiteboards/${id}?company=${company}`)).items[0].id;
 for (let from = 0; from === 0 || from < nodes.length; from += 40) await ask(page, 'PATCH', `/api/whiteboards/${id}`, { company, since: 0, acts: [...from ? [] : [{ op: 'patch', id: root, set: { data: { title } } }], ...nodes.slice(from, from + 40).map((name, n) => ({ op: 'put', id: randomUUID(), kind: 'topic', parent: root, rank: from + n + 1, data: { title: name } }))] });
 return id;
}
/** A page opened by its address, and in the strip of a computer: its tab waits until the side panel's poll says the page is the person's to open, and a
 * window that is left before that keeps no tab of it. */
export async function tabbed(page: Page, key: string) { if (!page.url().endsWith(`/${key}`)) await page.goto(`${at}/${key}`); await expect(tab(page, key)).toBeVisible(ready); }
export const wide = async (page: Page, path: string, width = 1440, email = 'omar@example.com') => { page.setDefaultTimeout(15000); await page.setViewportSize({ width, height: 900 }); await signIn(page, email, `${at}/${path}`); if (width >= 768) await tabbed(page, path); };

// ---- the two sides ----
export const host = (page: Page) => page.locator('.side--host'); export const guestSide = (page: Page) => page.locator('.side--guest:not([data-closing])');
export const guest = (page: Page) => page.frameLocator('.side--guest:not([data-closing]) iframe[name="gw-side"]');
export const tab = (page: Page, key: string) => page.locator(`.chat-tabs [data-tab="${key}"]`);
export const chatRow = (page: Page, n: number) => page.locator(`#sb-recent a.thread-item[href$="${chats[n]}"]`);
/** The names of the pages from left to right, the one in use with a star before it; of a page alone, nothing. */
export const sides = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.side[data-at]')].filter(one => one.offsetWidth).sort((one, other) => one.getBoundingClientRect().left - other.getBoundingClientRect().left)
 .map(one => (one.hasAttribute('data-used') ? '*' : '') + one.getAttribute('aria-label')));
export const shows = (page: Page, order: string[]) => expect.poll(() => sides(page).catch(() => null), { timeout: 20000 }).toEqual(order);
/** Whether a page is drawn, in the window or in the frame beside it, by something only it shows. */
export type Scope = Pick<Page, 'getByText' | 'getByRole' | 'locator' | 'frameLocator'> | FrameLocator;
export const ready = { timeout: 25000 };
export const drawn = {
 chat: (scope: Scope, n = 0) => expect(scope.getByText(`Done with ${titles[n].toLowerCase()}.`, { exact: true })).toBeVisible(ready),
 team: (scope: Scope) => expect(scope.getByText('Everyone who works with Lead can read this')).toBeVisible(ready),
 kanban: (scope: Scope, task = 'The default board task') => expect(scope.getByRole('article', { name: task })).toBeVisible(ready),
 plan: async (scope: Scope, board: string) => { const inner = scope.frameLocator('iframe[name="gw-plan"]'); await expect(inner.locator('html')).toHaveAttribute('data-wired', 'true', ready); await expect(inner.locator('main#board')).toHaveAttribute('data-board', board); },
 map: (scope: Scope) => expect(scope.locator('.wb-flow[data-ready]')).toBeVisible(ready),
};
/** The list beside Work, opened by the pointer. */
export async function workList(page: Page) { await page.mouse.move(700, 600); await page.locator('.shell-rail [data-place="work"]').hover(); await expect(page.locator('.work-list')).toBeVisible(); }
/** Carries a row or a tab over the page to a spot, and leaves it held there. The drag begins with a small step, as a hand's does. */
export async function carry(page: Page, from: ReturnType<Page['locator']>, to: { x: number, y: number }) {
 await from.hover(); await page.mouse.down(); const box = (await from.boundingBox())!; await page.mouse.move(box.x + box.width / 2 + 8, box.y + box.height / 2 + 4, { steps: 2 }); await page.mouse.move(to.x, to.y, { steps: 6 });
}
/** The middle of one half of the room for pages. */
export async function half(page: Page, side: 'left' | 'right') { const box = (await page.locator('.sides').boundingBox())!; return { x: box.x + box.width * (side === 'left' ? 0.25 : 0.75), y: box.y + 200 }; }
export const edge = (page: Page) => page.getByRole('separator', { name: 'Edge between the two pages' });
export const mark = (page: Page) => page.locator('.side-drop__at');
/** The page in focus on a link, opened beside by its key. */
export const besideKey = async (page: Page, link: ReturnType<Page['locator']>) => { await link.focus(); await page.keyboard.press('Alt+Enter'); };
export const lettersIn = (scope: Scope) => scope.locator('.composer__input');
