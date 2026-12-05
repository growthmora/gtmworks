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
const { toast, editBusinessLine } = vi.hoisted(() => ({ toast: vi.fn(), editBusinessLine: vi.fn() }));
vi.mock('@/app/toast', () => ({ toast }));
vi.mock('@/app/board-read', () => ({ rereadBoard: vi.fn() }));
vi.mock('@/app/business-lines-actions', () => ({ editBusinessLine, makeBusinessLine: vi.fn(), countBusinessLineCards: vi.fn(), removeBusinessLine: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); toast.mockClear(); editBusinessLine.mockReset(); });

const company = '10000000-0000-0000-0000-000000000001';
const first = { slug: 'rs-learning', name: 'RS Learning', description: 'The online platform.' };
const theirs = { slug: 'rs-learning', name: 'RS Platform', description: 'Courses on demand.' };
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
 expect(editBusinessLine).toHaveBeenLastCalledWith(company, 'rs-learning', { name: 'RS Learning', description: 'The online platform.' }, 'RS Courses', 'Live rounds.');
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Someone changed this line while you were editing. Your words are still here, and the line as it is now is below: check it, then save again.');
 await expect.element(name).toHaveValue('RS Courses');
 await expect.element(description).toHaveValue('Live rounds.');
 const now = screen.getByRole('group', { name: 'The line as it is now' });
 await expect.element(now.getByText('RS Platform', { exact: true })).toBeVisible();
 await expect.element(now.getByText('Courses on demand.', { exact: true })).toBeVisible();
 expect(toast).not.toHaveBeenCalled();

 editBusinessLine.mockResolvedValueOnce({ outcome: 'businessLineEdited', slug: 'rs-learning' });
 await row.getByRole('button', { name: 'Save' }).click();
 expect(editBusinessLine).toHaveBeenLastCalledWith(company, 'rs-learning', { name: 'RS Platform', description: 'Courses on demand.' }, 'RS Courses', 'Live rounds.');
 await expect.poll(() => toast.mock.calls).toEqual([['“RS Courses” is saved. Its cards still carry rs-learning, so none of them moves.']]);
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
