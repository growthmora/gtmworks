import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { cdp, page } from 'vitest/browser';
// Gives cdp() Playwright's session type (its send), as the config's provider does at run time.
import type {} from '@vitest/browser-playwright';
import { ComposerPlaceProvider } from '@/app/composer-place';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import type { ConversationMessage } from '@/lib/conversations';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); });

// #4775: a Team chat reply read word by word blinked as it ended, as its stored copy rose in from nothing where the live words
// stood. The stored copy is drawn as it stands; a reply no live words stood for still rises in.
const at = () => new Date().toISOString();
const person = (id: number, body: string): ConversationMessage => ({ id, author: 'person', author_name: 'Laila', body, created_at: at() });
const agent = (id: number, body: string): ConversationMessage => ({ id, author: 'agent', author_name: 'Mona', body, created_at: at() });

/** The Team chat's page over a live read the test writes and a session the test holds. */
async function open(first: ConversationMessage[]) {
 let messages = first; let writing = true; let stream!: ReadableStreamDefaultController<Uint8Array>;
 vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  if (url.startsWith('/api/team-chat-live')) return new Response(new ReadableStream<Uint8Array>({ start: controller => { stream = controller; } }));
  if (url.startsWith('/api/team-chat')) return Response.json({ messages, writing, failedMessage: null, more: false, runEnd: null, nextOffset: messages.length });
  if (url.startsWith('/api/whiteboards/')) return Response.json({ board: { title: 'Week 2 map', shared: true } });
  if (url.startsWith('/api/agent-questions?')) return Response.json({ questions: [{ id: 7, version: 1, agent: { id: 'ag-1', name: 'Mona' }, question: 'Which week first?', facts: [], answers: ['One', 'Two'], pick: 'One', reason: 'it is next.', asked_at: at(), state: 'open', mine: true, person: 'Laila' }] });
  return Response.json({});
 }));
 const screen = await render(<div className="gw"><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
  <TeamChat slug="pq-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" writer writing more={false} nextOffset={first.length}
   record={{ conversation: { id: 'ag-1', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }, messages: first, usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider></div>);
 await vi.waitUntil(() => !!stream);
 // Every reply that rose in at any moment, not only as the page ends up: the older one's class could come back later.
 const rose = new Set<string>();
 const note = () => { for (const turn of screen.container.querySelectorAll('.turn--agent.msg-in')) rose.add(turn.querySelector('.bubble')?.textContent ?? ''); };
 const watch = new MutationObserver(note); watch.observe(screen.container, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
 return {
  screen, rose: () => { note(); return [...rose]; },
  // Lines sent together come in one chunk, as a busy server sends a Turn's end with the next Turn's first lines.
  live: (...sent: unknown[]) => stream.enqueue(new TextEncoder().encode(sent.map(line => `${JSON.stringify(line)}\n`).join(''))),
  holds: (next: ConversationMessage[], stillWriting = false) => { messages = next; writing = stillWriting; },
  liveTurn: () => screen.container.querySelector('li[data-live]'),
 };
}

test('a reply read word by word is drawn as it stands when its Turn ends, and stays still as the next one lands', async () => {
 const asked = [person(1, 'Plan the launch')];
 const chat = await open(asked);
 chat.live({ run: 'a', steps: [], now: null }, { delta: 'Here is ' }, { delta: 'the plan' });
 await expect.poll(() => chat.liveTurn()?.textContent).toContain('Here is the plan');
 // The Turn queued behind it begins on the same chunk as its end.
 const first = [...asked, agent(2, 'Here is the plan'), person(3, 'And the budget')];
 chat.holds(first, true);
 chat.live({ end: 'ended', run: 'a' }, { run: 'b', steps: [], now: null }, { delta: 'The budget is split' });
 await expect.poll(() => chat.liveTurn()?.textContent).toContain('The budget is split');
 await expect.element(chat.screen.getByText('Here is the plan')).toBeVisible();
 expect(chat.rose(), 'the first reply took its live words\' place').toEqual([]);
 chat.holds([...first, agent(4, 'The budget is split')]);
 chat.live({ end: 'ended', run: 'b' });
 await expect.poll(chat.liveTurn).toBeNull();
 await expect.element(chat.screen.getByText('The budget is split')).toBeVisible();
 expect(chat.rose(), 'nor does either rise once the second landed').toEqual([]);
});

test('a reply no live words stood for rises in as it lands', async () => {
 const asked = [person(1, 'Plan the launch')];
 const chat = await open(asked);
 // The Turn is followed, but not a word of its reply was read before its end.
 chat.live({ run: 'a', steps: [], now: null });
 await expect.poll(chat.liveTurn).not.toBeNull();
 chat.holds([...asked, agent(2, 'Here is the plan')]);
 chat.live({ end: 'ended', run: 'a' });
 await expect.element(chat.screen.getByText('Here is the plan')).toBeVisible();
 expect(chat.rose()).toEqual(['Here is the plan']);
});

test('a Routine\'s result stored just after a reply read word by word rises in, and the reply stays still', async () => {
 const asked = [person(1, 'Plan the launch')];
 const chat = await open(asked);
 chat.live({ run: 'a', steps: [], now: null }, { delta: 'Here is the plan' });
 await expect.poll(() => chat.liveTurn()?.textContent).toContain('Here is the plan');
 chat.holds([...asked, agent(2, 'Here is the plan'), { ...agent(3, 'Two new leads today'), kind: 'routine' }]);
 chat.live({ end: 'ended', run: 'a' });
 await expect.element(chat.screen.getByText('Two new leads today')).toBeVisible();
 expect(chat.rose()).toEqual(['Two new leads today']);
});

// #5124: the stored reply was drawn as new elements where the live turn stood, so a press that went down on a button of it
// before the reply was stored and came up after found its element gone, and the browser sent no click.
const plan = 'Here it is.\n```html title="plan.html"\n<!doctype html><title>Week 2 plan</title><h1>Monday</h1>\n```';
test('the stored reply keeps the elements of the live turn it takes the place of, its cards, its opened Step and its words', async () => {
 const asked = [person(1, 'Plan the week')];
 const chat = await open(asked);
 const step = { tool: 'web_search', preview: 'week 2', state: 'done' as const, whiteboard: 'b-1', question: 7 };
 chat.live({ run: 'a', steps: [{ ...step, call: 'c-1' }], now: null }, { detail: { call: 'c-1', fields: [{ name: 'query', text: 'the week, day by day' }], links: [] } }, { delta: plan });
 const button = () => chat.screen.container.querySelector<HTMLElement>('.turn--agent .tcard__btn');
 await expect.poll(button).not.toBeNull();
 await chat.screen.getByRole('button', { name: 'Searched the web' }).click();
 await expect.poll(() => chat.screen.container.querySelector('.step__open')).not.toBeNull();
 chat.screen.container.querySelector<HTMLElement>('.step__open')!.click();
 await expect.element(chat.screen.getByText('the week, day by day')).toBeVisible();
 await expect.element(chat.screen.getByText('Which week first?')).toBeVisible();
 const held = ['.turn--agent', '.bubble--agent', '.tcard', '.tcard iframe', '.tcard__btn', '[data-card=whiteboard]', '[data-card=whiteboard] .tcard__btn', '.qleft', '.qleft__in', '.steps__toggle', '.step__open', '.sdet'].map(at => [at, chat.screen.container.querySelector(at)] as const);
 // A Turn queued behind it begins on the same chunk as its end.
 const more = [...asked, { ...agent(2, plan), steps: { list: [step], seconds: 4 } }, person(3, 'And the budget')];
 chat.holds(more, true);
 chat.live({ end: 'ended', run: 'a' }, { run: 'b', steps: [], now: null }, { delta: 'It is split' });
 await expect.poll(() => chat.liveTurn()?.textContent).toContain('It is split');
 expect(chat.screen.container.querySelectorAll('.turn--agent').length).toBe(2);
 for (const [at, element] of held) { expect(element, at).not.toBeNull(); expect(chat.screen.container.querySelector(at), at).toBe(element); }
 expect(chat.screen.container.querySelector('.sdet')?.textContent, 'the opened Step still shows what it was').toContain('the week, day by day');
 // The next Turn's live turn is another element, and the stored reply keeps its own as that one lands too.
 const first = held[0][1];
 const second = chat.liveTurn();
 expect(second).not.toBe(first);
 chat.holds([...more, agent(4, 'It is split')]);
 chat.live({ end: 'ended', run: 'b' });
 await expect.poll(chat.liveTurn).toBeNull();
 expect([...chat.screen.container.querySelectorAll('.turn--agent')]).toEqual([first, second]);
});

// #5124: the thread moves as a reply is stored, so a button can slide from under a pointer that stays still.
test('a press on a button the thread slid from under the pointer is done once, and one dragged away or cancelled is not', async () => {
 const chat = await open([person(1, 'Plan the week')]);
 chat.live({ run: 'a', steps: [], now: null }, { delta: plan });
 const button = () => chat.screen.container.querySelector<HTMLElement>('.tcard__btn')!;
 await expect.poll(button).not.toBeNull();
 const pressed = vi.fn(); button().addEventListener('click', pressed);
 const turns = chat.screen.container.querySelector<HTMLElement>('.turns')!;
 const press = (slide: number, drag: number, end = 'pointerup', keys = {}) => {
  turns.style.translate = '0 0';
  const box = button().getBoundingClientRect(); const at = { bubbles: true, pointerId: 1, button: 0, ...keys, clientX: box.x + 5, clientY: box.y + 5 };
  button().dispatchEvent(new PointerEvent('pointerdown', at));
  turns.style.translate = `0 ${slide}px`;
  document.body.dispatchEvent(new PointerEvent(end, { ...at, clientX: at.clientX + drag }));
  return pressed.mock.calls.length;
 };
 expect(press(0, 0), 'the browser clicks a button that stayed').toBe(0);
 expect(press(2, 0), 'and one still under the pointer').toBe(0);
 expect(press(60, 200), 'a press dragged away').toBe(0);
 expect(press(60, 0, 'pointercancel'), 'a press the browser cancelled').toBe(0);
 expect(press(60, 0, 'pointerup', { ctrlKey: true }), 'a press with a key held').toBe(0);
 expect(press(60, 0)).toBe(1);
 expect(press(0, 0), 'nothing is left of the press before').toBe(1);
});

// A reply that lands moves the messages over it, so another one can come under a finger already down on the first.
test('on a phone a tap on a message opens that message\'s row when the thread slides under the finger, and never the row of the one that came in its place', async () => {
 await page.viewport(390, 844);
 onTestFinished(() => page.viewport(414, 896));
 const chat = await open([person(1, 'Plan the week'), agent(2, 'Here is the week'), person(3, 'And the budget'), agent(4, 'It is split'), person(5, 'Thanks'), agent(6, 'Any time')]);
 const turns = chat.screen.container.querySelector<HTMLElement>('.turns')!;
 const messages = [...turns.querySelectorAll<HTMLElement>(':scope > li.msg')];
 const opened = () => messages.flatMap((message, at) => message.classList.contains('is-on') ? [at] : []);
 const tap = async (on: Element, slide: number, when = 'pointerdown', at?: { x: number, y: number }) => {
  turns.style.translate = '0 0';
  const box = on.getBoundingClientRect(); const point = at ?? { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  // On the window, so once the page has heard the press.
  window.addEventListener(when, () => { turns.style.translate = `0 ${slide}px`; }, { once: true });
  const clicked = vi.fn(); window.addEventListener('pointerup', clicked, { once: true });
  await cdp().send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await cdp().send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await vi.waitUntil(() => clicked.mock.calls.length);
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
 };
 const over = (from: number, to: number) => { const [a, b] = [from, to].map(at => messages[at].querySelector('.bubble')!.getBoundingClientRect()); return a.y + a.height / 2 - b.y - b.height / 2; };
 const reply = messages[1].querySelector('.bubble')!;
 await tap(reply, 0);
 expect(opened(), 'a message that stayed').toEqual([1]);
 await tap(reply, 0);
 expect(opened(), 'a second tap shuts it').toEqual([]);
 await tap(reply, over(1, 3));
 expect(opened(), 'the thread slid, and the next reply is under the finger').toEqual([1]);
 await tap(messages[3].querySelector('.bubble')!, 0);
 expect(opened(), 'nothing is left of the tap before').toEqual([3]);
 await tap(messages[2].querySelector('.bubble')!, over(2, 1));
 expect(opened(), 'a person\'s own message, slid the other way').toEqual([2]);
 // #5347: the finger is up, and the browser has not made its click yet.
 await tap(reply, over(1, 3), 'touchend');
 expect(opened(), 'the thread slid between the finger\'s lift and its click').toEqual([1]);
 await tap(messages[3].querySelector('.bubble')!, 0);
 expect(opened(), 'nor is anything left of that tap').toEqual([3]);
 // A button of the very message comes under the finger, which touched its words.
 const copy = messages[5].querySelector<HTMLElement>('.msg-acts button')!, copied = vi.fn(); copy.addEventListener('click', copied);
 const last = messages[5].querySelector('.bubble')!, [words, button] = [last, copy].map(one => one.getBoundingClientRect());
 const from = { x: button.x + button.width / 2, y: words.y + 2 };
 expect(copy.contains(document.elementFromPoint(from.x, from.y))).toBe(false);
 await tap(last, from.y - button.y - button.height / 2, 'touchend', from);
 expect(copied, 'nor is a button of the message pressed').not.toHaveBeenCalled();
 expect(opened()).toEqual([5]);
});

// #5134: the page's own read of the session can hold the stored reply before its live turn's end is read.
for (const queued of [false, true]) test(`a reply the page's own read holds before its live turn ends is on the page once, on the same elements${queued ? ', with a Member\'s next message stored after it' : ', with a Routine\'s result stored after it'}`, async () => {
 const asked = [person(1, 'Plan the week')];
 const chat = await open(asked);
 chat.live({ run: 'a', steps: [], now: null, began: Date.parse(asked[0].created_at) }, { delta: plan });
 const buttons = () => [...chat.screen.container.querySelectorAll('.turn--agent .tcard__btn')];
 await expect.poll(() => buttons().length).toBe(1);
 const held = buttons();
 let most = 0;
 const watch = new MutationObserver(() => { most = Math.max(most, buttons().length); });
 watch.observe(chat.screen.container, { subtree: true, childList: true });
 // Stored as its own Turn begins, once this one's reply is.
 const next = { ...person(3, 'And the budget'), created_at: new Date(Date.now() + 60_000).toISOString() };
 const stored = [...asked, agent(2, plan), queued ? next : { ...agent(3, 'Two new leads today'), kind: 'routine' as const }];
 chat.holds(stored, true);
 document.dispatchEvent(new Event('visibilitychange'));
 // What was stored after the reply is drawn at once, so the read is on the page.
 await expect.element(chat.screen.getByText(queued ? 'And the budget' : 'Two new leads today')).toBeVisible();
 expect(buttons(), 'while its live turn is drawn').toEqual(held);
 expect(buttons()[0]).toBe(held[0]);
 chat.holds(stored, queued);
 chat.live({ end: 'ended', run: 'a' });
 await expect.poll(chat.liveTurn).toBeNull();
 expect(buttons(), 'once it ended').toEqual(held);
 expect(buttons()[0], 'and the very same button').toBe(held[0]);
 watch.disconnect();
 expect(most, 'the reply was never drawn twice').toBeLessThan(2);
});
