import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { page, userEvent } from 'vitest/browser';
import { useEffect, useState } from 'react';
import { render } from 'vitest-browser-react';
import { TryAgain } from '@/app/try-again';
import { PlanRun } from '@/app/c/[slug]/plan/runs/[mention]/plan-run';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

let pressed = 0;
let answer: (state: 'read' | 'failed') => void = () => {};
function Part() {
 const [state, setState] = useState<'failed' | 'asking' | 'read'>('failed');
 useEffect(() => { answer = setState; }, []);
 return <div className="gw"><section aria-label="Usage">
  {state === 'read' ? <p>12 runs</p> : <p>Usage can’t be read. <TryAgain asking={state === 'asking'} again={() => { pressed++; setState('asking'); }}/></p>}
 </section></div>;
}

test('Try again keeps the keyboard while it asks, asks once, and leaves it on the part the answer draws', async () => {
 await render(<Part/>);
 const button = page.getByRole('button', { name: 'Try again' });
 (button.element() as HTMLButtonElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(button).toHaveAttribute('aria-disabled', 'true');
 await userEvent.keyboard('{Enter}');
 expect(pressed).toBe(1);
 expect(document.activeElement).toBe(button.element());
 answer('failed');
 await expect.element(button).not.toHaveAttribute('aria-disabled');
 expect(document.activeElement).toBe(button.element());
 await userEvent.keyboard('{Enter}');
 answer('read');
 await expect.element(page.getByText('12 runs')).toBeVisible();
 await expect.poll(() => document.activeElement).toBe(page.getByRole('region', { name: 'Usage' }).element());
});

test('a mention\u2019s Run whose steps the Engine did not give offers Try again, which reads the page again', async () => {
 await render(<PlanRun slug="pq-learning" run={{ agent: { id: 'a', name: 'Lead' }, asked: { name: 'Omar' }, state: 'completed', comment: { card: 'c', id: 'm' }, steps: null }}/>);
 await page.getByRole('button', { name: 'Try again' }).click();
 expect(refresh).toHaveBeenCalledOnce();
});
