import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import KnowledgeEditor from '@/app/company-knowledge-client';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #1359: the Company knowledge editor when someone else saved the same part while it was open. The server refuses the
// save (lib/company-knowledge-skill.mjs, tests/company-knowledge-skill.test.mjs); here the editor keeps the person's
// words, says so in one line, reads the page again and shows it under the field, and its next save is made over that
// text. A read again that fails never closes the editor, so the words are not lost to an Engine that does not answer.
const save = vi.hoisted(() => vi.fn<(company: string, part: string, opened: string, body: string) => Promise<string>>());
const refresh = vi.hoisted(() => vi.fn());
vi.mock('@/app/company-knowledge-actions', () => ({ saveCompanyKnowledge: save }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }) }));
afterEach(() => { save.mockReset(); refresh.mockReset(); });

const company = '10000000-0000-0000-0000-000000000001';
const changed = 'Someone else changed this page. Your words are still here. Check theirs below, then save again.';
const together = 'The pages are too long together. Shorten this one or another, then save again.';
// `asked`: the drawing of the page the read answers (a save's refresh draws the page again with a newer one).
const editor = (body: string, readAt: number, fresh = true, asked = 1, at = company) => <>
 <div className="gw"><div className="sov">
  <KnowledgeEditor company={at} part="decisions" person="p1" title="Decisions" body={body} fresh={fresh} readAt={readAt} asked={asked}><p className="know-body">{body||'Nothing yet'}</p></KnowledgeEditor>
 </div></div>
</>;

test('a save refused as changed keeps the words, says so, shows the page read again, and the next save is made over it', async () => {
 const screen = await render(editor('', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 await field.fill('Decision 2: Cairo first.');
 save.mockResolvedValueOnce('companyKnowledgeChanged');
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent(changed);
 expect(save).toHaveBeenLastCalledWith(company, 'decisions', '', 'Decision 2: Cairo first.');
 expect(refresh).toHaveBeenCalledTimes(1);
 await expect.element(field).toHaveValue('Decision 2: Cairo first.');
 expect(document.querySelector('.toast')).toBeNull();
 // Until the read again comes back, the page from before is not shown as the page now.
 expect(document.querySelector('.know-now')).toBeNull();

 // The page read again holds the first person's text: it shows under the field, and the words stay.
 await screen.rerender(editor('Decision 1: Riyadh first.', 2));
 await expect.element(screen.getByText('Decision 1: Riyadh first.')).toBeVisible();
 await expect.element(field).toHaveValue('Decision 2: Cairo first.');

 await field.fill('Decision 1: Riyadh first.\nDecision 2: Cairo next.');
 save.mockResolvedValueOnce('companyKnowledgeSaved');
 await screen.getByRole('button', { name: 'Save' }).click();
 await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
 expect(save).toHaveBeenLastCalledWith(company, 'decisions', 'Decision 1: Riyadh first.', 'Decision 1: Riyadh first.\nDecision 2: Cairo next.');
 // Saved, it waits for the page read again with neither the refusal nor the page it replaced shown (#1924).
 await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
 await expect.element(field).toHaveAttribute('readonly');
 expect(screen.getByRole('alert').query()).toBeNull();
 expect(document.querySelector('.know-now')).toBeNull();
 // The editor closes once the page is read again after the save (#1924).
 await screen.rerender(editor('Decision 1: Riyadh first.\nDecision 2: Cairo next.', 3, true, 2));
 await expect.element(screen.getByRole('button', { name: 'Edit' })).toBeVisible();
});

test('a read again that fails leaves the open editor with the words and shows no page as the page now; a page not read on this visit offers no Edit', async () => {
 const screen = await render(editor('Decision 1', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 await field.fill('My words');
 save.mockResolvedValueOnce('companyKnowledgeChanged');
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent(changed);
 // The read again failed: the page keeps the text from before (its old readAt), never shown as the page now.
 await screen.rerender(editor('Decision 1', 1, false));
 await expect.element(field).toHaveValue('My words');
 expect(document.querySelector('.know-now')).toBeNull();
 save.mockResolvedValueOnce('companyKnowledgeChanged');
 await screen.getByRole('button', { name: 'Save' }).click();
 await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
 expect(save).toHaveBeenLastCalledWith(company, 'decisions', 'Decision 1', 'My words');
 await screen.getByRole('button', { name: 'Cancel' }).click();
 await expect.element(screen.getByText('Decision 1')).toBeVisible();
 expect(screen.getByRole('button', { name: 'Edit' }).query()).toBeNull();
});

test('a read that lands while the refused save was on its way is not taken as the page now', async () => {
 const screen = await render(editor('Decision 1', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 await field.fill('My words');
 let answer: (outcome: string) => void = () => {};
 save.mockReturnValueOnce(new Promise<string>(resolve => { answer = resolve; }));
 await screen.getByRole('button', { name: 'Save' }).click();
 await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
 // A read made before the refusal: already old when the refusal comes.
 await screen.rerender(editor('Decision 1, edited', 2));
 answer('companyKnowledgeChanged');
 await expect.element(screen.getByRole('alert')).toHaveTextContent(changed);
 expect(document.querySelector('.know-now')).toBeNull();
 // The read asked for by the refusal is the page now.
 await screen.rerender(editor('Decision 1, edited twice', 3));
 await expect.element(screen.getByText('Decision 1, edited twice')).toBeVisible();
});

test('the page taken as opened stays shown under the field when a later read again fails', async () => {
 const screen = await render(editor('Decision 1', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 await field.fill('My words');
 save.mockResolvedValueOnce('companyKnowledgeChanged');
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent(changed);
 await screen.rerender(editor('Decision 2', 2));
 await expect.element(screen.getByText('Decision 2')).toBeVisible();
 // A later read fails: the page keeps that read, and it stays under the field the next save is made over.
 await screen.rerender(editor('Decision 2', 2, false));
 await expect.element(screen.getByText('Decision 2')).toBeVisible();
 await expect.element(field).toHaveValue('My words');
 save.mockResolvedValueOnce('companyKnowledgeSaved');
 await screen.getByRole('button', { name: 'Save' }).click();
 await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
 expect(save).toHaveBeenLastCalledWith(company, 'decisions', 'Decision 2', 'My words');
});

// #1925: the five pages together are one Skill the Engine refuses over 100,000 characters. The page says all the pages
// together are too long, not "Couldn’t save the page", the person's words stay in the field, and the save is not taken
// as landed (no toast, no read again).
test('a save refused because all the pages together are too long says so and keeps the words', async () => {
 const screen = await render(editor('Decision 1', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 await field.fill('My words, longer than the other pages allow.');
 save.mockResolvedValueOnce('companyKnowledgeTooLongTogether');
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent(together);
 await expect.element(field).toHaveValue('My words, longer than the other pages allow.');
 expect(refresh).not.toHaveBeenCalled();
 expect(document.querySelector('.toast')).toBeNull();
});

// #1924: after a good save the page is read again by the browser, after the refresh. Until that read lands the editor
// stays open on the saved words, read-only and busy, so the old text is never shown and Edit never opens on it.
test('after a save the editor waits for the read made after it, so Edit opens on the saved text and the next save keeps both lines', async () => {
 const screen = await render(editor('Line 1', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 await field.fill('Line 1\nLine 2');
 save.mockResolvedValueOnce('companyKnowledgeSaved');
 await screen.getByRole('button', { name: 'Save' }).click();
 await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
 // The refresh has not landed, then it has and the new read is on its way: the old read is still held, not fresh.
 for (const [fresh, asked] of [[true, 1], [false, 2]] as const) {
  await screen.rerender(editor('Line 1', 1, fresh, asked));
  await expect.element(field).toHaveValue('Line 1\nLine 2');
  await expect.element(field).toHaveAttribute('readonly');
  await expect.element(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Edit' }).query()).toBeNull();
  expect(document.querySelector('.know-body')).toBeNull();
  // The words are saved: a link out of Settings is not held back as if they were not.
  const sov = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'sov', innerHTML: '<a href="#out">Out</a>' }));
  const out = new MouseEvent('click', { bubbles: true, cancelable: true });
  sov.querySelector('a')!.dispatchEvent(out);
  sov.remove();
  expect(out.defaultPrevented).toBe(false);
 }
 // The read made after the save lands: the editor closes on the new text, and Edit opens on it.
 await screen.rerender(editor('Line 1\nLine 2', 2, true, 2));
 await expect.element(screen.getByText('Line 1 Line 2')).toBeVisible();
 await screen.getByRole('button', { name: 'Edit' }).click();
 await expect.element(field).toHaveValue('Line 1\nLine 2');
 await field.fill('Line 1\nLine 2\nLine 3');
 save.mockResolvedValueOnce('companyKnowledgeSaved');
 await screen.getByRole('button', { name: 'Save' }).click();
 await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
 expect(save).toHaveBeenLastCalledWith(company, 'decisions', 'Line 1\nLine 2', 'Line 1\nLine 2\nLine 3');
 expect(screen.getByRole('alert').query()).toBeNull();
});

// #1927: the editor counts the page as the database counts it (trimmed), turns the count to the danger colour past
// 20,000, and Save still answers the limit as before.
test('a page shows its trimmed count under the box, turns to the danger colour past 20,000, and Save still refuses', async () => {
 const screen = await render(editor('', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 const shown = (text: string) => screen.getByText(text);
 await expect.element(shown('0 / 20,000')).toBeVisible();
 expect(shown('0 / 20,000').element().getAttribute('aria-live')).toBe('off');
 await field.fill('  Two lines.\n  ');
 await expect.element(shown('10 / 20,000')).toBeVisible();
 await field.fill('a'.repeat(20000));
 const full = shown('20,000 / 20,000').element();
 expect(full.className).not.toContain('is-over');
 expect(full.getAttribute('aria-live')).toBe('polite');
 await field.fill('a'.repeat(20001));
 const over = shown('20,001 / 20,000').element();
 expect(over.className).toContain('is-over');
 // The danger colour is the page's own error colour, not a second red.
 const probe = document.createElement('span'); probe.className = 'set-err'; over.closest('.sov')!.appendChild(probe);
 expect(getComputedStyle(over).color).toBe(getComputedStyle(probe).color);
 probe.remove();
 save.mockResolvedValueOnce('companyKnowledgeTooLong');
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('This page is too long to save. Shorten it and try again.');
});

test('a read asked before the save that lands after it does not close the editor, nor does Cancel or Escape while it saves', async () => {
 // The page's read had failed and is tried again; the editor stays open on the words (#1359).
 const screen = await render(editor('Line 1', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 await field.fill('Line 1\nLine 2');
 await screen.rerender(editor('Line 1', 1, false));
 let answer: (outcome: string) => void = () => {};
 save.mockReturnValueOnce(new Promise<string>(resolve => { answer = resolve; }));
 await screen.getByRole('button', { name: 'Save' }).click();
 await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
 await expect.element(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
 await userEvent.keyboard('{Escape}');
 await expect.element(field).toHaveValue('Line 1\nLine 2');
 answer('companyKnowledgeSaved');
 await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
 // The read tried again was asked before the save: it lands with the text from before, for the same drawing.
 await screen.rerender(editor('Line 1', 2));
 await expect.element(field).toHaveValue('Line 1\nLine 2');
 expect(screen.getByRole('button', { name: 'Edit' }).query()).toBeNull();
 await screen.rerender(editor('Line 1\nLine 2', 3, true, 2));
 await screen.getByRole('button', { name: 'Edit' }).click();
 await expect.element(field).toHaveValue('Line 1\nLine 2');
});

// #1746: an unsaved page is kept in the person's own browser, as a Conversation's unsent message is (#1478), and comes
// back with its editor open after a reload or Back — over the page it opened on, so a page someone changed meanwhile is
// still refused as changed (#1359) rather than silently replaced.
const draftOf = (part: string) => (JSON.parse(localStorage.getItem('gtmworks:unsent') ?? 'null') as { drafts: Record<string, { text: string, from?: string }> } | null)?.drafts[`knowledge:${company}:${part}`];
test('a page typed in and typed back to what it said keeps nothing, and its editor stays closed after a reload (#5209)', async () => {
 const screen = await render(editor('Decision 1: Riyadh first.', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 await field.fill('Something else');
 expect(draftOf('decisions')).toMatchObject({ text: 'Something else' });
 await field.fill('Decision 1: Riyadh first.');
 await expect.element(field).toHaveValue('Decision 1: Riyadh first.');
 expect(draftOf('decisions')).toBeUndefined();
 await screen.unmount();
 const again = await render(editor('Decision 1: Riyadh first.', 2));
 await expect.element(again.getByRole('button', { name: 'Edit' })).toBeVisible();
 await expect.element(again.getByRole('textbox', { name: 'Edit “Decisions”' })).not.toBeInTheDocument();
});
test('an unsaved page comes back with its editor open after a reload or Back; opening alone keeps nothing, and Cancel clears it', async () => {
 const screen = await render(editor('Decision 1: Riyadh first.', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 // An opened editor with nothing changed keeps nothing: no page opens by itself on the next visit.
 expect(draftOf('decisions')).toBeUndefined();
 await field.fill('Decision 1: Riyadh first.\nDecision 2: Cairo next.');
 expect(draftOf('decisions')).toMatchObject({ text: 'Decision 1: Riyadh first.\nDecision 2: Cairo next.', from: 'Decision 1: Riyadh first.' });
 // A reload, or Back and Forward, draws Settings again from the browser's own kept page.
 await screen.unmount();
 const again = await render(editor('Decision 1: Riyadh first.', 2));
 await expect.element(again.getByRole('textbox', { name: 'Edit “Decisions”' })).toHaveValue('Decision 1: Riyadh first.\nDecision 2: Cairo next.');
 // Cancelled, the page is let go.
 await again.getByRole('button', { name: 'Cancel' }).click();
 expect(draftOf('decisions')).toBeUndefined();
 await expect.element(again.getByRole('button', { name: 'Edit' })).toBeVisible();
});

test('saving a page that came back clears the kept page', async () => {
 const screen = await render(editor('Decision 1', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 await field.fill('Decision 2: Cairo first.');
 await screen.unmount();
 // The page someone else changed meanwhile: the save must still be made over the page the draft opened on.
 const again = await render(editor('Decision 1, changed elsewhere', 2));
 const back = again.getByRole('textbox', { name: 'Edit “Decisions”' });
 await expect.element(back).toHaveValue('Decision 2: Cairo first.');
 save.mockResolvedValueOnce('companyKnowledgeSaved');
 await again.getByRole('button', { name: 'Save' }).click();
 await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
 // Made over the page it opened on, not over the read that is newer.
 expect(save).toHaveBeenLastCalledWith(company, 'decisions', 'Decision 1', 'Decision 2: Cairo first.');
 await vi.waitFor(() => expect(draftOf('decisions')).toBeUndefined());
});

test('a draft belongs to its Company: the same part in another Company opens with nothing of it', async () => {
 const screen = await render(editor('Decision 1', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 await screen.getByRole('textbox', { name: 'Edit “Decisions”' }).fill('Only RS Academy decides this.');
 expect(draftOf('decisions')?.text).toBe('Only RS Academy decides this.');
 await screen.unmount();
 const other = await render(editor('Other company decision', 2, true, 1, '10000000-0000-0000-0000-000000000002'));
 await expect.element(other.getByRole('button', { name: 'Edit' })).toBeVisible();
 expect(other.getByRole('textbox', { name: 'Edit “Decisions”' }).query()).toBeNull();
 // The first Company's draft is still there for it.
 expect(draftOf('decisions')?.text).toBe('Only RS Academy decides this.');
});

test('a page cleared in the editor is kept as an empty draft and comes back open and empty; cancelling it lets it go', async () => {
 const screen = await render(editor('Decision 1', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 await field.fill('');
 expect(draftOf('decisions')).toMatchObject({ text: '', from: 'Decision 1' });
 await screen.unmount();
 const again = await render(editor('Decision 1', 2));
 // The editor opens by itself, empty: the person's clearing is the edit that waited, not nothing.
 await expect.element(again.getByRole('textbox', { name: 'Edit “Decisions”' })).toHaveValue('');
 await again.getByRole('button', { name: 'Cancel' }).click();
 expect(draftOf('decisions')).toBeUndefined();
});

// #2069: Enter at the end of a "•" line starts the next "• " line, so a new item looks like the ones above it; Enter on
// the empty bullet ends the list, the usual way to leave it. The saved text is an ordinary "•" line, read as before.
test('Enter on a "•" line starts the next "• " line, and Enter on the bullet alone ends the list', async () => {
 const screen = await render(editor('', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 await userEvent.type(field, '• First');
 await userEvent.keyboard('{Enter}');
 await expect.element(field).toHaveValue('• First\n• ');
 await userEvent.type(field, 'Second');
 await expect.element(field).toHaveValue('• First\n• Second');
 await userEvent.keyboard('{Enter}');
 await expect.element(field).toHaveValue('• First\n• Second\n• ');
 // Enter on the empty bullet takes the bullet away and leaves an empty line: the next words are a paragraph.
 await userEvent.keyboard('{Enter}');
 await expect.element(field).toHaveValue('• First\n• Second\n');
 await userEvent.type(field, 'A paragraph under the list');
 await expect.element(field).toHaveValue('• First\n• Second\nA paragraph under the list');
});

test('Enter in the middle of a "•" line moves the rest of the line behind the new "• "', async () => {
 const screen = await render(editor('', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 await field.fill('• abcd');
 (field.element() as HTMLTextAreaElement).setSelectionRange(4, 4);
 await userEvent.keyboard('{Enter}');
 await expect.element(field).toHaveValue('• ab\n• cd');
 const area = field.element() as HTMLTextAreaElement;
 expect([area.selectionStart, area.selectionEnd]).toEqual([7, 7]);
});

test('Shift+Enter, Enter during a composition, with a selection, and on a plain or "-" line are the browser’s own line break', async () => {
 const screen = await render(editor('', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 await field.fill('• a');
 await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
 await expect.element(field).toHaveValue('• a\n');
 await field.fill('- a');
 await userEvent.keyboard('{Enter}');
 await expect.element(field).toHaveValue('- a\n');
 await field.fill('plain');
 await userEvent.keyboard('{Enter}');
 await expect.element(field).toHaveValue('plain\n');
 // A selection that is not collapsed: the browser replaces it with the line break, as it always has.
 await field.fill('• abcd');
 (field.element() as HTMLTextAreaElement).setSelectionRange(2, 5);
 await userEvent.keyboard('{Enter}');
 await expect.element(field).toHaveValue('• \nd');
 // Enter while a text composition is active is the IME's, never a new bullet; so is the 229 key some IMEs send.
 await field.fill('• a');
 const composing = new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true });
 field.element().dispatchEvent(composing);
 expect(composing.defaultPrevented).toBe(false);
 const confirming = new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true });
 field.element().dispatchEvent(confirming);
 expect(confirming.defaultPrevented).toBe(false);
 await expect.element(field).toHaveValue('• a');
 // A caret before the bullet is the browser's own Enter, so the bullet is not doubled.
 (field.element() as HTMLTextAreaElement).setSelectionRange(0, 0);
 await userEvent.keyboard('{Enter}');
 await expect.element(field).toHaveValue('\n• a');
});

test('one Ctrl+Z takes the automatic "• " back, as the browser’s own undo', async () => {
 const screen = await render(editor('', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 await userEvent.type(field, '• a');
 await userEvent.keyboard('{Enter}');
 await expect.element(field).toHaveValue('• a\n• ');
 await userEvent.keyboard('{Control>}z{/Control}');
 await expect.element(field).toHaveValue('• a');
});

test('the Enter rule reads an Arabic bullet line the same, with the "•" at the line’s start', async () => {
 const screen = await render(editor('', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 const field = screen.getByRole('textbox', { name: 'Edit “Decisions”' });
 await userEvent.type(field, '• بنكلّم خريج تجارة');
 await userEvent.keyboard('{Enter}');
 await expect.element(field).toHaveValue('• بنكلّم خريج تجارة\n• ');
 await userEvent.type(field, 'وإعلانات الرياض');
 await expect.element(field).toHaveValue('• بنكلّم خريج تجارة\n• وإعلانات الرياض');
});

// #3812: Settings are a page of the frame, with the rail and the top bar beside them. Changed words keep the person here
// whichever link would leave: a section's in the page, and the rail's beside it, alike; a modified press opens elsewhere.
test('changed words hold a link out of the page, a section\'s or the rail\'s, and a press opening elsewhere goes', async () => {
 const screen = await render(editor('Line 1', 1));
 await screen.getByRole('button', { name: 'Edit' }).click();
 await screen.getByRole('textbox', { name: 'Edit “Decisions”' }).fill('Line 1\nLine 2');
 const rail = document.body.appendChild(Object.assign(document.createElement('nav'), { className: 'shell-rail', innerHTML: '<a href="#chats">Chats</a>' }));
 const section = document.querySelector('.sov')!.appendChild(Object.assign(document.createElement('a'), { href: '#apps', textContent: 'Apps' }));
 try {
  for (const link of [section, rail.querySelector('a')!]) {
   const press = new MouseEvent('click', { bubbles: true, cancelable: true });
   link.dispatchEvent(press);
   expect(press.defaultPrevented).toBe(true);
   await expect.element(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
  }
  const elsewhere = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
  rail.querySelector('a')!.dispatchEvent(elsewhere);
  expect(elsewhere.defaultPrevented).toBe(false);
 } finally { rail.remove(); section.remove(); }
});
