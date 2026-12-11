import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import type { ComponentProps, ReactNode } from 'react';
import { LooksProvider } from '@/lib/agent-looks-client';
import { LanguageProvider } from '@/lib/i18n-client';
import { ToastHost } from '@/app/toast';
import { MadeCard } from '@/app/agent-card';
import { ComposerPlaceProvider } from '@/app/conversation-composer';
import type { MadeAgent } from '@/lib/conversations';
import type { Language } from '@/lib/i18n.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

// #2517: the "Agent made" card names the Apps the new Agent starts with and each one's state, and the Owner takes one from
// that Agent alone, through the one remove the App's page makes (POST /api/company-apps, `disconnect` with the Agent).
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/agents-test/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); });

// A fresh id each time: the browser keeps an Agent's last list for a minute (app/agent-tools-read.ts), which a case must not inherit.
let agents = 0;
const made = (apps: MadeAgent['apps']): MadeAgent => ({ id: `ag-reels-${++agents}`, connection_id: 'c-1', name: 'Reels Ideas', job: 'Ideas for Reels.', apps, fresh: false, created_at: '2026-12-04T09:00:00Z' });
const both: MadeAgent['apps'] = [{ app: 'meta-ads', state: 'sign_in' }, { app: 'klaviyo', state: 'working' }];
// The Agent's own profile as the Engine holds it, which the card reads and the removal changes.
function engine(held: Record<string, string>, { removal = true }: { removal?: boolean } = {}) {
 const posts: unknown[] = [];
 const reads: string[] = [];
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  if (init?.method === 'POST') {
   posts.push(JSON.parse(String(init.body)));
   if (!removal) return new Response('{}', { status: 502 });
   delete held[(posts.at(-1) as { app: string }).app];
   return new Response('{"status":"off"}', { status: 200 });
  }
  reads.push(url);
  if (url.includes('test=')) return new Response('{"state":"waiting"}', { status: 200 });
  return new Response(JSON.stringify({ tools: Object.entries(held).map(([key, state]) => ({ key, name: key === 'meta-ads' ? 'Meta Ads' : key === 'klaviyo' ? 'Klaviyo' : 'Canva', mark: key[0].toUpperCase(), state, use: '' })) }), { status: 200 });
 }));
 return { posts, reads };
}
function Page({ language = 'en', owner = true, children }: { language?: Language, owner?: boolean, children: ReactNode }) {
 return <div className="gw" dir={language === 'ar' ? 'rtl' : 'ltr'}><LanguageProvider language={language}><ToastHost/>
  <LooksProvider looks={{ agents: {}, removed: {} }} change={null}><ComposerPlaceProvider place={{ company: 'co-1', owner }}>{children}</ComposerPlaceProvider></LooksProvider></LanguageProvider></div>;
}
const card = () => page.getByRole('group', { name: 'Agent made: Reels Ideas' });

test('the card names each App the Agent starts with and its state, and Undo takes one from that Agent alone', async () => {
 const held = { 'meta-ads': 'waiting', klaviyo: 'connected' };
 const { posts } = engine(held);
 const agent = made(both);
 await render(<Page><MadeCard slug="agents-test" agent={agent}/></Page>);
 await expect.element(card().getByText('Apps it starts with')).toBeVisible();
 await expect.element(card().getByText('Meta Ads')).toBeVisible();
 await expect.element(card().getByText('Waits for a sign-in')).toBeVisible();
 await expect.element(card().getByText('Connected')).toBeVisible();
 await card().getByRole('button', { name: 'Take Meta Ads away from Reels Ideas' }).click();
 expect(posts).toEqual([{ company: 'co-1', agent: agent.id, app: 'meta-ads', action: 'disconnect' }]);
 await expect.element(card().getByText('Taken away')).toBeVisible();
 await expect.element(page.getByText('Meta Ads taken away from Reels Ideas')).toBeVisible();
 expect(card().getByRole('button', { name: 'Take Meta Ads away from Reels Ideas' }).elements()).toEqual([]);
 // The other App is untouched and still offers its Undo.
 await expect.element(card().getByRole('button', { name: 'Take Klaviyo away from Reels Ideas' })).toBeVisible();
});

test('an App the Agent no longer has reads as taken away when the card is drawn again, with no Undo', async () => {
 engine({ klaviyo: 'connected' });
 await render(<Page><MadeCard slug="agents-test" agent={made(both)}/></Page>);
 await expect.element(card().getByText('Taken away')).toBeVisible();
 expect(card().getByRole('button', { name: 'Take Meta Ads away from Reels Ideas' }).elements()).toEqual([]);
 await expect.element(card().getByRole('button', { name: 'Take Klaviyo away from Reels Ideas' })).toBeVisible();
});

test('an App switched off for the Agent reads taken away with no Undo, and only the Apps the card names are tested', async () => {
 const { reads } = engine({ 'meta-ads': 'checking', klaviyo: 'turnedOff', canva: 'checking' });
 await render(<Page><MadeCard slug="agents-test" agent={made(both)}/></Page>);
 await expect.element(card().getByText('Taken away')).toBeVisible();
 expect(card().getByRole('button', { name: 'Take Klaviyo away from Reels Ideas' }).elements()).toEqual([]);
 await expect.element(card().getByRole('button', { name: 'Take Meta Ads away from Reels Ideas' })).toBeVisible();
 await expect.element(card().getByText('Waits for a sign-in')).toBeVisible();
 expect(reads.filter(url => url.includes('test=')).map(url => new URL(url, 'http://x').searchParams.get('test'))).toEqual(['meta-ads']);
});

test('a person whose Role may not change Apps sees the list without Undo', async () => {
 engine({ 'meta-ads': 'waiting', klaviyo: 'connected' });
 await render(<Page owner={false}><MadeCard slug="agents-test" agent={made(both)}/></Page>);
 await expect.element(card().getByText('Meta Ads')).toBeVisible();
 await expect.element(card().getByText('Waits for a sign-in')).toBeVisible();
 expect(card().getByRole('button', { name: /Take .* away/ }).elements()).toEqual([]);
});

test('a removal the Engine refuses keeps the App and says so', async () => {
 const { posts } = engine({ 'meta-ads': 'waiting', klaviyo: 'connected' }, { removal: false });
 await render(<Page><MadeCard slug="agents-test" agent={made(both)}/></Page>);
 await card().getByRole('button', { name: 'Take Meta Ads away from Reels Ideas' }).click();
 await expect.element(card().getByRole('alert')).toHaveTextContent('Meta Ads may not have been taken away. Check it, then try again.');
 expect(posts).toHaveLength(1);
 await expect.element(card().getByRole('button', { name: 'Take Meta Ads away from Reels Ideas' })).toBeVisible();
});

test('an Agent made with no App says nothing about Apps and reads nothing', async () => {
 const { reads } = engine({});
 await render(<Page><MadeCard slug="agents-test" agent={made([])}/></Page>);
 await expect.element(card().getByText('Job')).toBeVisible();
 expect(card().getByText('Apps it starts with').elements()).toEqual([]);
 expect(document.querySelector('.ac-apps')).toBeNull();
 expect(reads).toEqual([]);
});

test('a card drawn under no place gives the tool\'s own answer, with no read and no Undo', async () => {
 const { reads } = engine({});
 await render(<div className="gw"><LanguageProvider language="en"><LooksProvider looks={{ agents: {}, removed: {} }} change={null}><MadeCard slug="agents-test" agent={made(both)}/></LooksProvider></LanguageProvider></div>);
 await expect.element(card().getByText('Meta Ads')).toBeVisible();
 await expect.element(card().getByText('Waits for a sign-in')).toBeVisible();
 expect(reads).toEqual([]);
 expect(card().getByRole('button', { name: /Take .* away/ }).elements()).toEqual([]);
});

test('in Arabic the Apps, their states and Undo are worded as the Arabic catalogue words them', async () => {
 const held = { 'meta-ads': 'waiting', klaviyo: 'connected' };
 const { posts } = engine(held);
 await render(<Page language="ar"><MadeCard slug="agents-test" agent={made(both)}/></Page>);
 const arCard = page.getByRole('group', { name: 'وكيل اتعمل: Reels Ideas' });
 await expect.element(arCard.getByText('التطبيقات اللي بيبدأ بيها')).toBeVisible();
 await expect.element(arCard.getByText('مستني الدخول')).toBeVisible();
 await arCard.getByRole('button', { name: 'شيل Meta Ads من Reels Ideas' }).click();
 expect(posts).toHaveLength(1);
 await expect.element(arCard.getByText('اتشال', { exact: true })).toBeVisible();
});
