import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ChatChoice } from '@/app/conversation/chat-choice';
import { openChoice, tellMoved } from '@/lib/chat-choice';
import '@/app/tokens.css';
import '@/app/shell.css';

// The control of one Conversation's model and thinking level (#5604): what it asks for and when, and what it says. The route is
// stubbed as app/api/conversation-options answers it; the picks on the Engine are tests/conversation-choice.test.mjs's.
const every = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
const agent = { model: 'gpt-5.5', provider: 'openai-codex', effort: 'low' };
const models = [{ provider: 'openai-codex', providerName: 'ChatGPT', model: 'gpt-5.5', levels: every }, { provider: 'openai-codex', providerName: 'ChatGPT', model: 'plain', levels: [] }, { provider: 'openrouter', providerName: 'OpenRouter', model: 'maker/narrow', levels: ['low', 'high'] }];
afterEach(() => { vi.unstubAllGlobals(); });
/** The route, on what the session holds now; `answer` stands in for the next change's. */
function route(holds: object | null = agent) {
 const at = { holds, moved: undefined as object | undefined, reads: [] as string[], posts: [] as { key: string, value?: string }[], answer: undefined as Response | undefined };
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  if (init?.method === 'POST') { const { key, value } = JSON.parse(String(init.body)); at.posts.push({ key, ...(value !== undefined ? { value } : {}) }); return at.answer ?? Response.json({ state: 'saved', choice: at.holds }); }
  const asked = new URL(url, 'http://app.test').searchParams; at.reads.push(asked.get('models') === '1' ? 'models' : 'choice');
  return Response.json(at.holds ? { state: 'found', ...(at.moved ? { moved: at.moved } : {}), choice: { ...at.holds, ...(asked.has('models') ? { agent } : {}) }, ...(asked.has('models') ? { models } : {}) } : { state: 'notOpen' });
 }));
 return at;
}
const draw = (props: Partial<{ running: boolean, held: boolean }> = {}) => <div className="gw" style={{ paddingTop: 480 }}><div className="chat"><div className="composer-foot"><ChatChoice company="co" conversation="cv" running={false} held={false} {...props}/></div></div></div>;

test('it is read once as the Conversation opens, and the models each time its menu opens, which holds them by Provider with the levels each takes', async () => {
 const at = route(); const screen = await render(draw());
 const button = screen.getByRole('button', { name: 'Model and thinking level: gpt-5.5 · Low' });
 await expect.element(button).toBeVisible();
 await screen.rerender(draw({ running: true })); await screen.rerender(draw());
 expect(at.reads).toEqual(['choice']);
 await button.click();
 await expect.element(screen.getByRole('menuitemradio', { name: 'gpt-5.5' })).toHaveFocus();
 expect(at.reads).toEqual(['choice', 'models']);
 expect([...document.querySelectorAll('.chat-choice__models [role=group]')].map(group => [group.getAttribute('aria-label'), group.querySelectorAll('button').length])).toEqual([['ChatGPT', 2], ['OpenRouter', 1]]);
 expect(document.querySelectorAll('.chat-choice__chip')).toHaveLength(8);
 // A model by its own name (#2700); the pick names it whole, and its Provider.
 at.holds = { model: 'maker/narrow', provider: 'openrouter', effort: 'low', levels: ['low', 'high'] };
 await screen.getByRole('menuitemradio', { name: 'narrow' }).click();
 expect(at.posts).toEqual([{ key: 'model', value: 'openrouter/maker/narrow' }]);
 await screen.getByRole('button', { name: 'Model and thinking level: narrow · Low' }).click();
 await expect.poll(() => [...document.querySelectorAll('.chat-choice__chip')].map(chip => chip.textContent)).toEqual(['Low', 'High']);
 at.holds = agent;
 await screen.getByRole('menuitem', { name: /^Use the Agent’s default/ }).click();
 expect(at.posts.at(-1)).toEqual({ key: 'default' });
 await expect.element(button).toBeVisible();
});

test('a model without reasoning draws no thinking level, on the button and in the menu', async () => {
 route({ model: 'plain', provider: 'openai-codex', effort: 'low', levels: [] }); const screen = await render(draw());
 const button = screen.getByRole('button', { name: 'Model and thinking level: plain', exact: true });
 await button.click();
 await expect.element(screen.getByRole('menuitemradio', { name: 'plain' })).toBeVisible();
 expect(document.querySelectorAll('.chat-choice__levels')).toHaveLength(0);
});

test('a Conversation set to no thinking names no level until a list says its model thinks', async () => {
 const at = route({ model: 'gpt-5.5', provider: 'openai-codex', effort: 'none' }); const screen = await render(draw());
 await screen.getByRole('button', { name: 'Model and thinking level: gpt-5.5', exact: true }).click();
 await expect.element(screen.getByRole('button', { name: 'Model and thinking level: gpt-5.5 · None' })).toBeVisible();
 expect(at.reads).toEqual(['choice', 'models']);
});

test('the line it stands on keeps its height while it is read, once it is named, and where it is not drawn', async () => {
 let answer: (response: Response) => void = () => {}; vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { answer = resolve; })));
 const screen = await render(draw()); const height = () => document.querySelector('.composer-foot')!.getBoundingClientRect().height;
 await expect.element(screen.getByRole('button', { name: 'Model and thinking level' })).toBeVisible(); const reading = height();
 await expect.poll(() => vi.mocked(fetch).mock.calls.length).toBe(1);
 answer(Response.json({ state: 'found', choice: agent }));
 await expect.element(screen.getByRole('button', { name: /: gpt-5.5/ })).toBeVisible(); expect(height()).toBe(reading);
 await screen.unmount(); route(null); await render(draw());
 await expect.poll(() => document.querySelector('.chat-choice')).toBeNull(); expect(height()).toBe(reading);
});

test('a move told before the control is drawn is named once it is', async () => {
 tellMoved('cv', { from: 'early', to: 'gpt-5.5' }); route(); const screen = await render(draw());
 await expect.element(screen.getByRole('status')).toHaveTextContent('early is no longer offered. This conversation now runs on gpt-5.5, its Agent’s model.');
});

test('while a Turn runs it names what it runs on and opens nothing, and an open menu closes as one begins', async () => {
 const at = route(); const screen = await render(draw({ running: true }));
 const button = screen.getByRole('button', { name: /^Model and thinking level: gpt-5.5/ });
 await expect.element(button).toHaveAttribute('aria-disabled', 'true');
 await button.click({ force: true });
 await expect.element(screen.getByRole('status')).toHaveTextContent('The model and the thinking level can change once the reply ends.');
 expect([document.querySelector('.menu'), at.reads]).toEqual([null, ['choice']]);
 await screen.rerender(draw()); await expect.poll(() => document.querySelector('.chat-choice__said')).toBeNull();
 await button.click(); await expect.element(screen.getByRole('menu')).toBeVisible();
 await screen.rerender(draw({ running: true })); await expect.poll(() => document.querySelector('.menu')).toBeNull();
 await screen.rerender(draw()); expect(document.querySelector('.menu')).toBeNull();
});

test('a change refused keeps the old value and says why, and one whose answer was lost shows what the session holds', async () => {
 const at = route(); const screen = await render(draw());
 at.answer = Response.json({ error: 'chatOptionRefused', why: 'No credentials.' }, { status: 422 });
 await screen.getByRole('button', { name: /^Model and/ }).click(); await screen.getByRole('menuitemradio', { name: 'High', exact: true }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('The Engine refused the change. No credentials.');
 await expect.element(screen.getByRole('button', { name: 'Model and thinking level: gpt-5.5 · Low' })).toBeVisible();
 at.answer = Response.json({ error: 'chatOptionFailed' }, { status: 502 }); at.holds = { ...agent, effort: 'high' };
 await screen.getByRole('button', { name: /^Model and/ }).click(); await screen.getByRole('menuitemradio', { name: 'High', exact: true }).click();
 await expect.element(screen.getByRole('button', { name: 'Model and thinking level: gpt-5.5 · High' })).toBeVisible();
});

test('a send that moved the Conversation, and a reply that went on by itself after its limit, name both models in one line', async () => {
 const at = route({ ...agent, model: 'maker/gone' }); const screen = await render(draw());
 await expect.element(screen.getByRole('button', { name: /: gone/ })).toBeVisible();
 at.holds = agent; tellMoved('cv', { from: 'maker/gone', to: 'gpt-5.5' });
 await expect.element(screen.getByRole('status')).toHaveTextContent('gone is no longer offered. This conversation now runs on gpt-5.5, its Agent’s model.');
 await expect.element(screen.getByRole('button', { name: /: gpt-5.5/ })).toBeVisible();
 await screen.rerender(draw({ held: true })); at.holds = { ...agent, model: 'later' }; at.moved = { from: 'gpt-5.5', to: 'later' }; await screen.rerender(draw({ held: false }));
 await expect.element(screen.getByRole('status')).toHaveTextContent('gpt-5.5 is no longer offered. This conversation now runs on later, its Agent’s model.');
});

test('a typed command opens it where it is drawn; a Conversation with no session draws none', async () => {
 route(); const screen = await render(draw());
 await expect.element(screen.getByRole('button', { name: /: gpt-5.5/ })).toBeVisible();
 expect([openChoice('cv'), openChoice('another')]).toEqual([true, false]);
 await expect.element(screen.getByRole('menuitemradio', { name: 'gpt-5.5' })).toHaveFocus();
 await screen.unmount(); expect(openChoice('cv')).toBe(false);
 route(null); await render(draw());
 await expect.poll(() => document.querySelector('.chat-choice')).toBeNull();
});
