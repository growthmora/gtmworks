import { beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { CommandSearch, SearchBoxButton } from '@/app/command-search';
import { LanguageProvider } from '@/lib/i18n-client';
import '@/app/globals.css';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('@/components/agent-face', () => ({ AgentFace: ({ agent }: { agent: string }) => <span data-face={agent}/> }));
const conversations = async () => [
 { id: 'cv-1', title: 'Launch-week report', agent: 'mira', agentName: 'Mira', at: '2026-12-03T10:00:00Z' },
 { id: 'cv-2', title: 'Weekly plan', agent: 'lead', agentName: 'Lead', at: '2026-12-02T10:00:00Z' },
];

const agents = [{ id: 'lead', name: 'Lead', main: true }, { id: 'mira', name: 'Mira', main: false }];
const drawn = (role: string, writer: boolean) => render(<LanguageProvider language="en">
 <button type="button">Before</button><SearchBoxButton/>
 <CommandSearch slug="rs" company="co-1" person={`p-${role}`} role={role} writer={writer} agents={agents} conversations={conversations}/>
</LanguageProvider>);
// Each row's name and line; a Conversation's time at the row's end follows the reader's clock and is left out.
const names = (screen: Awaited<ReturnType<typeof drawn>>) => screen.getByRole('option').elements().map(option => option.querySelector('.pal__t')?.textContent);

beforeEach(() => { push.mockClear(); localStorage.clear(); });

test('Ctrl K opens the box from anywhere; typing narrows, arrows move, Enter opens the Conversation found by its title', async () => {
 const screen = await drawn('contributor', true);
 await userEvent.keyboard('{Control>}k{/Control}');
 const field = screen.getByRole('combobox', { name: 'Search' });
 await expect.element(field).toHaveFocus();
 await expect.element(screen.getByRole('dialog', { name: 'Search' })).toBeVisible();
 await expect.element(screen.getByText('Search finds Conversations, views, actions and settings by their names.')).toBeVisible();
 await userEvent.type(field, 'week');
 await expect.poll(() => names(screen)).toEqual(['Launch-week reportMira · Earlier', 'Weekly planLead · Earlier']);
 await expect.element(screen.getByRole('group', { name: 'Conversations' })).toBeVisible();
 await expect.element(field).toHaveAttribute('aria-activedescendant', 'pal-o0');
 await userEvent.keyboard('{ArrowDown}');
 await expect.element(field).toHaveAttribute('aria-activedescendant', 'pal-o1');
 await expect.element(screen.getByRole('option', { name: /Weekly plan/ })).toHaveAttribute('aria-selected', 'true');
 await userEvent.keyboard('{ArrowUp}{Enter}');
 expect(push).toHaveBeenCalledWith('/c/rs/conversations/cv-1');
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 // What was opened is first under Recent the next time, with its kind.
 await userEvent.keyboard('{Control>}k{/Control}');
 await expect.poll(() => names(screen)).toEqual(['Launch-week reportConversation · Mira · Earlier']);
});

test('Esc closes it and gives the focus back where it was; the sidebar button opens it too', async () => {
 const screen = await drawn('owner', true);
 const before = screen.getByRole('button', { name: 'Before' });
 await before.click();
 await userEvent.keyboard('{Control>}k{/Control}');
 await expect.element(screen.getByRole('combobox')).toHaveFocus();
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 await expect.element(before).toHaveFocus();
 await screen.getByRole('button', { name: 'Search', exact: true }).click();
 await expect.element(screen.getByRole('combobox')).toHaveFocus();
});

test('a Contributor is offered no Administrator setting or action', async () => {
 const contributor = await drawn('contributor', true);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(contributor.getByRole('combobox'), 'backup');
 await expect.element(contributor.getByRole('status')).toHaveTextContent('Nothing matches “backup”');
 await userEvent.fill(contributor.getByRole('combobox'), 'agent');
 await expect.poll(() => names(contributor)).not.toContain('Make a new agent');
});

test('an Administrator is offered the Administrator settings, and Enter opens one in the settings overlay', async () => {
 const owner = await drawn('owner', true);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(owner.getByRole('combobox'), 'backup');
 await expect.element(owner.getByRole('option', { name: /Backup/ })).toBeVisible();
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenCalledWith('/c/rs/settings?section=backup');
});

test('a Viewer is offered no writing action, and nothing to ask when nothing matches', async () => {
 const screen = await drawn('viewer', false);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'new');
 await expect.element(screen.getByRole('status')).toHaveTextContent('Nothing matches “new”');
 await expect.element(screen.getByRole('button', { name: /Ask Lead/ })).not.toBeInTheDocument();
});

test('with nothing found, a writer asks the main Agent in a new Conversation, or clears the search', async () => {
 const screen = await drawn('contributor', true);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'brunch menu');
 await expect.element(screen.getByRole('status')).toHaveTextContent('Nothing matches “brunch menu”');
 await screen.getByRole('button', { name: 'Clear search' }).click();
 await expect.element(screen.getByRole('combobox')).toHaveValue('');
 await expect.element(screen.getByRole('combobox')).toHaveFocus();
 await userEvent.type(screen.getByRole('combobox'), 'brunch menu');
 await screen.getByRole('button', { name: 'Ask Lead about “brunch menu”' }).click();
 expect(push).toHaveBeenCalledWith('/c/rs/chat');
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
});
