import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { DensityChoice } from '@/app/settings-account-parts';
import '@/app/tokens.css';
import '@/app/shell.css';

// The density setting (#3701; design-reference-layout NOTES §4): in Settings › Your account, compact or comfortable, kept
// in this browser. With no choice a computer is compact (28 px rows); comfortable gives 32 px rows; a phone is always
// comfortable, with 44 px targets, whatever was chosen.
const row = () => getComputedStyle(document.querySelector('.gw')!).getPropertyValue('--gw-row-now').trim();
test('a computer is compact until the person chooses comfortable, kept in this browser; a phone is comfortable', async () => {
 document.cookie = 'gw-density=; path=/; max-age=0'; delete document.documentElement.dataset.density;
 await page.viewport(1440, 900);
 const screen = await render(<div className="gw"><DensityChoice/></div>);
 const compact = screen.getByRole('radio', { name: /Compact/ });
 const comfortable = screen.getByRole('radio', { name: /Comfortable/ });
 await expect.element(compact).toBeChecked();
 expect(row()).toBe('28px');
 await comfortable.click();
 await expect.element(comfortable).toBeChecked();
 expect(document.documentElement.dataset.density).toBe('comfortable');
 expect(document.cookie).toContain('gw-density=comfortable');
 expect(row()).toBe('32px');
 // A phone: comfortable, with targets of 44 px, whichever was chosen.
 await page.viewport(390, 844);
 await expect.poll(row).toBe('44px');
 await compact.click();
 await expect.poll(row).toBe('44px');
 await page.viewport(1440, 900);
 await expect.poll(row).toBe('28px');
 document.cookie = 'gw-density=; path=/; max-age=0';
});
