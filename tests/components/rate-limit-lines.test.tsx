import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { ConversationTurns } from '@/app/conversation-thread';
import { LimitLine, RetryLine } from '@/app/conversation/notes';
import { LanguageProvider } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { localeFor } from '@/lib/i18n.mjs';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';

// A provider's usage limit (#2520): the Engine's own wait line stands in the working line in place of "Thinking…", a reset
// under a day away shows its time, one a day or more away shows its day and says the allowance ran out (#2854), and a limit a day or more away
// is retried only when the person presses Retry at the reset.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

// Noon of a fixed day, so "today" holds for the hours the cases look ahead, whenever the suite runs.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0)); });
afterEach(() => { vi.useRealTimers(); });
const page = (language: 'en' | 'ar', children: ReactNode) => <LanguageProvider language={language}><div dir={language === 'ar' ? 'rtl' : 'ltr'}><div className="gw"><div className="chat">{children}</div></div></div></LanguageProvider>;
const asked = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'Plan the December campaign', created_at: '2026-06-10T10:14:00Z' };
const working: ConversationRecord = { conversation: { id: 'cv-1', agent_id: 'a-1', agent_name: 'Ads', face: 'c-1' }, messages: [asked], usage: null, pending: true, failed: false, working: null, canStop: true };
const hours = 3600_000;
const dayOf = (at: number, language: 'en' | 'ar') => new Intl.DateTimeFormat(localeFor(language), { weekday: 'long', day: 'numeric', month: 'short' }).format(at);
const note = (outcome: string) => document.querySelector(`.note[data-outcome="${outcome}"]`);

test.each(['en', 'ar'] as const)('in the %s interface, the working line says the Engine\'s wait in place of "Thinking", and goes back once it ends', async language => {
 const wait = 'rate limited — resets in ~3d 6h, retrying in 600s (attempt 1/3)';
 const chat = (said: string) => page(language, <ConversationTurns slug="rs-learning" company="co-1" record={working} writer asked={() => {}} live={{ view: null, reply: '', working: true, wait: said }}/>);
 const screen = await render(chat(wait));
 await expect.poll(() => document.querySelector('.activity')?.textContent).toContain(wait);
 expect(document.querySelector('.activity')?.textContent, 'no "Thinking" over a wait').not.toMatch(/Thinking|بيفكر/);
 expect(document.querySelector('.activity__wait')?.getAttribute('dir')).toBe('auto');
 await screen.rerender(chat(''));
 await expect.poll(() => document.querySelector('.activity')?.textContent).not.toContain(wait);
 expect(document.querySelector('.activity__wait')).toBeNull();
});

// #3194: the chat's Run waiting in the Engine's retry reports so to every live face of its Agent on the page, which then
// says the limit, not "Thinking", and thinks again once the wait ends.
test('a Turn in the Engine\'s usage-limit retry sets the Agent\'s live faces waiting on the limit, not thinking', async () => {
 const wait = 'rate limited — resets in ~18h 54m, retrying in 600s (attempt 1/3)';
 const chat = (said: string) => page('en', <><AgentFace agent="a-1" size={56} state="working" dot live/>
  <ConversationTurns slug="rs-learning" company="co-1" record={working} writer asked={() => {}} live={{ view: null, reply: '', working: true, wait: said }}/></>);
 const face = () => document.querySelector<HTMLElement>('.face[data-agent="a-1"]')?.dataset.state;
 const screen = await render(chat(wait));
 await expect.poll(face).toBe('limited');
 expect(document.querySelector('.fw > .dot--limited')).not.toBeNull();
 await screen.rerender(chat(''));
 await expect.poll(face).toBe('thinking');
});

test.each([
 ['en', 'hit the rate limit of its model’s provider. Retrying at', 'ran out of its allowance'],
 ['ar', 'وصل لحد الطلبات عند مزوّد النموذج بتاعه. هيحاول تاني الساعة', 'خلّص الحصة بتاعته'],
] as const)('in the %s interface, a retry today shows its time and a retry on another day shows its day and says the allowance ran out', async (language, today, out) => {
 const screen = await render(page(language, <RetryLine at={Date.now() + 5 * 60_000} agent="Ads" cancel={() => {}}/>));
 await expect.poll(() => note('retry-at')?.textContent).toContain(today);
 expect(note('retry-at')?.querySelector('[data-left]')).not.toBeNull();
 const later = Date.now() + 78 * hours;
 await screen.rerender(page(language, <RetryLine at={later} agent="Ads" cancel={() => {}}/>));
 await expect.poll(() => note('retry-at')?.textContent).toContain(out);
 expect(note('retry-at')?.textContent).toContain(dayOf(later, language));
 expect(note('retry-at')?.textContent, 'no count of minutes in the thousands').not.toMatch(/\d{4}/);
 expect(note('retry-at')?.querySelector('[data-left]')).toBeNull();
});

test.each([
 ['en', 'hit the rate limit of its model’s provider.', 'The limit resets at', 'The allowance resets on', 'Retry when it resets'],
 ['ar', 'وصل لحد الطلبات عند مزوّد النموذج بتاعه.', 'الحد هيتجدّد الساعة', 'الحصة هتتجدّد يوم', 'جرّب تاني لما تتجدّد'],
] as const)('in the %s interface, a limit that reset today names the time, one three days away names the day, and only that one offers Retry at the reset', async (language, hit, resetsAt, resetsOn, arm) => {
 const soon = new Date(Date.now() + 2 * hours);
 const screen = await render(page(language, <LimitLine agent="Ads" resets={soon.toISOString()} again={() => {}}/>));
 await expect.poll(() => note('rate-limit')?.textContent).toContain(hit);
 expect(note('rate-limit')?.textContent).toContain(resetsAt);
 const later = Date.now() + 78 * hours;
 const armed = vi.fn();
 await screen.rerender(page(language, <LimitLine agent="Ads" resets={new Date(later).toISOString()} arm={armed} again={() => {}}/>));
 await expect.poll(() => note('rate-limit')?.textContent).toContain(resetsOn);
 expect(note('rate-limit')?.textContent).toContain(dayOf(later, language));
 expect(note('rate-limit')?.textContent).not.toContain(resetsAt);
 await screen.getByRole('button', { name: arm, exact: true }).click();
 expect(armed).toHaveBeenCalledOnce();
});

// A reset minutes away is a rate limit, also when it falls past the reader's midnight (#2854): under a day, its clock time
// names one moment, the next that reads so, and only a reset a day or more away says the allowance ran out (#2520).
test.each([
 ['en', 'hit the rate limit of its model’s provider. Retrying at', 'The limit resets at', 'ran out of its allowance'],
 ['ar', 'وصل لحد الطلبات عند مزوّد النموذج بتاعه. هيحاول تاني الساعة', 'الحد هيتجدّد الساعة', 'خلّص الحصة بتاعته'],
] as const)('in the %s interface, at 23:55 a reset ten minutes away past midnight is the rate limit with its count, not the allowance', async (language, retrying, resetsAt, out) => {
 vi.setSystemTime(new Date(2026, 11, 11, 23, 55, 0));
 const soon = Date.now() + 10 * 60_000;
 const screen = await render(page(language, <RetryLine at={soon} agent="Ads" cancel={() => {}}/>));
 await expect.poll(() => note('retry-at')?.textContent).toContain(retrying);
 expect(note('retry-at')?.querySelector('[data-left]')).not.toBeNull();
 expect(note('retry-at')?.textContent).not.toContain(out);
 await screen.rerender(page(language, <LimitLine agent="Ads" resets={new Date(soon).toISOString()} again={() => {}}/>));
 await expect.poll(() => note('rate-limit')?.textContent).toContain(resetsAt);
 expect(note('rate-limit')?.textContent).not.toContain(out);
});

// #2669: the limit line reads its distance on a clock of its own, so a line left open across hours turns from the
// allowance's day to the limit's time once the reset is under a day away, as a line drawn then would read.
test('a limit line left open turns from the day to the time once its reset is under a day away', async () => {
 vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
 vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0));
 const reset = new Date(Date.now() + 25 * hours);
 await render(page('en', <LimitLine agent="Ads" resets={reset.toISOString()} again={() => {}}/>));
 await expect.poll(() => note('rate-limit')?.textContent).toContain('The allowance resets on');
 await vi.advanceTimersByTimeAsync(2 * hours);
 await expect.poll(() => note('rate-limit')?.textContent).toContain('The limit resets at');
 expect(note('rate-limit')?.textContent).not.toContain('ran out of its allowance');
});
