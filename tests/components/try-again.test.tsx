import { expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { useEffect, useState } from 'react';
import { render } from 'vitest-browser-react';
import { TryAgain } from '@/app/try-again';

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
