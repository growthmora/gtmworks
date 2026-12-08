import { afterEach, expect, test, vi } from 'vitest';
import { act, useState } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { DescriptionEdit, TitleEdit, nextMoment } from '@/app/card-window-edit';
import { LanguageProvider } from '@/lib/i18n-client';
import en from '@/lib/messages/card-window.en.json';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/card-window.css';

// #1743: a title or description saved over text someone else changed meanwhile is refused once; the words stay in the
// field, the Card as it is now is shown under it once a read asked after the refusal has come back, and the next save is
// made over that text. The route stands in for the Engine: its Card's text, and each change asked of it.
const route = vi.hoisted(() => ({ card: { title: '', description: '' }, asked: [] as Record<string, unknown>[] }));
vi.mock('@/app/card-move', () => ({
 changeCard: async (_company: string, _card: string, change: { title?: string, description?: string, was: string }) => {
  route.asked.push(change);
  const field = 'title' in change ? 'title' : 'description';
  if (route.card[field] !== change.was) return { ok: false, error: 'cardChanged' };
  route.card = { ...route.card, [field]: change[field]! };
  return { ok: true };
 },
}));
afterEach(() => { route.asked = []; });

const c = (key: string) => (en as Record<string, string>)[key] ?? key;
const changedLine = en.cwChanged;
// The window around the field: the Card it last read and when that read was asked; `onSaved` asks a read, which the
// test lets come back (`answer`), as app/card-window.tsx's useCard does; one never answered stands for a read that
// failed, which keeps the window's last read and the moment it was asked.
function harness() {
 const reads = { answer: () => {}, asked: 0 };
 function Window({ kind }: { kind: 'title' | 'description' }) {
  const [read, setRead] = useState({ card: { ...route.card }, at: nextMoment() });
  const reread = () => {
   reads.asked++;
   const askedAt = nextMoment();
   reads.answer = () => act(() => setRead({ card: { ...route.card }, at: askedAt }));
  };
  return <div className="gw"><LanguageProvider language="en"><div className="cw">
   {kind === 'title'
    ? <TitleEdit company="co-1" card="t_1" person="p1" title={read.card.title} readAt={read.at} editable c={c} onSaved={reread}/>
    : <DescriptionEdit company="co-1" card="t_1" person="p1" body={read.card.description} readAt={read.at} ui="ltr" c={c} onSaved={reread}/>}
  </div></LanguageProvider></div>;
 }
 return { reads, Window };
}

test('a title refused as changed keeps the words, shows the title as it is now under the field once read again, and the next Save lands over it', async () => {
 route.card = { title: 'Launch email', description: '' };
 const { reads, Window } = harness();
 const screen = await render(<Window kind="title"/>);
 await screen.getByRole('button', { name: 'Launch email' }).click();
 const field = screen.getByRole('textbox', { name: en.cwTitleLabel });
 await userEvent.fill(field, 'Launch email to the 2025 group');
 // Someone else renames it meanwhile.
 route.card.title = 'Launch email to old students';
 await screen.getByRole('button', { name: en.cwSave }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent(changedLine);
 await expect.element(field).toHaveValue('Launch email to the 2025 group');
 // The refusal leaves the keyboard on Save and selects none of the words, so the next key does not wipe them.
 expect(document.activeElement?.textContent).toBe(en.cwSave);
 // Until the read asked after the refusal comes back, nothing is shown as the Card's title now.
 expect(screen.container.querySelector('[data-now]')).toBeNull();
 await reads.answer();
 await expect.element(screen.getByText('Launch email to old students', { exact: true }).first()).toBeVisible();
 expect(screen.container.querySelector('[data-now="title"]')?.textContent).toBe('Launch email to old students');
 await expect.element(field).toHaveValue('Launch email to the 2025 group');
 // The next Save is made over the title as it is now, and lands.
 await screen.getByRole('button', { name: en.cwSave }).click();
 await expect.poll(() => route.card.title).toBe('Launch email to the 2025 group');
 expect(route.asked.map(change => change.was)).toEqual(['Launch email', 'Launch email to old students']);
 await reads.answer();
 await expect.element(screen.getByRole('button', { name: 'Launch email to the 2025 group' })).toBeVisible();
});

test('a description refused as changed keeps the words, shows the description as it is now under the field once read again, and the next Done lands', async () => {
 route.card = { title: 'Launch email', description: 'Tell the old students.' };
 const { reads, Window } = harness();
 const screen = await render(<Window kind="description"/>);
 await screen.getByRole('button', { name: en.cwEditDescription }).click();
 const field = screen.getByRole('textbox', { name: en.cwDescription });
 await userEvent.fill(field, 'Tell the old students.\n\nOnly the 2025 group.');
 route.card.description = 'Tell the old students.\n\n- [ ] Add the price';
 await screen.getByRole('button', { name: en.cwDone, exact: true }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent(changedLine);
 await expect.element(field).toHaveValue('Tell the old students.\n\nOnly the 2025 group.');
 expect(screen.container.querySelector('[data-now]')).toBeNull();
 await reads.answer();
 // The description as it is now is drawn read-only under the field: its to-do line shows, and nothing ticks it there.
 const now = screen.container.querySelector('[data-now="description"]');
 expect(now?.textContent).toContain('Add the price');
 expect(now?.querySelector('button, input')).toBeNull();
 await screen.getByRole('button', { name: en.cwDone, exact: true }).click();
 await expect.poll(() => route.card.description).toBe('Tell the old students.\n\nOnly the 2025 group.');
 expect(route.asked.map(change => change.was)).toEqual(['Tell the old students.', 'Tell the old students.\n\n- [ ] Add the price']);
});

test('a read again that does not come back keeps the field and the words open, and shows nothing as the Card now', async () => {
 route.card = { title: 'Launch email', description: '' };
 const { reads, Window } = harness();
 const screen = await render(<Window kind="title"/>);
 await screen.getByRole('button', { name: 'Launch email' }).click();
 const field = screen.getByRole('textbox', { name: en.cwTitleLabel });
 await userEvent.fill(field, 'Mine');
 route.card.title = 'Theirs';
 await screen.getByRole('button', { name: en.cwSave }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent(changedLine);
 expect(reads.asked).toBe(1);
 // A Save before the read has come back is refused again, still over the title the field started from.
 await screen.getByRole('button', { name: en.cwSave }).click();
 await expect.poll(() => route.asked.length).toBe(2);
 expect(route.asked.map(change => change.was)).toEqual(['Launch email', 'Launch email']);
 await expect.element(field).toHaveValue('Mine');
 expect(screen.container.querySelector('[data-now]')).toBeNull();
 expect(route.card.title).toBe('Theirs');
});
