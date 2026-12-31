import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import NewChat from '@/app/c/[slug]/chat/[[...agent]]/new-chat';
import { readyRoles } from '@/lib/ready-roles';
import '@/app/globals.css';
import '@/app/shell.css';

// #4909: what only the Engine can say of a new chat (the provider's limit, no model at all) is read by the browser after the
// chat is drawn, each on its own, and takes its place above the box without moving it, its words or its focus.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/chat', useSearchParams: () => new URLSearchParams(), useSelectedLayoutSegments: () => ['chat'] }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn<(text: string) => void>() }));
vi.mock('@/app/toast', () => ({ toast }));

const parts = ['providerLimits', 'hasModel', 'roleMarks'] as const;
let asked: string[] = [];
let answer: Record<string, (data: object) => void> = {};
let kept: Record<string, object> = {};
beforeEach(() => {
 asked = []; answer = {}; kept = {}; toast.mockReset();
 vi.stubGlobal('fetch', (url: unknown, init?: RequestInit) => {
  const query = new URL(String(url), 'http://app.test').searchParams; const part = query.get('part');
  if (!parts.some(name => name === part)) return Promise.resolve(Response.json({}));
  if (query.get('kept') === '1') return Promise.resolve(Response.json(kept[part!] ? { kept: true, data: kept[part!], readAt: 1 } : { kept: false }));
  asked.push(part!);
  // Given up as a browser's own request is, so a chat that left holds no place in the queue the next one reads through.
  return new Promise<Response>((resolve, reject) => { answer[part!] = data => resolve(Response.json({ data, readAt: Date.now() })); init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))); });
 });
});
const address = location.href;
afterEach(() => { vi.unstubAllGlobals(); history.replaceState(history.state, '', address); });

const lead = { id: 'ag-1', connection_id: 'c-1', name: 'Lead', main: true };
// First run's flag is in the address too, as on the page it lands on: its notice is said only while it is (#5368).
const chat = (company: string, more: Partial<ComponentProps<typeof NewChat>> = {}) => page.viewport(1440, 900).then(() => { if (more.first) history.replaceState(history.state, '', `?first=${more.first}`); return render(<div className="gw" style={{ height: 900 }}>
 <NewChat slug="pq-learning" company={company} agent={lead} details={null} writer owner readAt={1} empty={{ state: 'known', example: null }} {...more}/></div>); });
const limit = () => document.querySelector('[data-provider-limit]');
const noModel = () => document.querySelector('[data-no-model]');

test('each line comes when its own answer lands, and the box keeps its words, its place and the focus', async () => {
 const screen = await chat('co-lines');
 const box = screen.getByRole('textbox', { name: 'Message' });
 await box.fill('Plan the launch');
 await expect.poll(() => [...asked].sort()).toEqual(['hasModel', 'providerLimits']);
 expect([limit(), noModel()]).toEqual([null, null]);
 const at = box.element().getBoundingClientRect().toJSON();
 answer.providerLimits({ state: 'found', limits: { 'openai-codex': null } });
 await expect.poll(limit).not.toBeNull();
 expect(noModel()).toBeNull();
 answer.hasModel({ state: 'found', has: false });
 await expect.poll(noModel).not.toBeNull();
 await expect.element(box).toHaveFocus();
 await expect.element(box).toHaveValue('Plan the launch');
 expect(box.element().getBoundingClientRect().toJSON()).toEqual(at);
 await userEvent.keyboard(' now');
 await expect.element(box).toHaveValue('Plan the launch now');
});

test('a read that could not tell draws no line, and a Viewer, who has no box, asks for none', async () => {
 const screen = await chat('co-unread');
 await expect.poll(() => asked.length).toBe(2);
 answer.providerLimits({ state: 'failed' }); answer.hasModel({ state: 'failed' });
 await new Promise(resolve => setTimeout(resolve, 100));
 expect([limit(), noModel()]).toEqual([null, null]);
 await screen.unmount();
 asked = [];
 await chat('co-viewer', { writer: false });
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(asked).toEqual([]);
});

test('a limit or a missing model kept from an earlier read is not said before this page\'s own read, nor once that fails', async () => {
 kept = { providerLimits: { state: 'found', limits: { 'openai-codex': null } }, hasModel: { state: 'found', has: false } };
 await chat('co-kept');
 await expect.poll(() => asked.length).toBe(2);
 await new Promise(resolve => setTimeout(resolve, 100));
 expect([limit(), noModel()]).toEqual([null, null]);
 answer.providerLimits({ state: 'failed' }); answer.hasModel({ state: 'failed' });
 await new Promise(resolve => setTimeout(resolve, 100));
 expect([limit(), noModel()]).toEqual([null, null]);
});

test('first run is told all is set only once the Engine says there is a model', async () => {
 const set = await chat('co-first', { first: 'alone' });
 await expect.poll(() => asked).toContain('hasModel');
 expect(toast).not.toHaveBeenCalled();
 answer.hasModel({ state: 'found', has: true });
 await expect.poll(() => toast.mock.calls.length).toBe(1);
 await set.unmount(); toast.mockReset(); asked = [];
 await chat('co-first-none', { first: 'alone' });
 await expect.poll(() => asked).toContain('hasModel');
 answer.hasModel({ state: 'found', has: false });
 await expect.poll(noModel).not.toBeNull();
 expect(toast).not.toHaveBeenCalled();
});

test('first run is not told all is set by a read that could not tell', async () => {
 await chat('co-first-failed', { first: 'alone' });
 await expect.poll(() => asked).toContain('hasModel');
 answer.hasModel({ state: 'failed' });
 // The read is asked again after its pause, and only its answer lets first run say it.
 await expect.poll(() => asked.filter(part => part === 'hasModel').length, { timeout: 8000 }).toBe(2);
 expect(toast).not.toHaveBeenCalled();
 answer.hasModel({ state: 'found', has: true });
 await expect.poll(() => toast.mock.calls.length).toBe(1);
});

// #4971: a Company whose Engine cannot say (none runs yet, or its key space is not made) still has a workspace that is ready.
test('first run says it once when the read asked again could not tell either, and its flag leaves the address', async () => {
 await chat('co-first-unread', { first: 'alone' });
 await expect.poll(() => asked).toContain('hasModel');
 answer.hasModel({ state: 'failed' });
 await expect.poll(() => asked.filter(part => part === 'hasModel').length, { timeout: 8000 }).toBe(2);
 expect(toast).not.toHaveBeenCalled();
 expect(location.search).toBe('?first=alone');
 answer.hasModel({ state: 'failed' });
 await expect.poll(() => toast.mock.calls.length).toBe(1);
 expect(location.search).toBe('');
 expect(noModel()).toBeNull();
});

// #5784: the roles already asked for are the Engine's to say, so the gallery's marks are read here too, for both ways a new chat opens.
test('the gallery opens with no role to add until the roles already asked for are read, and a read that failed holds none back', async () => {
 const gallery = { company: 'PQ Learning', person: 'p-1', roles: readyRoles(false) };
 const screen = await chat('co-marks', { gallery, newAgent: true });
 const add = screen.getByRole('button', { name: 'Add SEO content writer' });
 await expect.element(add).toBeDisabled();
 await expect.poll(() => asked).toContain('roleMarks');
 answer.roleMarks({ state: 'found', marks: { writer: { state: 'asked', conversation: 'conv-1' } } });
 await expect.element(screen.getByText('Asked')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Add Meta ads manager' })).toBeEnabled();
 await screen.unmount(); asked = [];
 const unread = await chat('co-marks-unread', { gallery, newAgent: true });
 await expect.poll(() => asked).toContain('roleMarks');
 answer.roleMarks({ state: 'failed' });
 await expect.element(unread.getByRole('button', { name: 'Add SEO content writer' })).toBeEnabled();
 await unread.unmount(); asked = [];
 await chat('co-no-gallery');
 await expect.poll(() => asked.length).toBe(2);
 expect(asked, 'a chat with no gallery asks for none').not.toContain('roleMarks');
});
