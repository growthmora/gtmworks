import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import YourVoice from '@/app/settings-your-voice';
import { LanguageProvider } from '@/lib/i18n-client';
import { ToastHost } from '@/app/toast';
import type { Language } from '@/lib/i18n.mjs';
import type { VoicePreferences } from '@/lib/voice-preferences.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #1481: Your voice. A Member's own voice preferences, saved as each is made: each choice is their own override, and
// "Each Agent's own" is none, so the Agent profile's value holds (Omar, 2026-12-05). The save is a prop, so no server
// action runs here; the page's own words come from both catalogues.
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const none: VoicePreferences = { longestRecording: null, turnEnd: null, thinkingSound: null };
function draw(preferences: VoicePreferences = none, answer = '', language: Language = 'en') {
 const forms: Record<string, string>[] = [];
 const save = vi.fn(async (_state: string, form: FormData) => { forms.push(Object.fromEntries(form) as Record<string, string>); return answer; });
 const screen = render(<LanguageProvider language={language}><div className="gw"><div className="sov"><YourVoice preferences={preferences} save={save} /></div></div><ToastHost /></LanguageProvider>);
 return { screen, forms, save };
}

test('with no override every choice reads as each Agent\'s own, the shortcut is shown as keys, and nothing is the Company\'s', async () => {
 const { screen } = draw();
 const page = await screen;
 await expect.element(page.getByRole('combobox', { name: 'Longest recording' })).toHaveValue('');
 await expect.element(page.getByRole('combobox', { name: 'Thinking sound' })).toHaveValue('');
 expect(page.container.querySelectorAll('[role="radio"][aria-checked="true"]')).toHaveLength(0);
 // The first key is the platform's own: ⌘ on a Mac, Ctrl elsewhere.
 const mac = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
 expect(Array.from(page.container.querySelectorAll('kbd')).map(key => key.textContent)).toEqual([mac ? '⌘' : 'Ctrl', 'Shift', 'Space']);
 // The Company's speech-to-text options stay on the Administrator's Voice page.
 for (const word of ['Transcribe with', 'Model', 'Language', 'Vocabulary', 'Silence trim']) expect(page.container.textContent).not.toContain(word);
 // Live voice conversations are here (#1496): no line says they are coming.
 expect(document.body.textContent).not.toContain('coming soon');
});

test('each choice is saved at once with the other two, says what was saved, and Each Agent\'s own clears it', async () => {
 const { screen, forms } = draw({ longestRecording: null, turnEnd: 1, thinkingSound: 'none' });
 const page = await screen;
 await userEvent.selectOptions(page.getByRole('combobox', { name: 'Longest recording' }), '120');
 await expect.poll(() => forms.length).toBe(1);
 expect(forms[0]).toEqual({ longestRecording: '120', turnEnd: '1', thinkingSound: 'none' });
 await expect.element(page.getByText('Saved: recordings stop at 2 minutes')).toBeVisible();
 await userEvent.click(page.getByRole('radio', { name: '1.5s' }));
 await expect.poll(() => forms.length).toBe(2);
 expect(forms[1]).toEqual({ longestRecording: '120', turnEnd: '1.5', thinkingSound: 'none' });
 await expect.element(page.getByRole('radio', { name: '1.5s' })).toHaveAttribute('aria-checked', 'true');
 await expect.element(page.getByText('Saved: your turn ends after a 1.5s pause')).toBeVisible();
 await userEvent.selectOptions(page.getByRole('combobox', { name: 'Longest recording' }), '');
 await expect.poll(() => forms.length).toBe(3);
 expect(forms[2].longestRecording).toBe('');
});

test('Listen plays the chosen thinking sound, turns into Stop and says what plays; None offers no Listen', async () => {
 const closed = vi.fn(async () => {});
 class FakeContext { currentTime = 0; destination = {}; createGain() { return { connect() {}, gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} } }; }
  createOscillator() { return { type: '', frequency: { value: 0 }, connect() {}, start() {}, stop() {} }; } close() { return closed(); } }
 vi.stubGlobal('AudioContext', FakeContext);
 const { screen, forms } = draw({ longestRecording: 60, turnEnd: null, thinkingSound: 'hum' });
 const page = await screen;
 await userEvent.click(page.getByRole('button', { name: 'Listen to the thinking sound' }));
 await expect.element(page.getByRole('button', { name: 'Stop the thinking sound' })).toHaveTextContent('Stop');
 await expect.element(page.getByText('Playing the low hum, as you’ll hear it while the Agent thinks.')).toBeVisible();
 await userEvent.click(page.getByRole('button', { name: 'Stop the thinking sound' }));
 expect(closed).toHaveBeenCalled();
 await expect.element(page.getByRole('button', { name: 'Listen to the thinking sound' })).toBeVisible();
 await userEvent.selectOptions(page.getByRole('combobox', { name: 'Thinking sound' }), 'none');
 await expect.poll(() => forms.length).toBe(1);
 expect(forms[0]).toEqual({ longestRecording: '60', turnEnd: '', thinkingSound: 'none' });
 expect(page.container.querySelector('#yv-listen')).toBeNull();
 await expect.element(page.getByText('Saved: the thinking sound')).toBeVisible();
});

test('a refused save puts the choice back and says why', async () => {
 const { screen } = draw({ longestRecording: 30, turnEnd: null, thinkingSound: null }, 'Could not save the change.');
 const page = await screen;
 await userEvent.selectOptions(page.getByRole('combobox', { name: 'Longest recording' }), '300');
 await expect.element(page.getByRole('alert')).toHaveTextContent('Could not save the change.');
 await expect.element(page.getByRole('combobox', { name: 'Longest recording' })).toHaveValue('30');
});

test('in Arabic the page speaks the catalogue\'s words, and the arrow keys move and choose the pause', async () => {
 const { screen, forms } = draw(none, '', 'ar');
 const page = await screen;
 await expect.element(page.getByRole('combobox', { name: 'أطول تسجيل' })).toBeVisible();
 await expect.element(page.getByText('الإملاء بيقف لوحده عند الطول ده، وبيحتفظ باللي قلته.')).toBeVisible();
 const first = page.getByRole('radio', { name: '0.5s' });
 (first.element() as HTMLElement).focus();
 await userEvent.keyboard('{ArrowDown}');
 await expect.poll(() => forms.length).toBe(1);
 expect(forms[0].turnEnd).toBe('1');
 await expect.element(page.getByText('اتحفظ: دورك بيخلص بعد سكوت 1s')).toBeVisible();
});

test('in English Up goes back and Right goes on, whatever the page\'s direction', async () => {
 const { screen, forms } = draw({ longestRecording: null, turnEnd: 1.5, thinkingSound: null });
 const page = await screen;
 (page.getByRole('radio', { name: '1.5s' }).element() as HTMLElement).focus();
 await userEvent.keyboard('{ArrowUp}');
 await expect.poll(() => forms.length).toBe(1);
 expect(forms[0].turnEnd).toBe('1');
 await expect.element(page.getByRole('radio', { name: '1s' })).toHaveFocus();
 await expect.element(page.getByText('Saved: your turn ends after a 1s pause')).toBeVisible();
 await userEvent.keyboard('{ArrowRight}');
 await expect.poll(() => forms.length).toBe(2);
 expect(forms[1].turnEnd).toBe('1.5');
});
