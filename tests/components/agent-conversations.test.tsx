import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { AgentConversations } from '@/app/agent-conversations';
import { ChatView } from '@/app/conversation/chat-view';
import '@/app/tokens.css';
import '@/app/shell.css';
import { readsApart } from './reads-apart';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); });

// #4042: the Agent's Activity Conversations section shows each of the reader's chats with its context gauge and own
// options, read from its Engine session alone; a change goes through the route for that Conversation.
test('the Agent Activity Conversations lists a chat with its gauge and changes its options on its session alone', async () => {
 const posted: unknown[] = []; let fast = false;
 const answer = () => ({ state: 'found', options: { model: 'gpt-5.5', provider: 'openai-codex', fast, showReasoning: false }, usage: { input: 1200, output: 12, context: { used: 1200, max: 200000, percent: 1 } }, models: [{ provider: 'openai-codex', providerName: 'openai-codex', model: 'gpt-5.5' }] });
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  const address = String(url);
  if (address.includes('part=agentConversations')) {
   if (address.includes('kept=1')) return Response.json({ kept: false });
   return Response.json({ data: { state: 'found', conversations: [{ id: 'cv-1', title: 'Plan the launch' }] }, readAt: 1 });
  }
  if (address.startsWith('/api/conversation-options?')) return Response.json(answer());
  if (address === '/api/conversation-options' && init?.method === 'POST') {
   const body = JSON.parse(String(init.body)) as { key: string; value: unknown };
   posted.push(JSON.parse(String(init.body)));
   if (body.key === 'fast') fast = body.value === true;
   return Response.json({ state: 'saved', options: answer().options });
  }
  return new Response('{}', { status: 404 });
 }));
 const screen = await render(<div className="gw"><div className="ag-panel"><AgentConversations company="co-1" agent="ag-1" agentName="Lead" slug="rs-learning" writer asked={1}/></div></div>);
 await expect.poll(() => screen.container.querySelector('[data-conversation="cv-1"]') !== null).toBe(true);
 const row = screen.container.querySelector('[data-conversation="cv-1"]');
 expect(screen.container.querySelector('[role="status"]')?.contains(row!)).toBe(false);
 expect(row!.querySelector('a')?.getAttribute('href')).toBe('/c/rs-learning/conversations/cv-1');
 expect(row!.textContent).toContain('Plan the launch');
 await expect.element(screen.getByText('1.2k of 200k tokens · 1%')).toBeVisible();
 expect(row!.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('1');
 const toggle = screen.getByRole('button', { name: 'This chat’s options' });
 await expect.element(toggle).toHaveAttribute('aria-expanded', 'false');
 await toggle.click();
 const options = screen.getByRole('region', { name: 'This chat’s options' });
 await expect.element(options).toBeVisible();
 const fastSwitch = options.getByRole('switch', { name: 'Fast mode' });
 await expect.element(fastSwitch).toHaveAttribute('aria-checked', 'false');
 await fastSwitch.click();
 await expect.element(fastSwitch).toHaveAttribute('aria-checked', 'true');
 expect(posted).toEqual([{ company: 'co-1', conversation: 'cv-1', key: 'fast', value: true }]);
 await expect.element(options.getByRole('button', { name: 'Plan first' })).toBeVisible();
});

// Each chat's gauge resumes its session on the Engine, so a list of every chat is read as it is looked at: read all at once,
// beside every chat opened, 58 chats held the Engine for 12 s.
test('a long list reads the gauges on the screen, one at a time, and the models only of the options opened', async () => {
 const asked: string[] = []; const waiting: (() => void)[] = []; let open = 0, most = 0;
 vi.stubGlobal('fetch', readsApart(vi.fn(async (url: string) => {
  const address = String(url);
  if (address.includes('kept=1')) return Response.json({ kept: false });
  if (address.includes('part=agentConversations')) return Response.json({ data: { state: 'found', conversations: Array.from({ length: 40 }, (_, at) => ({ id: `long-${at}`, title: `Chat ${at}` })) }, readAt: 1 });
  if (!address.startsWith('/api/conversation-options?')) return new Response('{}', { status: 404 });
  asked.push(address.slice(address.indexOf('conversation=') + 13)); open++; most = Math.max(most, open);
  if (!address.includes('models=1')) await new Promise<void>(resolve => { waiting.push(resolve); });
  open--;
  return Response.json({ state: 'found', options: { model: 'gpt-5.5', provider: 'openai-codex', fast: false, showReasoning: false }, usage: { context: { used: 10, max: 100, percent: 10 } }, models: address.includes('models=1') ? [{ provider: 'openai-codex', providerName: 'ChatGPT', model: 'gpt-5.5-codex-max' }] : [] });
 })));
 const screen = await render(<div className="gw"><div className="ag-panel" style={{ blockSize: 300, overflowY: 'auto' }}><AgentConversations company="co-1" agent="ag-long" agentName="Lead" slug="rs-learning" writer asked={1}/></div></div>);
 await expect.poll(() => asked).toEqual(['long-0']);
 // Every read on the screen is let go in turn; the rows past it are never asked for.
 const box = screen.container.querySelector('.ag-panel')!.getBoundingClientRect();
 const unread = () => [...screen.container.querySelectorAll('[data-conversation]')].filter(row => { const at = row.getBoundingClientRect(); return at.top < box.bottom && at.bottom > box.top && !row.querySelector('button'); }).length;
 await expect.poll(() => { waiting.shift()?.(); return unread(); }).toBe(0);
 expect(most, 'one at a time').toBe(1);
 expect(asked.length).toBeGreaterThan(1);
 expect(asked.length, 'only what is on the screen').toBeLessThan(12);
 expect(asked.some(one => one.includes('models=1')), 'no model list until options are opened').toBe(false);
 // A row scrolled to is read then.
 screen.container.querySelector('[data-conversation="long-39"]')!.scrollIntoView();
 await expect.poll(() => { waiting.shift()?.(); return asked.includes('long-39'); }).toBe(true);
 await expect.poll(() => { waiting.shift()?.(); return screen.container.querySelector('[data-conversation="long-39"] button') !== null; }).toBe(true);
 screen.container.querySelector<HTMLButtonElement>('[data-conversation="long-39"] button')!.click();
 await expect.poll(() => asked.at(-1)).toBe('long-39&models=1');
 await expect.element(screen.getByRole('option', { name: 'gpt-5.5-codex-max · ChatGPT' })).toBeInTheDocument();
});

// #4149: its loading and unread words share one status region, so a screen reader hears the change; the list is outside it.
test('the Agent Activity Conversations announces loading then unread in one status region', async () => {
 let answer!: (response: Response) => void;
 const pending = new Promise<Response>(resolve => { answer = resolve; });
 vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  if (String(url).includes('part=agentConversations')) {
   if (String(url).includes('kept=1')) return Response.json({ kept: false });
   return pending;
  }
  return new Response('{}', { status: 404 });
 }));
 const screen = await render(<div className="gw"><div className="ag-panel"><AgentConversations company="co-1" agent="ag-status" agentName="Lead" slug="rs-learning" writer asked={1}/></div></div>);
 const status = screen.container.querySelector('[role="status"]');
 await expect.poll(() => status?.textContent).toBe('Loading conversations');
 expect(status!.querySelector('ul, [data-conversation]')).toBeNull();
 answer(new Response('{}', { status: 500 }));
 await expect.poll(() => status?.textContent).toBe('The Agent’s conversations can’t be read right now.');
 expect(screen.container.querySelector('[role="status"]')).toBe(status);
 expect(status!.querySelector('ul, [data-conversation]')).toBeNull();
});

// #4134: beside the reader's own chat, whose first message is in the thread (a `row`) and whose session no list holds yet.
const besideNewChat = async (agent: string, later: () => Response) => {
 let reads = 0;
 vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  const address = String(url);
  if (!address.includes('part=agentConversations')) return new Response('{}', { status: 404 });
  if (address.includes('kept=1')) return Response.json({ kept: false });
  return ++reads <= 2 ? Response.json({ data: { state: 'found', conversations: [] }, readAt: reads }) : later();
 }));
 const view = { live: { get: () => ({ record: { messages: [{ row: 1 }] } }), subscribe: () => () => {} } } as unknown as ComponentProps<typeof ChatView.Provider>['value'];
 const { container } = await render(<ChatView.Provider value={view}><div className="gw"><div className="ag-panel"><AgentConversations company="co-1" agent={agent} agentName="Lead" slug="rs-learning" writer asked={1} ownChat="cv-1"/></div></div></ChatView.Provider>);
 // The list was read with the page and again after the message, and holds nothing yet: it is loading, not empty.
 await expect.poll(() => reads).toBe(2);
 await expect.poll(() => container.querySelector('.agent-convos .sk') !== null).toBe(true);
 expect(container.textContent).not.toContain('Lead has no conversation yet.');
 return container;
};
test('a first chat not listed yet is loading in the Agent Activity Conversations, then shown', async () => {
 const container = await besideNewChat('ag-2', () => Response.json({ data: { state: 'found', conversations: [{ id: 'cv-1', title: 'A new chat' }] }, readAt: 3 }));
 await expect.poll(() => container.querySelector('[data-conversation="cv-1"]') !== null, { timeout: 8000 }).toBe(true);
});
test('a first chat whose next read fails says the Conversations could not be read, not loading for ever', async () => {
 const container = await besideNewChat('ag-3', () => new Response('{}', { status: 502 }));
 await expect.poll(() => container.querySelector('.panel-empty')?.textContent, { timeout: 8000 }).toBe('The Agent’s conversations can’t be read right now.');
});

// #5502: on the Agent's own page no chat is open beside the list, so the list itself says one is still being started.
test('a chat being started elsewhere joins the Agent Activity Conversations once it has started, and nothing is read after', async () => {
 let reads = 0;
 vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  const address = String(url);
  if (!address.includes('part=agentConversations')) return new Response('{}', { status: 404 });
  if (address.includes('kept=1')) return Response.json({ kept: false });
  const started = ++reads > 1;
  return Response.json({ data: { state: 'found', conversations: started ? [{ id: 'cv-new', title: 'First words' }] : [], ...(started ? {} : { starting: true }) }, readAt: reads });
 }));
 const { container } = await render(<div className="gw"><div className="ag-panel"><AgentConversations company="co-1" agent="ag-starting" agentName="Lead" slug="rs-learning" writer asked={1}/></div></div>);
 await expect.poll(() => reads).toBe(1);
 await expect.poll(() => container.querySelector('.agent-convos .sk') !== null).toBe(true);
 expect(container.textContent).not.toContain('Lead has no conversation yet.');
 await expect.poll(() => container.querySelector('[data-conversation="cv-new"]')?.textContent, { timeout: 8000 }).toContain('First words');
 await new Promise(resolve => setTimeout(resolve, 3500));
 expect(reads).toBe(2);
});
