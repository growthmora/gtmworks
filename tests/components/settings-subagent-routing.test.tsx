import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { SubagentRouting } from '@/app/settings-subagent-routing';
import { fakeClock, nextTask, untilDrawn } from './fake-clock';

// #5060: Settings › Providers' "Send sub-tasks to" row stayed on "—" for good when its read was never answered (a phone
// changed network, a computer slept), or when its answer stopped before its body ended.
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const company = '10000000-0000-0000-0000-000000000001';
const found = { configured: 'default', blockedReason: null, backends: [{ name: 'default', label: 'Default backend', description: '', available: true, reason: '' }] };
const value = () => document.querySelector('#md-routing-value')?.textContent;

for (const [how, held] of [['is never answered', 'head'], ['stops before its answer\'s body ends', 'body']] as const) {
 test(`the sub-agent routing row whose read ${how} says it could not be read, and its late answer changes nothing`, async () => {
  fakeClock();
  let asked: AbortSignal | null | undefined;
  let answerLate = () => {};
  vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
   asked = init?.signal;
   if (held === 'head') return new Promise<Response>(resolve => { answerLate = () => resolve(new Response(JSON.stringify(found))); });
   return Promise.resolve({ ok: true, status: 200, json: () => new Promise(resolve => { answerLate = () => resolve(found); }) } as unknown as Response);
  });
  await render(<SubagentRouting company={company}/>);
  await untilDrawn(() => !!asked, 'the read');
  // A slow Engine's answer is still waited for.
  await vi.advanceTimersByTimeAsync(55_000);
  expect(asked?.aborted).toBe(false);
  expect(value()).toBe('—');
  await vi.advanceTimersByTimeAsync(5000);
  await untilDrawn(() => value() === 'Couldn’t read sub-agent routing.', 'the read that failed');
  expect(asked?.aborted).toBe(true);
  answerLate();
  for (let task = 0; task < 5; task++) await nextTask();
  expect(value()).toBe('Couldn’t read sub-agent routing.');
 });
}

test('the sub-agent routing row whose read is answered slowly, inside its limit, names the backend in use', async () => {
 fakeClock();
 let answer: (() => void) | undefined;
 vi.stubGlobal('fetch', () => new Promise<Response>(resolve => { answer = () => resolve(new Response(JSON.stringify(found))); }));
 await render(<SubagentRouting company={company}/>);
 await untilDrawn(() => !!answer, 'the read');
 await vi.advanceTimersByTimeAsync(55_000);
 answer?.();
 await untilDrawn(() => value() === 'Default backend', 'the backend in use');
 await vi.advanceTimersByTimeAsync(10_000);
 expect(value()).toBe('Default backend');
});
