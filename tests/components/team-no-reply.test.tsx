import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { Turn } from '@/app/conversation/turn';
import '@/app/tokens.css';
import '@/app/shell.css';

const line = (why?: object) => {
 const message = { id: 1, kind: 'noReply', to: 'Mira', author: 'engine', author_name: '', body: '', created_at: '2026-06-10T09:41:00Z', turn: 't1', why };
 return <div className="gw"><ul><Turn {...({ message, rise: '', slug: 'pq-learning', names: true } as unknown as ComponentProps<typeof Turn>)}/></ul></div>;
};

test('a team chat turn that ended with no reply still says why on a page that was never told', async () => {
 const screen = await render(line({ cause: 'noCredit' }));
 await expect.element(page.getByRole('status')).toHaveTextContent('Mira could not reply: the company’s model key has no credit left. Ask an Administrator of the company to check it in Settings.');
 await screen.rerender(line({ limited: true }));
 await expect.element(page.getByText(/Mira/)).toBeVisible();
 expect(document.querySelector('[data-kind=noReply] [data-outcome=rate-limit]')).not.toBeNull();
 await screen.rerender(line({}));
 await expect.element(page.getByRole('status')).toHaveTextContent('Mira did not answer.');
});
