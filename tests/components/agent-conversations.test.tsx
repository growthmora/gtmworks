import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { AgentConversations } from '@/app/agent-conversations';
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

// #4134: opened on a chat just started, the first read lands before the Engine made its session: the section keeps asking,
// and never says the Agent has no conversation while one is starting.
test('a chat still starting shows in the Agent Activity Conversations once its session is made', async () => {
 let reads = 0;
 vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  const address = String(url);
  if (address.includes('part=agentConversations')) {
   if (address.includes('kept=1')) return Response.json({ kept: false });
   reads++;
   return Response.json({ data: reads === 1 ? { state: 'found', conversations: [], starting: true } : { state: 'found', conversations: [{ id: 'cv-2', title: 'A new chat' }], starting: false }, readAt: reads });
  }
  return new Response('{}', { status: 404 });
 }));
 const screen = await render(<div className="gw"><div className="ag-panel"><AgentConversations company="co-1" agent="ag-2" agentName="Lead" slug="rs-learning" writer asked={1}/></div></div>);
 await expect.poll(() => reads).toBe(1);
 await expect.element(screen.getByText('Lead has no conversation yet.')).not.toBeInTheDocument();
 await expect.poll(() => screen.container.querySelector('[data-conversation="cv-2"]') !== null, { timeout: 8000 }).toBe(true);
 expect(reads).toBe(2);
});

test('a chat still starting whose next read fails says the Conversations could not be read, not loading for ever', async () => {
 let reads = 0;
 vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  const address = String(url);
  if (address.includes('part=agentConversations') && !address.includes('kept=1') && ++reads === 1) return Response.json({ data: { state: 'found', conversations: [], starting: true }, readAt: 1 });
  return address.includes('kept=1') ? Response.json({ kept: false }) : new Response('{}', { status: 502 });
 }));
 const screen = await render(<div className="gw"><div className="ag-panel"><AgentConversations company="co-1" agent="ag-3" agentName="Lead" slug="rs-learning" writer asked={1}/></div></div>);
 await expect.poll(() => reads, { timeout: 8000 }).toBe(2);
 await expect.poll(() => screen.container.querySelector('.panel-empty')?.textContent ?? '').toBe("The Agent’s conversations can’t be read right now.");
});
