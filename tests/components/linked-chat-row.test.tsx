import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { ChatRowLink, chatLinkStore } from '@/app/conversation/linked-chat-row';
import { LanguageProvider } from '@/lib/i18n-client';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

// #2827: a row of the person's list follows the link store on every draw, as the React Compiler builds it: it can be
// dragged once a box that takes a link opens after the row was drawn, and is faded while it is the row dragged.
afterEach(() => { chatLinkStore.set({ dragged: null, target: null }); });

const launch = { id: 'launch', title: 'Our launch subject line' };
const row = () => page.getByRole('link', { name: launch.title });

test('a row drawn before the box opens becomes draggable, is faded while it is dragged and not after', async () => {
 await render(<LanguageProvider language="en"><ChatRowLink chat={launch} here={false} href="/c/rs-learning/conversations/launch">{launch.title}</ChatRowLink></LanguageProvider>);
 await expect.element(row()).not.toHaveAttribute('draggable');
 chatLinkStore.set({ target: 'here' });
 await expect.element(row()).toHaveAttribute('draggable', 'true');
 chatLinkStore.set({ dragged: launch });
 await expect.element(row()).toHaveClass('is-dragged');
 chatLinkStore.set({ dragged: null });
 await expect.element(row()).not.toHaveClass('is-dragged');
});
