import { useState, type ReactNode, type RefObject, type UIEvent } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import type { ConversationMessage } from '@/lib/conversations';
import { useReaderPlace } from '@/app/conversation/scroll-place';
import { useTeamPlace } from '@/app/c/[slug]/team/[agent]/team-place';
import '@/app/globals.css';

// #5339: a chat left partway up stood at its end again when the reader came back from another. It opens where they left it, unless
// something in it is new, in a private chat and in a Team chat: each chat's own hook over 40 messages of its 100, 40px each.
const now = vi.hoisted(() => ({ search: '', marked: false }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(now.search) }));
vi.mock('@/app/sidebar-live', () => ({ useAgentState: () => 'idle', useSidebarTabs: () => undefined, useSidebarTeam: () => now.marked ? { 'chat-1': 'new' } : {}, useSidebarChats: () => [{ id: 'chat-1', at: '', title: '', unread: now.marked }] }));
afterEach(() => { now.search = ''; now.marked = false; });

type Chat = { chat: string, last: number, first: number, asked: number[], read?: boolean };
type Place = { box: RefObject<HTMLDivElement | null>, scrolled: (event: UIEvent<HTMLElement>) => void, newest: () => void };
// A private chat's numbers follow no order.
const numbered = (at: number) => at * 7919 % 1000 + 1;
const messages = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, at) => ({ id: numbered(first + at), author: (first + at) % 2 ? 'agent' : 'person', body: `Message ${first + at}` }) as unknown as ConversationMessage);
// What an older page brings rises into its place, as the app's own messages do.
const rise = (turn: HTMLLIElement | null) => { turn?.animate({ transform: ['translateY(4px)', 'none'] }, 200); };
const Drawn = ({ box, scrolled, newest, from, first, last }: Place & Pick<Chat, 'first' | 'last'> & { from: number }) => <><button type="button" onClick={newest}>To the newest</button>
 <div ref={box} className="transcript" onScroll={scrolled} style={{ height: 300, overflowY: 'auto', width: 600 }}><div><ol className="turns" style={{ listStyle: 'none', margin: 0, padding: 0 }}>{messages(first, last).map(({ id, author, body }, at) => <li key={id} ref={first + at < from ? rise : undefined} style={{ height: 40 }} {...{ [author === 'person' ? 'data-prompt' : 'data-reply']: id }}>{body}</li>)}</ol></div></div></>;
// An older page: 20 messages before the first drawn, once a moment has gone.
const useOlder = ({ first: from, asked }: Chat) => {
 const [first, setFirst] = useState(from), [older, setOlder] = useState(false);
 const read = async () => { asked.push(first); setOlder(true); await new Promise(done => setTimeout(done, 30)); setFirst(first - 20); setOlder(false); return true; };
 return { first, older, read };
};
const run = { reply: '', view: null, thought: null, asking: null } as unknown as Parameters<typeof useReaderPlace>[0]['run'];
function Private(props: Chat) {
 const { first, older, read } = useOlder(props); const drawn = messages(first, props.last);
 const engine = { page: { messages: drawn, nextOffset: first }, hasMore: first > 1, older, moreFailed: false, more: read, answered: props.read } as unknown as Parameters<typeof useReaderPlace>[0]['engine'];
 return <Drawn {...useReaderPlace({ chat: props.chat, engine, run, messages: drawn, placeholder: false })} from={props.first} first={first} last={props.last}/>;
}
function Team(props: Chat) {
 const { first, older, read } = useOlder(props);
 const { hold, ...place } = useTeamPlace({ agent: props.chat, oldest: first, last: numbered(props.last), count: props.last - first + 1, read: props.read, rows: `${props.last - first}`, sent: 0, gone: false, earlier: first > 1 && !older ? filling => { hold(filling); void read(); } : null });
 return <Drawn {...place} from={props.first} first={first} last={props.last}/>;
}

const frames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
for (const [name, Of] of [['a private chat', Private], ['a Team chat', Team]] as [string, (props: Chat) => ReactNode][]) {
 // A chat of its own for each test: the page remembers for as long as it lives.
 let nth = 0;
 const visit = async (more: Partial<Chat> = {}) => {
  const asked: number[] = [], props = { chat: `${name}-${nth}`, first: 61, last: 100, ...more, asked };
  const screen = await render(<Of {...props}/>), view = screen.container.querySelector<HTMLElement>('.transcript')!;
  const at = () => { const top = view.getBoundingClientRect().top, one = [...view.querySelectorAll('li')].find(turn => turn.getBoundingClientRect().bottom > top)!; return `${one.textContent} ${Math.round(one.getBoundingClientRect().top - top)}`; };
  // Told at once, as a person's own scroll is (team-chat-place.test.tsx).
  return { screen, view, asked, at, drawnAt: at(), fromEnd: () => Math.round(view.scrollHeight - view.scrollTop - view.clientHeight), to: async (top: number) => { view.scrollTop = top; view.dispatchEvent(new Event('scroll')); await frames(); } };
 };
 const leftAt = async (top: number, more: Partial<Chat> = {}, hidden = false) => { nth++; const chat = await visit(more); await frames(); expect(chat.fromEnd()).toBe(0); await chat.to(top); const at = chat.at(); if (hidden) { chat.view.style.display = 'none'; await frames(); } await chat.screen.unmount(); return at; };

 test(`${name} left partway up opens there again, and one left at its end at its end`, async () => {
  // The page that goes can be hidden before it is told, as a slow machine does it.
  const at = await leftAt(810, {}, true);
  expect(at).toBe('Message 81 -10');
  let back = await visit(); expect(back.drawnAt, 'as it is drawn').toBe(at);
  await frames(); expect(back.at()).toBe(at); expect(back.asked).toEqual([]);
  // Left again untouched, it is still the place; at the end, there is none.
  await back.screen.unmount(); back = await visit(); expect(back.drawnAt).toBe(at);
  await back.to(back.view.scrollHeight); await back.screen.unmount();
  back = await visit(); expect(back.fromEnd()).toBe(0);
 });

 test(`${name} somebody wrote in since, or marked in the side panel, opens at its end`, async () => {
  await leftAt(810); let back = await visit({ last: 101 }); expect(back.fromEnd()).toBe(0);
  await back.screen.unmount();
  nth++; now.marked = false; const chat = 'chat-1'; await leftAt(810, { chat }); now.marked = true;
  back = await visit({ chat }); expect(back.fromEnd()).toBe(0);
 });

 // What is drawn first is what the browser kept; the chat's own read, and what was written since, come after it (#5395).
 test(`${name} put back where it was left goes to its end when its own read then brings something new, unless its reader scrolled`, async () => {
  const older = await leftAt(300, { first: 21 }); let back = await visit({ read: false }); await expect.poll(back.at).toBe(older); await frames();
  const answers = async (last: number) => { await back.screen.rerender(<Of chat={`${name}-${nth}`} first={61} last={last} read asked={back.asked}/>); await frames(); };
  await answers(101); expect(back.fromEnd()).toBe(0);
  await back.screen.unmount();
  // Nothing new in it: they stay, also when something is written after.
  const at = await leftAt(810); back = await visit({ read: false }); await frames(); await answers(100); expect(back.at()).toBe(at);
  await answers(101); expect(back.at()).toBe(at);
  await back.screen.unmount();
  // Their own scroll before the read answers is theirs.
  await leftAt(810); back = await visit({ read: false }); await frames(); await back.to(600); const own = back.at(); await answers(101); expect(back.at()).toBe(own);
 });

 test(`${name} opened at one of its messages is left to that, and "to the newest" goes there`, async () => {
  await leftAt(810); now.search = 'message=70'; let back = await visit(); expect(back.fromEnd()).toBe(0);
  await back.screen.unmount(); now.search = '';
  await leftAt(810); back = await visit(); await back.screen.getByRole('button').click(); expect(back.fromEnd()).toBe(0);
 });

 test(`${name} left at a message of an older page reads the pages before, once each, and lands on it`, async () => {
  const at = await leftAt(300, { first: 21 }); expect(at).toBe('Message 28 -20');
  let back = await visit(); await expect.poll(back.at).toBe(at); await frames(); expect(back.at()).toBe(at);
  expect(back.asked.slice(0, 2)).toEqual([61, 41]); expect(new Set(back.asked).size).toBe(back.asked.length);
  await back.screen.unmount();
  // A reader who scrolls while it is on its way stays where they are.
  back = await visit(); await back.to(1000); const own = back.at(); await expect.poll(() => back.view.querySelectorAll('li').length).toBeGreaterThan(40); await frames(); expect(back.at()).toBe(own);
 });
}
