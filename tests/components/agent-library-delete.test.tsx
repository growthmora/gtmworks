import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { AgentLibrary } from '@/app/agent-library';
import { LanguageProvider } from '@/lib/i18n-client';
import '@/app/shell.css';

vi.mock('@/lib/link', () => ({ default: (props: { children?: unknown }) => <a {...props as object}/> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/chat', useSearchParams: () => new URLSearchParams() }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/app/toast', () => ({ toast }));

// #1260: inside the Agent's generated images or videos folder each row has a Delete, which asks first, above the list; a
// yes sends DELETE /api/agent-files with the root, the folder and the name, and the folder is read again. A folder that
// still holds files says so. In the work folder each file and folder has its Delete too (#1263), but the generated folders
// drawn at its top are the Engine's own and have none.
type Row = { name: string, isFolder: boolean, size: number | null, time: string | null, files: number | null, latest: string | null };
const at = '2026-11-18T09:37:00.000Z';
const file = (name: string): Row => ({ name, isFolder: false, size: 3, time: at, files: null, latest: null });
const folder = (name: string, files: number): Row => ({ name, isFolder: true, size: null, time: null, files, latest: null });

const engine = (answer: (name: string) => Response = () => new Response(JSON.stringify({ deleted: true }), { status: 200 })) => {
 const state = { images: [file('promo.png'), folder('drafts', 1)] as Row[], videos: [] as Row[], work: [file('brief.md')] as Row[], deletes: [] as unknown[] };
 vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input), 'http://localhost');
  if (init?.method === 'DELETE') {
   const body = JSON.parse(String(init.body)) as { name: string };
   state.deletes.push(body);
   const response = answer(body.name);
   if (response.ok) state.images = state.images.filter(row => row.name !== body.name);
   return response;
  }
  const root = url.searchParams.get('root') ?? 'work';
  const entries = root === 'images' ? state.images : root === 'videos' ? state.videos : state.work;
  return new Response(JSON.stringify({ folder: '', entries }), { status: 200, headers: { 'Content-Type': 'application/json' } });
 }));
 return state;
};
afterEach(() => { vi.unstubAllGlobals(); toast.mockClear(); });

const drawn = (language: 'en' | 'ar' = 'en') => render(<LanguageProvider language={language}>
 <div className="gw" dir={language === 'ar' ? 'rtl' : 'ltr'}><div className="details is-open">
  <AgentLibrary company="co-1" slug="rs-learning" agent="ag-1" name="Lead"/>
 </div></div>
</LanguageProvider>);

test('a file of the work folder offers a delete, and the generated folders drawn at its top offer none', async () => {
 engine();
 const screen = await drawn();
 await expect.element(screen.getByRole('button', { name: 'Delete brief.md' })).toBeVisible();
 expect([...screen.container.querySelectorAll('[aria-label^="Delete"]')].map(button => button.getAttribute('aria-label'))).toEqual(['Delete brief.md']);
});

test('a file of the generated images is deleted after the reader says yes, and the folder is read again', async () => {
 const state = engine();
 const screen = await drawn();
 await screen.getByRole('button', { name: /^Generated images/ }).click();
 await screen.getByRole('button', { name: 'Delete promo.png' }).click();
 // The question names the file and the Agent, and takes the focus on its Cancel.
 await expect.element(screen.getByText('Delete “promo.png”? It is deleted from Lead’s Library for good.')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
 expect(state.deletes).toEqual([]);
 await screen.getByRole('button', { name: 'Delete', exact: true }).click();
 await expect.element(screen.getByText('promo.png')).not.toBeInTheDocument();
 expect(state.deletes).toEqual([{ company: 'co-1', agent: 'ag-1', root: 'images', name: 'promo.png' }]);
 expect(toast).toHaveBeenCalledWith('Deleted “promo.png”');
 await expect.element(screen.getByRole('button', { name: 'Library of Lead' })).toHaveFocus();
});

test('Cancel deletes nothing and gives the focus back to the row\'s Delete', async () => {
 const state = engine();
 const screen = await drawn();
 await screen.getByRole('button', { name: /^Generated images/ }).click();
 await screen.getByRole('button', { name: 'Delete promo.png' }).click();
 await screen.getByRole('button', { name: 'Cancel' }).click();
 await expect.element(screen.getByText(/It is deleted from/)).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: 'Delete promo.png' })).toHaveFocus();
 expect(state.deletes).toEqual([]);
});

test('a file already gone when the reader says yes is not offered again: the folder is read anew', async () => {
 const state = engine(() => new Response(JSON.stringify({ error: 'agentLibraryMissing' }), { status: 404 }));
 const screen = await drawn();
 await screen.getByRole('button', { name: /^Generated images/ }).click();
 await screen.getByRole('button', { name: 'Delete promo.png' }).click();
 state.images = state.images.filter(row => row.name !== 'promo.png');
 await screen.getByRole('button', { name: 'Delete', exact: true }).click();
 await expect.element(screen.getByText('promo.png')).not.toBeInTheDocument();
 expect(screen.container.querySelector('[role="alert"]')).toBeNull();
 expect(toast).not.toHaveBeenCalled();
});

test('a delete still under way when the reader leaves the folder never asks again in another one', async () => {
 // The generated images and videos folders each hold a file called promo.png; the delete is answered only once the
 // reader has gone back to the Library and into the videos folder.
 let answer: (response: Response) => void = () => {};
 const state = engine(() => new Response(JSON.stringify({ error: 'agentLibraryUnreadable' }), { status: 503 }));
 state.videos = [file('promo.png')];
 const plain = globalThis.fetch;
 vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => init?.method === 'DELETE'
  ? (state.deletes.push(JSON.parse(String(init.body))), await new Promise<Response>(resolve => { answer = resolve; }))
  : plain(input, init)));
 const screen = await drawn();
 await screen.getByRole('button', { name: /^Generated images/ }).click();
 await screen.getByRole('button', { name: 'Delete promo.png' }).click();
 await screen.getByRole('button', { name: 'Delete', exact: true }).click();
 await screen.getByRole('button', { name: 'Library of Lead' }).click();
 await screen.getByRole('button', { name: /^Generated videos/ }).click();
 await expect.element(screen.getByRole('button', { name: 'Delete promo.png' })).toBeVisible();
 answer(new Response(JSON.stringify({ error: 'agentLibraryUnreadable' }), { status: 503 }));
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(screen.container.querySelector('.lib-confirm')).toBeNull();
 expect(screen.container.querySelector('[role="alert"]')).toBeNull();
 expect(state.deletes).toHaveLength(1);
});

test('a folder that still holds files says so, and a failure says to try again, in both languages', async () => {
 engine(name => name === 'drafts' ? new Response(JSON.stringify({ error: 'agentLibraryNotEmpty' }), { status: 409 }) : new Response(JSON.stringify({ error: 'agentLibraryUnreadable' }), { status: 503 }));
 const screen = await drawn();
 await screen.getByRole('button', { name: /^Generated images/ }).click();
 await screen.getByRole('button', { name: 'Delete drafts' }).click();
 await screen.getByRole('button', { name: 'Delete', exact: true }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('“drafts” has files in it. Delete them first.');
 await expect.element(screen.getByText('drafts', { exact: true })).toBeVisible();
 await screen.getByRole('button', { name: 'Cancel' }).click();
 await screen.getByRole('button', { name: 'Delete promo.png' }).click();
 await screen.getByRole('button', { name: 'Delete', exact: true }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('“promo.png” wasn’t deleted. Try again.');
 screen.unmount();
 const arabic = await drawn('ar');
 await arabic.getByRole('button', { name: /^الصور اللي عملها/ }).click();
 await arabic.getByRole('button', { name: 'امسح drafts' }).click();
 await expect.element(arabic.getByText('تمسح «drafts»؟ هيتمسح من مكتبة Lead ومش هيرجع تاني.')).toBeVisible();
 await arabic.getByRole('button', { name: 'امسح', exact: true }).click();
 await expect.element(arabic.getByRole('alert')).toHaveTextContent('«drafts» جواه ملفات. امسحها الأول.');
});
