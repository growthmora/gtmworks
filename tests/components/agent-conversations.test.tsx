import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { AgentConversations } from '@/app/agent-conversations';
import { ChatView } from '@/app/conversation/chat-view';
import '@/app/tokens.css';
import '@/app/shell.css';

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
 await expect.element(screen.getByText('1% of its memory of the chat used · 1.2k of 200k tokens in context')).toBeVisible();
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
