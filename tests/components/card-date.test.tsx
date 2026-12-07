import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { DateRow } from '@/app/card-window-edit';
import { LanguageProvider } from '@/lib/i18n-client';
import en from '@/lib/messages/card-window.en.json';
import ar from '@/lib/messages/card-window.ar.json';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/card-window.css';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// #1778: a Card's publishing date in the Card window is the approved quiet row (design-reference-card: cwSideHTML's
// #cw-date-b and its cw-date action): a button with the date, or only the calendar symbol, that opens the browser's
// picker on a hidden date input, and the raw field only where the browser cannot open that picker.
const company = '10000000-0000-0000-0000-000000000001';
const words = { en, ar } as Record<'en' | 'ar', Record<string, string>>;
const draw = async (publishOn: string | null, language: 'en' | 'ar' = 'en') => {
 const sent: unknown[] = [];
 vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body)).change); return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }); });
 const c = (key: string, ...values: unknown[]) => (words[language][key] ?? key).replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)] ?? ''));
 const saved = vi.fn();
 const screen = await render(<LanguageProvider language={language}><div className="gw"><div className="cw">
  <DateRow company={company} card="t_00000001" publishOn={publishOn} c={c} label={language === 'ar' ? 'موعد النشر' : 'Publishing date'} onSaved={saved}/>
 </div></div></LanguageProvider>);
 const button = () => screen.container.querySelector<HTMLButtonElement>('#cw-date-b');
 const field = () => screen.container.querySelector<HTMLInputElement>('#cw-date')!;
 return { screen, sent, saved, button, field };
};
// What the browser does when a person picks a day in its picker, on the input React listens to.
const pick = (field: HTMLInputElement, value: string) => {
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
 field.dispatchEvent(new Event('input', { bubbles: true }));
};

test('a Card with no date shows a quiet button with only the calendar symbol, and no date box', async () => {
 const { screen, button, field } = await draw(null);
 expect(button()?.classList.contains('is-empty')).toBe(true);
 expect(button()?.querySelector('.gw-icon, svg')).not.toBeNull();
 expect(button()?.querySelector('.num')).toBeNull();
 expect(getComputedStyle(button()!.querySelector('.cwp__add')!).opacity).toBe('0');
 expect(field().getAttribute('aria-hidden')).toBe('true');
 expect(field().tabIndex).toBe(-1);
 expect(getComputedStyle(field()).opacity).toBe('0');
 expect(screen.container.querySelectorAll('input:not([aria-hidden="true"])')).toHaveLength(0);
});

test.each([['en', 'Nov 14', 'Publishing date: Nov 14'], ['ar', '14 نوفمبر', 'موعد النشر: 14 نوفمبر']] as const)('in the %s interface a dated Card shows its date on the button', async (language, shown, name) => {
 const { button } = await draw('2026-11-14', language);
 expect(button()?.classList.contains('is-empty')).toBe(false);
 expect(button()?.querySelector('.num')?.textContent).toBe(shown);
 expect(button()?.getAttribute('aria-label')).toBe(name);
});

test('an undated Card\'s button is named the publishing date and none', async () => {
 const { button } = await draw(null);
 expect(button()?.getAttribute('aria-label')).toBe('Publishing date: None');
});

test('pressing the button opens the hidden field\'s picker; a picked day is saved, and clearing it saves none', async () => {
 const opened = vi.spyOn(HTMLInputElement.prototype, 'showPicker').mockImplementation(() => {});
 const { button, field, sent, saved } = await draw('2026-11-14');
 button()!.click();
 expect(opened).toHaveBeenCalledTimes(1);
 expect(opened.mock.contexts[0]).toBe(field());
 pick(field(), '2026-12-24');
 await expect.poll(() => sent).toEqual([{ publishOn: '2026-12-24' }]);
 await expect.poll(() => saved.mock.calls.length).toBe(1);
 pick(field(), '');
 await expect.poll(() => sent).toEqual([{ publishOn: '2026-12-24' }, { publishOn: '' }]);
});

test('where the browser cannot open the picker, the raw date field takes the button\'s place and works', async () => {
 vi.spyOn(HTMLInputElement.prototype, 'showPicker').mockImplementation(() => { throw new DOMException('no picker', 'NotSupportedError'); });
 const { screen, button, field, sent } = await draw(null);
 button()!.click();
 await expect.poll(() => button()).toBeNull();
 expect(field().classList.contains('cw-input')).toBe(true);
 expect(field().hasAttribute('aria-hidden')).toBe(false);
 expect(document.activeElement).toBe(field());
 expect(screen.container.querySelector('label[for="cw-date"]')?.textContent).toBe('Publishing date');
 pick(field(), '2026-12-01');
 await expect.poll(() => sent).toEqual([{ publishOn: '2026-12-01' }]);
});
