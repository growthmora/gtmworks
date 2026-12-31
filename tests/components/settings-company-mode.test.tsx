import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { CompanyMode } from '@/app/settings-company-mode';
import { i18n } from '@/lib/i18n.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const drawn = (solo: boolean, count: number | null) => <><CompanyMode t={i18n().t} solo={solo} count={count}/></>;

// #5820: a count that could not be read was drawn as 0 Members.
test('Members that could not be counted are Unavailable with the reason and Try again, and no number', async () => {
 const screen = await render(drawn(false, null));
 const line = screen.getByRole('region').element();
 expect(line.textContent).toContain('Unavailable');
 expect(line.textContent).toContain('The Members couldn’t be counted just now.');
 expect(line.textContent).not.toMatch(/\d/);
 await screen.getByRole('button', { name: 'Try again' }).click();
 expect(refresh).toHaveBeenCalledOnce();
});

test('counted Members are their number, and a Company worked alone has neither a number nor a reason', async () => {
 const screen = await render(drawn(false, 4));
 await expect.element(screen.getByText('With a team · 4 members', { exact: true })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
 await screen.rerender(drawn(true, 0));
 expect(screen.getByRole('region').element().textContent).not.toMatch(/\d|Unavailable|counted/);
});
