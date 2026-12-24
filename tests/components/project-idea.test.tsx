import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { ProjectsProvider, useProjects, type Placed } from '@/app/projects';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => vi.unstubAllGlobals());

// The panel of a project's idea, IDEA.md, which saves as it is typed: what was typed is never lost with the panel, and
// never replaces words somebody else saved meanwhile.
const project = { id: 'p_1', name: 'Launch', folder: 'launch', color: null, agent: 'ag-1', agentName: 'Mira', conversations: [], hidden: false } as unknown as Placed;
const Open = () => { const projects = useProjects(); return <button type="button" onClick={() => projects?.openIdea(project)}>Open it</button>; };
// `file` is IDEA.md; `down` leaves a save with no answer, and `kept` has it land all the same.
async function opened(file: { text: string | null }, network: { down?: boolean; kept?: boolean }) {
 const saves = vi.fn();
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (init?.method === 'POST') {
   const body = JSON.parse(String(init.body)) as { text: string; was?: string | null };
   saves(body.text);
   const free = body.was === file.text || file.text === body.text;
   if (free && (!network.down || network.kept)) file.text = body.text;
   if (network.down) throw new TypeError('Failed to fetch');
   return free ? Response.json({ saved: true }) : Response.json({ error: 'projectIdeaChanged' }, { status: 409 });
  }
  if (url.includes('intent=idea')) return Response.json({ text: file.text ?? '', exists: file.text !== null });
  return Response.json({ agents: [] });
 });
 const screen = await render(<ProjectsProvider company="co-p" slug="rs" person="p-1"><Open/></ProjectsProvider>);
 await screen.getByRole('button', { name: 'Open it' }).click();
 return { screen, saves, box: screen.getByRole('textbox', { name: 'IDEA.md' }), close: screen.getByRole('button', { name: 'Close the idea' }) };
}

test('a save that fails as the panel closes keeps it open with the words, and closing again saves them once the network is back', async () => {
 const file = { text: 'Old.' as string | null }; const network = { down: true };
 const { screen, box, close } = await opened(file, network);
 await box.fill('Reels first.');
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByText('Not saved. It saves again as you type.')).toBeVisible();
 await expect.element(box).toHaveValue('Reels first.');
 await box.fill('Reels first, then posts.');
 network.down = false;
 await close.click();
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 expect(file.text).toBe('Reels first, then posts.');
});

test('words saved by somebody else meanwhile are not replaced, and the panel says so and keeps what was typed', async () => {
 const file = { text: 'Old.' as string | null };
 const { screen, box, close } = await opened(file, {});
 await expect.element(box).toHaveValue('Old.');
 file.text = 'The Agent wrote this.';
 await box.fill('Mine.');
 await expect.element(screen.getByText('The idea changed meanwhile, so your words aren’t saved. Copy them, then close it and open it again.')).toBeVisible();
 await expect.element(box).toHaveValue('Mine.');
 expect(file.text).toBe('The Agent wrote this.');
 await close.click();
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
});

test('a save that landed with its answer lost is not taken for somebody else’s', async () => {
 const file = { text: null as string | null }; const network = { down: true, kept: true };
 const { screen, saves, box } = await opened(file, network);
 await screen.getByRole('button', { name: 'Write it yourself' }).click();
 await box.fill('First.');
 await expect.element(screen.getByText('Not saved. It saves again as you type.')).toBeVisible();
 expect(file.text).toBe('First.');
 network.down = false;
 await box.fill('First, then more.');
 await expect.element(screen.getByText('Saved', { exact: true })).toBeVisible();
 expect(file.text).toBe('First, then more.');
 expect(saves.mock.calls.map(call => call[0] as string)).toEqual(['First.', 'First, then more.', 'First, then more.']);
});
