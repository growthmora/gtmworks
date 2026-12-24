import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import type { ComponentProps } from 'react';
import { AgentKeyWaits } from '@/app/c/[slug]/[[...section]]/agent-key-wait-card';

// A link stays on the test page: following it is the app's router's work, not the card's.
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/>, pageBeingOpened: () => null }));

const item = (id: number, title: string) => ({ kind: 'agent_key', id, title, body: '', asked_by: '', card_id: null, conversation_id: null, created_at: '2026-06-10T09:41:00Z' });
const providers = '/c/rs-learning/settings?section=models#md-providers';

test('Agents with no model to run on say why once, with the way to Settings at Providers, and each opens it too (#660, #4463)', async () => {
 const names = Array.from({ length: 16 }, (_, n) => `Writer ${n + 1}`);
 const screen = await render(<div><AgentKeyWaits slug="rs-learning" items={names.map((name, n) => item(n + 1, name))}/></div>);
 await expect.element(screen.getByText(/^No AI subscription or model key to run on/)).toBeVisible();
 expect(screen.getByText(/^No AI subscription or model key to run on/).elements()).toHaveLength(1);
 await expect.element(screen.getByRole('link', { name: 'Connect one in Providers' })).toHaveAttribute('href', providers);
 const cards = [...document.querySelectorAll('[data-kind="agent_key"]')];
 expect(cards.map(card => card.querySelector('b')!.textContent)).toEqual(names);
 for (const card of cards) { expect(card.getAttribute('href')).toBe(providers); expect(card.textContent).toContain('Jun'); }
});

test('with no Agent waiting for a key nothing is said', async () => {
 const screen = await render(<div id="none"><AgentKeyWaits slug="rs-learning" items={[]}/></div>);
 expect(screen.container.querySelector('#none')!.childNodes).toHaveLength(0);
});
