import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { ThinkingBlock } from '@/app/thinking-block';
import type { StepsText } from '@/app/run-steps';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// The Agent's thinking as its fold opens to (#5220): a model writes a short bold heading over each of its notes, in the
// language it is thinking in, and those notes were drawn with their stars, every line on the side of the first.
const c = ((key: string) => key) as unknown as StepsText;
const text = '**مراجعة الخطة**\n\n**Checking the budget**\n\nThe week-2 plan is\nshort of **two** posts.';

for (const live of [false, true]) test(`thinking ${live ? 'as it streams' : 'once done'} draws its headings bold with no stars, each paragraph on its own side`, async () => {
 const screen = await render(<div className="gw" dir="ltr" style={{ width: 600 }}><ThinkingBlock thought={{ text, ms: 4000 }} live={live} c={c}/></div>);
 if (!live && screen.getByRole('button').element().getAttribute('aria-expanded') !== 'true') await screen.getByRole('button').click();
 const body = screen.container.querySelector<HTMLElement>('.think__body')!;
 const parts = [...body.querySelectorAll('p')];
 expect(parts.map(part => part.textContent)).toEqual(['مراجعة الخطة', 'Checking the budget', 'The week-2 plan is\nshort of **two** posts.']);
 expect([...body.querySelectorAll('strong')].map(each => each.textContent)).toEqual(['مراجعة الخطة', 'Checking the budget']);
 expect(parts.map(part => getComputedStyle(part).direction)).toEqual(['rtl', 'ltr', 'ltr']);
 expect(Number(getComputedStyle(body.querySelector('strong')!).fontWeight)).toBeGreaterThanOrEqual(600);
});
