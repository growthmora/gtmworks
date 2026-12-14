import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { AskingCard } from '@/app/conversation/asking-card';
import { MessageBox } from '@/app/conversation-composer';
import { LanguageProvider } from '@/lib/i18n-client';
import type { Asking } from '@/app/conversation/engine-run';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

// #3156: when the place a Stop or an answer read overlaps the watch's own latest read, and is another, the server declines
// it: nothing is sent to a chat the Agent may have left. The page says so beside the control, in both languages, and keeps
// the person's answer to send again.
const words = {
 en: { unsettled: "The Agent's chat is not settled yet. Try again in a moment.", confirm: 'Confirm and continue', stop: 'Stop' },
 ar: { unsettled: 'شات الوكيل لسه مش ثابت. جرّب تاني بعد شوية.', confirm: 'أكّد وكمّل', stop: 'وقّف' },
};
const asking: Asking = { card: { kind: 'question', run: 'turn-1', id: 'p-1', text: 'Which plan?', choices: ['Starter', 'Team'], multiple: false, parts: [{ text: 'Which plan?', choices: ['Starter', 'Team'], multiple: false }] }, settled: null, at: null };
const declined = async () => ({ ok: false, body: { error: 'teamChatUnsettled' } });

test.each(['en', 'ar'] as const)('in the %s interface, a declined answer says so and the picked answer stays to send again', async language => {
 const screen = await render(<LanguageProvider language={language}><AskingCard company="co-1" conversation="ag-1" asking={asking} writer chips={false} settle={() => {}} post={declined}/></LanguageProvider>);
 const pick = screen.getByRole('button', { name: 'Starter' });
 await pick.click();
 await screen.getByRole('button', { name: words[language].confirm }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent(words[language].unsettled);
 await expect.element(pick).toHaveAttribute('aria-pressed', 'true');
 await expect.element(screen.getByRole('button', { name: words[language].confirm })).toBeEnabled();
});

test.each(['en', 'ar'] as const)('in the %s interface, a declined Stop says so under the box, beside the control', async language => {
 const screen = await render(<LanguageProvider language={language}><MessageBox placeholder="Write" send={async () => null} stop={{ label: words[language].stop, run: async () => 'teamChatUnsettled' }}/></LanguageProvider>);
 await userEvent.click(screen.getByRole('button', { name: words[language].stop }));
 await expect.element(screen.getByRole('alert')).toHaveTextContent(words[language].unsettled);
});
