import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ThoughtRow } from '@/app/thinking-block';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// The Agent's thinking as its row opens to (#5220, #5660): a model writes a short bold heading over each of its notes, in the
// language it is thinking in, and those notes were drawn with their stars, every line on the side of the first.
afterEach(() => localStorage.clear());
const text = '**مراجعة الخطة**\n\n**Checking the budget**\n\nThe week-2 plan is\nshort of **two** posts.';
const drawn = (text: string, used = () => {}) => render(<div className="gw" dir="ltr" style={{ width: 600 }}><div className="steps"><ol className="steps__list"><ThoughtRow thought={{ text }} used={used}/></ol></div></div>);

test('a thought opened draws its headings bold with no stars, each paragraph on its own side', async () => {
 const used = vi.fn();
 const screen = await drawn(text, used);
 const button = screen.getByRole('button', { name: 'مراجعة الخطة' });
 await expect.element(button).toHaveAttribute('aria-expanded', 'false');
 await button.click();
 expect(used).toHaveBeenCalledTimes(1);
 const body = screen.container.querySelector<HTMLElement>('.think__body')!;
 const parts = [...body.querySelectorAll('p')];
 expect(parts.map(part => part.textContent)).toEqual(['مراجعة الخطة', 'Checking the budget', 'The week-2 plan is\nshort of **two** posts.']);
 expect([...body.querySelectorAll('strong')].map(each => each.textContent)).toEqual(['مراجعة الخطة', 'Checking the budget']);
 expect(parts.map(part => getComputedStyle(part).direction)).toEqual(['rtl', 'ltr', 'ltr']);
 expect(Number(getComputedStyle(body.querySelector('strong')!).fontWeight)).toBeGreaterThanOrEqual(600);
 // Its first line is not drawn twice, and the button still says which thought it folds.
 expect(screen.container.querySelector('.think__start')!.getBoundingClientRect().width).toBeLessThanOrEqual(1);
 await expect.element(button).toHaveAttribute('aria-expanded', 'true');
 // The words can be chosen and copied, as they are in no button.
 expect(body.closest('button')).toBeNull();
});

test('a thought of a few words is its line whole, with nothing to open', async () => {
 const screen = await drawn('Easy.');
 await expect.element(screen.getByText('Easy.')).toBeVisible();
 expect(screen.container.querySelector('button, svg')).toBeNull();
});
