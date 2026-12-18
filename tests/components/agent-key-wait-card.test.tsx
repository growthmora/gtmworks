import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import type { ComponentProps } from 'react';
import { AgentKeyWaitCard } from '@/app/c/[slug]/[[...section]]/agent-key-wait-card';

// A link stays on the test page: following it is the app's router's work, not the card's.
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/>, pageBeingOpened: () => null }));

const item = { kind: 'agent_key', id: 3, title: 'Writer', body: '', asked_by: '', card_id: null, conversation_id: null, created_at: '2026-06-10T09:41:00Z' };
const card = (title = item.title) =>
 render(<div><><AgentKeyWaitCard slug="rs-learning" item={{ ...item, title }}/></></div>);

test('an Agent with no model to run on says so in plain words and opens Settings at Providers (#660)', async () => {
 const screen = await card();
 const waiting = screen.getByRole('link', { name: 'Writer can’t start yet: connect an AI subscription or model key in Providers' });
 await expect.element(waiting).toBeVisible();
 expect(waiting.element().getAttribute('href')).toBe('/c/rs-learning/settings?section=models#md-providers');
 expect(waiting.getByText('Writer', { exact: true }).element().tagName).toBe('B');
 await expect.element(waiting.getByText('No AI subscription or model key it can run on')).toBeVisible();
 await expect.element(waiting.getByText('Connect one in Providers and it starts on its own.')).toBeVisible();
 expect(waiting.element().querySelector('.badge.badge--wait')).not.toBeNull();
 expect(waiting.element().classList.contains('mcard')).toBe(true);
 expect(waiting.element().textContent).toContain('Jun');
 expect(waiting.element().textContent).not.toContain('API key');
});
