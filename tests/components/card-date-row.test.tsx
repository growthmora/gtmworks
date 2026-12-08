import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { DateRow } from '@/app/card-window-edit';
import { LanguageProvider, useI18n } from '@/lib/i18n-client';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/card-window.css';
import en from '@/lib/messages/card-window.en.json';
import ar from '@/lib/messages/card-window.ar.json';

// #1778: a Card's publishing date in the Card window is the approved quiet row (design-reference-card: cwSideHTML's
// #cw-date-b and its 'cw-date' action): a button with the date, or only the calendar symbol, that opens the browser's
// picker on a hidden date field; the raw field is shown only when the browser cannot open that picker.
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const company = '10000000-0000-0000-0000-000000000001';
function Row({ publishOn, card = 't_00000001' }: { publishOn: string | null; card?: string }) {
 const { t, language } = useI18n();
 const text: Record<string, string> = language === 'ar' ? ar : en;
 const c = (key: string, ...values: unknown[]) => (text[key] ?? key).replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)] ?? ''));
 return <DateRow company={company} card={card} publishOn={publishOn} c={c} label={t('publishingDate')} onSaved={() => {}}/>;
}
const tree = (publishOn: string | null, language: 'en' | 'ar' = 'en', card?: string) => <LanguageProvider language={language}><div className="gw"><div className="cw"><div className="cwp-list"><Row publishOn={publishOn} card={card}/></div></div></div></LanguageProvider>;
const show = async (publishOn: string | null, language: 'en' | 'ar' = 'en') => {
 const sent: unknown[] = [];
 vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body)).change); return new Response('{}', { status: 200 }); });
 const screen = await render(tree(publishOn, language));
 const button = () => screen.container.querySelector<HTMLButtonElement>('#cw-date-b');
 const field = () => screen.container.querySelector<HTMLInputElement>('#cw-date')!;
 return { screen, sent, button, field };
};
const pick = (field: HTMLInputElement, value: string) => {
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
 field.dispatchEvent(new Event('input', { bubbles: true }));
 field.dispatchEvent(new Event('change', { bubbles: true }));
};

test('a Card with no date shows a quiet button with only the calendar symbol, and no raw date box', async () => {
 const { button, field } = await show(null);
 expect(button()).not.toBeNull();
 expect(button()!.classList.contains('is-empty')).toBe(true);
 expect(button()!.querySelector('.gw-icon, svg')).not.toBeNull();
 expect(button()!.querySelector('.num')).toBeNull();
 // The date field is there only for the picker: unseen, out of the tab order and away from assistive technology.
 expect(field().getAttribute('aria-hidden')).toBe('true');
 expect(field().tabIndex).toBe(-1);
 expect(getComputedStyle(field()).opacity).toBe('0');
 expect(field().classList.contains('set-input')).toBe(false);
});

test.each([['en', 'Nov 14', 'Publishing date: Nov 14'], ['ar', '14 نوفمبر', 'موعد النشر: 14 نوفمبر']] as const)(
 'in the %s interface a Card with a date shows it on the button, and the button is named by it', async (language, shown, name) => {
  const { button } = await show('2026-11-14', language);
  expect(button()!.classList.contains('is-empty')).toBe(false);
  expect(button()!.querySelector('.num')?.textContent).toBe(shown);
  expect(button()!.getAttribute('aria-label')).toBe(name);
 });

test.each([['en', 'Publishing date: None'], ['ar', 'موعد النشر: مفيش']] as const)('in the %s interface the empty button is named as having no date', async (language, name) => {
 const { button } = await show(null, language);
 expect(button()!.getAttribute('aria-label')).toBe(name);
});

test('pressing the button opens the hidden field\'s picker; a picked date is saved, and clearing it saves none', async () => {
 const opened = vi.spyOn(HTMLInputElement.prototype, 'showPicker').mockImplementation(() => {});
 const { button, field, sent } = await show(null);
 button()!.click();
 expect(opened).toHaveBeenCalledTimes(1);
 expect(opened.mock.contexts[0]).toBe(field());
 pick(field(), '2026-12-09');
 await expect.poll(() => sent).toEqual([{ publishOn: '2026-12-09' }]);
 await expect.poll(() => button()?.querySelector('.num')?.textContent).toBe('Dec 9');
 pick(field(), '');
 await expect.poll(() => sent).toEqual([{ publishOn: '2026-12-09' }, { publishOn: '' }]);
});

test('when the browser cannot open the picker, the raw date field takes the button\'s place, focused, and works', async () => {
 vi.spyOn(HTMLInputElement.prototype, 'showPicker').mockImplementation(() => { throw new DOMException('no picker', 'NotSupportedError'); });
 const { button, field, sent } = await show(null);
 button()!.click();
 await expect.poll(() => button()).toBeNull();
 expect(field().classList.contains('set-input')).toBe(true);
 expect(field().getAttribute('aria-hidden')).toBeNull();
 expect(document.activeElement).toBe(field());
 pick(field(), '2026-12-10');
 await expect.poll(() => sent).toEqual([{ publishOn: '2026-12-10' }]);
});

test('a date picked on one Card never shows on another Card opened before its save lands', async () => {
 let answer: (response: Response) => void = () => {};
 vi.stubGlobal('fetch', () => new Promise<Response>(resolve => { answer = resolve; }));
 const screen = await render(tree(null));
 const field = () => screen.container.querySelector<HTMLInputElement>('#cw-date')!;
 pick(field(), '2026-12-09');
 await expect.poll(() => field().value).toBe('2026-12-09');
 await screen.rerender(tree(null, 'en', 't_00000002'));
 answer(new Response('{}', { status: 200 }));
 await expect.poll(() => screen.container.querySelector('#cw-date-b')?.getAttribute('aria-label')).toBe('Publishing date: None');
 expect(field().value).toBe('');
});
