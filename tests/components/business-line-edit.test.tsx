import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { BusinessLines } from '@/app/settings-business-lines';
import { PartsReader } from '@/app/settings-part-read';
import { LanguageProvider } from '@/lib/i18n-client';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #1437: an Administrator's edit of a Business line says what name and description its form opened. When another
// Administrator changed the line meanwhile, the server refuses it with the line as it is now: the person's words stay in
// the fields, the refusal says so, the line as it is now shows under the form, and the next save is made over it.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/settings' }));
const { toast, editBusinessLine, makeBusinessLine, countBusinessLineCards, removeBusinessLine } = vi.hoisted(() => ({ toast: vi.fn(), editBusinessLine: vi.fn(), makeBusinessLine: vi.fn(), countBusinessLineCards: vi.fn(), removeBusinessLine: vi.fn() }));
vi.mock('@/app/toast', () => ({ toast }));
vi.mock('@/app/board-read', () => ({ rereadBoard: vi.fn() }));
vi.mock('@/app/business-lines-actions', () => ({ editBusinessLine, makeBusinessLine, countBusinessLineCards, removeBusinessLine }));
afterEach(() => { vi.unstubAllGlobals(); toast.mockClear(); editBusinessLine.mockReset(); makeBusinessLine.mockReset(); countBusinessLineCards.mockReset(); removeBusinessLine.mockReset(); });

const company = '10000000-0000-0000-0000-000000000001';
const first = { slug: 'rs-learning', name: 'RS Learning', description: 'The online platform.', instance: '5f0c2b1e-0000-4000-8000-000000000001' };
const theirs = { ...first, name: 'RS Platform', description: 'Courses on demand.' };
// The Engine's business-lines Skill as the list reads it; `held` is what it holds now.
function engine() {
 const state = { held: first };
 vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({ data: { state: 'found', lines: [state.held] }, readAt: Date.now() }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
 return state;
}
const page = (language: 'en' | 'ar' = 'en') => render(<LanguageProvider language={language}><div className="gw" dir={language === 'ar' ? 'rtl' : 'ltr'}>
 <PartsReader person={`p-${Math.random()}`}/><BusinessLines company={company} owner asked={Date.now()}/></div></LanguageProvider>);

test('an edit refused as changed keeps the words, shows the line as it is now, and the next save is made over it', async () => {
 const state = engine();
 const screen = await page();
 await screen.getByRole('button', { name: 'Edit RS Learning' }).click();
 const row = screen.getByRole('listitem');
 const name = row.getByLabelText('Name'); const description = row.getByLabelText('Short description');
 await name.fill('RS Courses'); await description.fill('Live rounds.');
 // Another Administrator saved first.
 state.held = theirs;
 editBusinessLine.mockResolvedValueOnce({ outcome: 'businessLineChanged', slug: 'rs-learning', line: theirs });
 await row.getByRole('button', { name: 'Save' }).click();
 expect(editBusinessLine).toHaveBeenLastCalledWith(company, 'rs-learning', { instance: first.instance, name: 'RS Learning', description: 'The online platform.' }, 'RS Courses', 'Live rounds.');
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Someone changed this line while you were editing. Your words are still here, and the line as it is now is below: check it, then save again.');
 await expect.element(name).toHaveValue('RS Courses');
 await expect.element(description).toHaveValue('Live rounds.');
 const now = screen.getByRole('group', { name: 'The line as it is now' });
 await expect.element(now.getByText('RS Platform', { exact: true })).toBeVisible();
 await expect.element(now.getByText('Courses on demand.', { exact: true })).toBeVisible();
 expect(toast).not.toHaveBeenCalled();

 editBusinessLine.mockResolvedValueOnce({ outcome: 'businessLineEdited', slug: 'rs-learning' });
 await row.getByRole('button', { name: 'Save' }).click();
 expect(editBusinessLine).toHaveBeenLastCalledWith(company, 'rs-learning', { instance: first.instance, name: 'RS Platform', description: 'Courses on demand.' }, 'RS Courses', 'Live rounds.');
 await expect.poll(() => toast.mock.calls).toEqual([['“RS Courses” is saved. Its tasks still carry rs-learning, so none of them moves.']]);
});

// #2182: the whole list, or a line's own Skill, over the Engine's 100,000 characters can never be saved as it is. The
// form says which is too long, keeps the person's words, and takes the save as not landed (no toast); any other failure
// keeps "Couldn’t save the line. Try again.".
test('a save the Engine refuses for size says which is too long and keeps the words, and any other failure says try again', async () => {
 engine();
 const screen = await page();
 const row = screen.getByRole('listitem');
 await row.getByRole('button', { name: 'Edit RS Learning' }).click();
 const name = row.getByLabelText('Name'); const description = row.getByLabelText('Short description');
 await name.fill('RS Courses'); await description.fill('Live rounds.');
 editBusinessLine.mockResolvedValueOnce({ outcome: 'businessLineTooLongTogether' });
 await row.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('All the lines together are too long for the agents to read. Remove a line you no longer use, then save again.');
 await expect.element(name).toHaveValue('RS Courses');
 await expect.element(description).toHaveValue('Live rounds.');
 expect(toast).not.toHaveBeenCalled();

 editBusinessLine.mockResolvedValueOnce({ outcome: 'businessLineDetailsTooLong' });
 await row.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('This line’s details are too long for the agents to read. Ask Lead to shorten them, then save again.');
 await expect.element(name).toHaveValue('RS Courses');
 await expect.element(description).toHaveValue('Live rounds.');
 expect(toast).not.toHaveBeenCalled();

 editBusinessLine.mockResolvedValueOnce({ outcome: 'businessLineFailed' });
 await row.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Couldn’t save the line. Try again.');
 await expect.element(name).toHaveValue('RS Courses');
});

// #1960: a change whose prompt refresh could not be recorded is made all the same; the screen draws it as success and
// its words say open conversations keep the old lines until a new chat.
test('an edit whose prompt refresh could not be recorded is drawn as success and says open conversations keep the old lines', async () => {
 engine();
 const screen = await page();
 const row = screen.getByRole('listitem');
 await row.getByRole('button', { name: 'Edit RS Learning' }).click();
 await row.getByLabelText('Name').fill('RS Platform');
 editBusinessLine.mockResolvedValueOnce({ outcome: 'businessLineEditedOpenKept', slug: 'rs-learning' });
 await row.getByRole('button', { name: 'Save' }).click();
 await expect.poll(() => toast.mock.calls).toEqual([['“RS Platform” is saved. Its tasks still carry rs-learning, so none of them moves. New conversations read the new line, but conversations already open keep the old lines until you start a new one.']]);
});

test('a line added or removed while open conversations keep the old lines is drawn as success', async () => {
 engine();
 const screen = await page();
 await screen.getByLabelText('Name').fill('Courses');
 await screen.getByLabelText('Short description').fill('Offline and live.');
 makeBusinessLine.mockResolvedValueOnce({ outcome: 'businessLineMadeOpenKept', slug: 'courses' });
 await screen.getByRole('button', { name: 'Add a line' }).click();
 await expect.poll(() => toast.mock.calls).toEqual([['“Courses” is added. New conversations read it, but conversations already open keep the old lines until you start a new one.']]);
 await expect.element(screen.getByLabelText('Name')).toHaveValue('');
 toast.mockClear();

 countBusinessLineCards.mockResolvedValueOnce({ outcome: 'businessLineCards', open: 0, archived: 0 });
 removeBusinessLine.mockResolvedValueOnce({ outcome: 'businessLineRemovedOpenKept', slug: 'rs-learning', archived: 0 });
 await screen.getByRole('button', { name: 'Remove RS Learning' }).click();
 await screen.getByRole('button', { name: 'Remove the line' }).click();
 expect(removeBusinessLine).toHaveBeenLastCalledWith(company, 'rs-learning', first.instance);
 await expect.poll(() => toast.mock.calls).toEqual([['“RS Learning” is removed. New conversations read the list without it, but conversations already open keep it until you start a new one.']]);
});

test('the refusal and the line as it is now read in Egyptian Arabic', async () => {
 engine();
 const screen = await page('ar');
 const row = screen.getByRole('listitem');
 await row.getByRole('button', { name: 'عدّل RS Learning' }).click();
 editBusinessLine.mockResolvedValueOnce({ outcome: 'businessLineChanged', slug: 'rs-learning', line: theirs });
 await row.getByRole('button', { name: 'احفظ' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('حد غيّر الخط ده وانت بتعدّل. كلامك لسه هنا، والخط زي ما هو دلوقتي تحته: بص عليه وبعدين احفظ تاني.');
 await expect.element(screen.getByRole('group', { name: 'الخط زي ما هو دلوقتي' }).getByText('RS Platform', { exact: true })).toBeVisible();
});

// #3482: another Administrator removed the line and made a new one at its slug. The form still open on the old line sends
// the old instance, and the server's "gone" is a toast; the list read again holds the new line as a new row, closed, whose
// removal names the new instance.
test('a line made again at its slug is a new row: a save from the form opened on the old one names the old line', async () => {
 const state = engine();
 const screen = await page();
 await screen.getByRole('button', { name: 'Edit RS Learning' }).click();
 const row = screen.getByRole('listitem');
 await row.getByLabelText('Name').fill('RS Courses');
 state.held = { ...first, instance: '5f0c2b1e-0000-4000-8000-000000000002' };
 editBusinessLine.mockResolvedValueOnce({ outcome: 'businessLineGone' });
 await row.getByRole('button', { name: 'Save' }).click();
 expect(editBusinessLine).toHaveBeenLastCalledWith(company, 'rs-learning', { instance: first.instance, name: 'RS Learning', description: 'The online platform.' }, 'RS Courses', 'The online platform.');
 await expect.poll(() => toast.mock.calls).toEqual([['This line isn’t there any more. The list is read again.']]);
 await expect.element(row.getByLabelText('Name')).not.toBeInTheDocument();
 countBusinessLineCards.mockResolvedValueOnce({ outcome: 'businessLineCards', open: 0, archived: 0 });
 removeBusinessLine.mockResolvedValueOnce({ outcome: 'businessLineRemoved', slug: 'rs-learning', archived: 0 });
 await screen.getByRole('button', { name: 'Remove RS Learning' }).click();
 await screen.getByRole('button', { name: 'Remove the line' }).click();
 expect(removeBusinessLine).toHaveBeenLastCalledWith(company, 'rs-learning', state.held.instance);
});
