import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import YourVoice from '@/app/settings-your-voice';
import { ToastHost } from '@/app/toast';
import type { VoicePreferences } from '@/lib/voice-preferences.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #1481: Your voice. A Member's own voice preferences, saved as each is made: each choice is their own override, and
// "Each Agent's own" is none, so the Agent profile's value holds (Omar, 2026-12-05). The pause is a select like the
// other two rows (Omar, 2026-12-08, #1580). The save is a prop, so no server action runs here; the page's own words
// come from both catalogues.
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const none: VoicePreferences = { longestRecording: null, turnEnd: null, thinkingSound: null };
function draw(preferences: VoicePreferences = none, answer = '', asked = 0) {
 const forms: Record<string, string>[] = [];
 const save = vi.fn(async (_state: string, form: FormData) => { forms.push(Object.fromEntries(form) as Record<string, string>); return answer; });
 const screen = render(<><div className="gw"><div className="sov"><YourVoice preferences={preferences} asked={asked} save={save} /></div></div><ToastHost /></>);
 return { screen, forms, save };
}

test('with no override every choice reads as each Agent\'s own, the shortcut is shown as keys, and nothing is the Company\'s', async () => {
 const { screen } = draw();
 const page = await screen;
 await expect.element(page.getByRole('combobox', { name: 'Longest recording' })).toHaveValue('');
 await expect.element(page.getByRole('combobox', { name: 'End of your turn' })).toHaveValue('');
 await expect.element(page.getByRole('combobox', { name: 'Thinking sound' })).toHaveValue('');
 // The pause's own first, then the four pauses, as the reference draws them.
 const pause = page.container.querySelector('#yv-pause') as HTMLSelectElement;
 expect(Array.from(pause.options).map(option => option.textContent)).toEqual(['Each Agent’s own', '0.5s', '1s', '1.5s', '2.5s']);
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
 const pause = page.getByRole('combobox', { name: 'End of your turn' });
 await userEvent.selectOptions(page.getByRole('combobox', { name: 'Longest recording' }), '120');
 await expect.poll(() => forms.length).toBe(1);
 expect(forms[0]).toEqual({ longestRecording: '120', turnEnd: '1', thinkingSound: 'none' });
 await expect.element(page.getByText('Saved: recordings stop at 2 minutes')).toBeVisible();
 await userEvent.selectOptions(pause, '1.5');
 await expect.poll(() => forms.length).toBe(2);
 expect(forms[1]).toEqual({ longestRecording: '120', turnEnd: '1.5', thinkingSound: 'none' });
 await expect.element(page.getByText('Saved: your turn ends after a 1.5s pause')).toBeVisible();
 await expect.element(pause).toHaveValue('1.5');
 await userEvent.selectOptions(pause, '');
 await expect.poll(() => forms.length).toBe(3);
 expect(forms[2]).toEqual({ longestRecording: '120', turnEnd: '', thinkingSound: 'none' });
 await expect.element(page.getByText('Saved: your turn ends after each Agent’s own pause')).toBeVisible();
 await expect.element(pause).toHaveValue('');
 await userEvent.selectOptions(page.getByRole('combobox', { name: 'Longest recording' }), '');
 await expect.poll(() => forms.length).toBe(4);
 expect(forms[3].longestRecording).toBe('');
});

test('the pause is reached by Tab after the longest recording and is the keyboard\'s own select', async () => {
 const { screen } = draw();
 const page = await screen;
 (page.getByRole('combobox', { name: 'Longest recording' }).element() as HTMLElement).focus();
 await userEvent.tab();
 await expect.element(page.getByRole('combobox', { name: 'End of your turn' })).toHaveFocus();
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
 const { screen } = draw({ longestRecording: 30, turnEnd: 1.5, thinkingSound: null }, 'Could not save the change.');
 const page = await screen;
 const pause = page.getByRole('combobox', { name: 'End of your turn' });
 await expect.element(pause).toHaveValue('1.5');
 await userEvent.selectOptions(page.getByRole('combobox', { name: 'Longest recording' }), '300');
 await expect.element(page.getByRole('alert')).toHaveTextContent('Could not save the change.');
 await expect.element(page.getByRole('combobox', { name: 'Longest recording' })).toHaveValue('30');
 await userEvent.selectOptions(pause, '2.5');
 await expect.element(page.getByRole('alert')).toHaveTextContent('Could not save the change.');
 await expect.element(pause).toHaveValue('1.5');
});

test('the preferences the page is drawn again with are shown, as a section read afresh after the router\'s older copy brings them (#3121)', async () => {
 const save = vi.fn(async () => '');
 const drawn = (preferences: VoicePreferences, asked: number) => <><div className="gw"><div className="sov"><YourVoice preferences={preferences} asked={asked} save={save} /></div></div></>;
 const page = await render(drawn(none, 1));
 const limit = page.getByRole('combobox', { name: 'Longest recording' });
 await expect.element(limit).toHaveValue('');
 await page.rerender(drawn({ longestRecording: 120, turnEnd: 2.5, thinkingSound: 'hum' }, 2));
 await expect.element(limit).toHaveValue('120');
 await expect.element(page.getByRole('combobox', { name: 'End of your turn' })).toHaveValue('2.5');
 await expect.element(page.getByRole('combobox', { name: 'Thinking sound' })).toHaveValue('hum');
 // The same preferences drawn again as a new object change nothing the person chose since.
 await userEvent.selectOptions(limit, '30');
 await expect.poll(() => save.mock.calls.length).toBe(1);
 await page.rerender(drawn({ longestRecording: 120, turnEnd: 2.5, thinkingSound: 'hum' }, 3));
 await expect.element(limit).toHaveValue('30');
});

test('a read from before the last kept save never puts older choices back; a read drawn after it, even one made elsewhere, is shown (#3160)', async () => {
 const save = vi.fn(async () => '');
 const drawn = (preferences: VoicePreferences, asked: number) => <><div className="gw"><div className="sov"><YourVoice preferences={preferences} asked={asked} save={save} /></div></div></>;
 const page = await render(drawn({ longestRecording: 120, turnEnd: 1, thinkingSound: null }, 1));
 const limit = page.getByRole('combobox', { name: 'Longest recording' });
 await userEvent.selectOptions(limit, '30');
 await expect.poll(() => save.mock.calls.length).toBe(1);
 // An older read (a copy drawn before the save) arrives: the kept choice stays.
 await page.rerender(drawn({ longestRecording: 60, turnEnd: 1, thinkingSound: null }, 0));
 await expect.element(limit).toHaveValue('30');
 // The next save sends the kept choice, not the older read's.
 await userEvent.selectOptions(page.getByRole('combobox', { name: 'End of your turn' }), '2.5');
 await expect.poll(() => save.mock.calls.length).toBe(2);
 expect(Object.fromEntries((save.mock.calls[1] as unknown as [string, FormData])[1])).toEqual({ longestRecording: '30', turnEnd: '2.5', thinkingSound: '' });
 // A read drawn after the last save, where another tab changed the choices meanwhile, is shown and is what the next save
 // sends for the choices the person did not touch.
 await page.rerender(drawn({ longestRecording: 300, turnEnd: 2.5, thinkingSound: null }, 3));
 await expect.element(limit).toHaveValue('300');
 await userEvent.selectOptions(page.getByRole('combobox', { name: 'End of your turn' }), '1.5');
 await expect.poll(() => save.mock.calls.length).toBe(3);
 expect(Object.fromEntries((save.mock.calls[2] as unknown as [string, FormData])[1])).toEqual({ longestRecording: '300', turnEnd: '1.5', thinkingSound: '' });
});

// A save that cannot be sent is a server action that rejects: left to itself it takes the whole page to the error screen.
test('a choice whose save cannot be sent goes back and says so, and the page stays', async () => {
 const save = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
 const page = await render(<><div className="gw"><div className="sov"><YourVoice preferences={{ ...none, turnEnd: 1 }} asked={0} save={save}/></div></div><ToastHost/></>);
 await userEvent.selectOptions(page.getByRole('combobox', { name: 'End of your turn' }), '2.5');
 await expect.element(page.getByRole('alert')).toHaveTextContent('Not saved: no connection. Try again.');
 await expect.element(page.getByRole('combobox', { name: 'End of your turn' })).toHaveValue('1');
});
