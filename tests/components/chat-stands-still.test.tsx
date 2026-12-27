import { afterEach, expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { cdp, userEvent } from 'vitest/browser';
// Gives cdp() Playwright's session type (its send), as the config's provider does at run time.
import type {} from '@vitest/browser-playwright';
import type { ComponentProps, ReactNode, RefObject, UIEvent } from 'react';
import { AgentBubble } from '@/app/agent-reply';
import { useReaderPlace } from '@/app/conversation/scroll-place';
import { useTeamPlace } from '@/app/c/[slug]/team/[agent]/team-place';
import '@/app/globals.css';

// #5328: an answer being written slid the text from under the hand: a line drawn over took three paragraphs, and a message's
// menu rode off the screen. The text stands still while it is in the reader's hand, in a private chat and in a Team chat, and
// follows its end again once let go. Each chat's own hook over an answer that grows by a paragraph at each render.
afterEach(() => { getSelection()?.removeAllRanges(); });

type Chat = { box: RefObject<HTMLDivElement | null>, scrolled: (event: UIEvent<HTMLElement>) => void, newest: () => void };
type Drawn = { count: number, open?: boolean, own?: number };
const said = (count: number) => Array.from({ length: count }, (_, at) => `Paragraph ${at + 1} of the answer, about one week of the plan.`);
function Transcript({ box, scrolled, newest, count, open = false }: Drawn & Chat): ReactNode {
 return <><button type="button" onClick={newest}>To my message</button><div ref={box} className="transcript" onScroll={scrolled} style={{ height: 300, overflowY: 'auto', width: 700 }}><div>
  <button type="button" aria-haspopup="menu" aria-expanded={open}>More</button><ol className="turns" style={{ listStyle: 'none', margin: 0, padding: 0 }}>{said(count).map(words => <li key={words} style={{ height: 40 }}>{words}</li>)}</ol></div></div></>;
}
type Place = Parameters<typeof useReaderPlace>[0];
const engine = { page: { messages: [{}], nextOffset: 1 }, hasMore: false, older: false, moreFailed: false, more: async () => false } as unknown as Place['engine'];
function Private(props: Drawn) {
 const run = { reply: said(props.count).join('\n'), view: null, thought: null, asking: null } as unknown as Place['run'];
 const { box, scrolled, newest } = useReaderPlace({ engine, run, messages: [], placeholder: false });
 return <Transcript {...props} box={box} scrolled={scrolled} newest={newest}/>;
}
function Team(props: Drawn) {
 const { box, scrolled, newest } = useTeamPlace({ oldest: 1, rows: `${props.count}`, sent: props.own ?? 0, gone: false, earlier: null });
 return <Transcript {...props} box={box} scrolled={scrolled} newest={newest}/>;
}

async function chat(Of: (props: Drawn) => ReactNode) {
 const now = { count: 20, open: false }; const screen = await render(<Of {...now}/>); const view = screen.container.querySelector<HTMLElement>('.transcript')!;
 const fromEnd = () => Math.round(view.scrollHeight - view.scrollTop - view.clientHeight);
 const drawn = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
 await expect.poll(fromEnd).toBe(0);
 return { screen, view, fromEnd, topOf: (at: number) => Math.round([...view.querySelectorAll('li')][at - 1].getBoundingClientRect().top),
  // More of the answer comes.
  writes: async (paragraphs: number, more: Partial<ComponentProps<typeof Team>> = {}) => { Object.assign(now, more); now.count += paragraphs; await screen.rerender(<Of {...now}/>); await drawn(); } };
}

// The text being written is drawn anew with each word, which let go of the words chosen in it.
for (const [name, words, chosen] of [['a paragraph', 'We open with one post about the winter menu and', 'one post about'], ['an Arabic paragraph with a name in it', 'نبدأ بمنشور واحد عن حملة Google Ads في', 'واحد عن حملة Google'],
 ['bold words', '**We open with one post about** the winter', 'one post about'], ['code', '```\nutm_source=instagram utm_medium=story\nutm', 'instagram utm_medium']] as const)
 test(`words chosen in ${name} still being written stay chosen, and once the answer is stored too`, async () => {
  const drawn = (text: string, writing = true) => <AgentBubble text={text} c={key => key} writing={writing}/>;
  const screen = await render(drawn(words)); const bubble = screen.container.querySelector('.bubble')!;
  const spot = (letter: number): [Node, number] => { const texts = document.createTreeWalker(bubble, NodeFilter.SHOW_TEXT); let left = letter; for (;;) { const node = texts.nextNode() as Text; if (node.parentElement!.closest('button, .mdblock__h')) continue; if (left <= node.length) return [node, left]; left -= node.length; } };
  const from = [...document.querySelectorAll('.bubble code, .bubble p')].map(part => part.textContent).join('').indexOf(chosen);
  getSelection()!.setBaseAndExtent(...spot(from), ...spot(from + chosen.length)); expect(getSelection()!.toString()).toBe(chosen);
  let text: string = words; for (const word of [' two', ' **stories**', ' more', '\n\nThen']) { text += word; await screen.rerender(drawn(text)); expect(getSelection()!.toString()).toBe(chosen); }
  await screen.rerender(drawn(text, false)); expect(getSelection()!.toString()).toBe(chosen); expect(screen.container.textContent).toContain('stories');
  // A press that went down in the last line, not drawn over anything yet, stays where it went down.
  const last = [...bubble.querySelectorAll('p, code')].at(-1)!.lastChild!; getSelection()!.collapse(last, 3); await screen.rerender(drawn(`${text} we rest`));
  expect([getSelection()!.anchorNode === last, getSelection()!.anchorOffset]).toEqual([true, 3]); expect(last.textContent).toMatch(/Then we rest$/);
 });

const chats: [string, (props: Drawn) => ReactNode][] = [['a private chat', Private], ['a Team chat', Team]];

for (const [name, Of] of chats) {
 test(`${name}: words chosen while the answer is written stay where they are, and once let go the reader is at the end and follows`, async () => {
  const { view, fromEnd, topOf, writes } = await chat(Of);
  const at = topOf(18), words = view.querySelectorAll('li')[17].firstChild!;
  getSelection()!.setBaseAndExtent(words, 0, words, 12); await writes(3);
  expect(getSelection()!.toString()).toBe('Paragraph 18'); expect(topOf(18)).toBe(at);
  getSelection()!.removeAllRanges(); await expect.poll(fromEnd).toBe(0);
  await writes(2); expect(fromEnd()).toBe(0);
  // Words chosen elsewhere on the page, in no answer, hold nothing.
  getSelection()!.selectAllChildren(document.querySelector('button')!); await writes(2); expect(fromEnd()).toBe(0);
 });

 test(`${name}: a message's menu stays where it was opened, and one kept open for long leaves the reader where they are`, async () => {
  const { fromEnd, topOf, writes } = await chat(Of);
  await writes(0, { open: true }); const at = topOf(18);
  await writes(3); expect(topOf(18)).toBe(at);
  await writes(0, { open: false }); await userEvent.keyboard('{Escape}'); await expect.poll(fromEnd).toBe(0);
  await writes(0, { open: true }); const later = topOf(20);
  await writes(8); await writes(0, { open: false }); await userEvent.keyboard('{Escape}'); await writes(1);
  expect(topOf(20)).toBe(later); expect(fromEnd()).toBeGreaterThan(240);
 });

 // #5358: a finger's click comes some frames after the finger is up. Let go in between, the text slid, and the click landed on another message.
 test(`${name}: the text stands still under a press until its click, and one that ends with none lets go too`, async () => {
  const { view, fromEnd, topOf, writes } = await chat(Of);
  const words = view.querySelectorAll('li')[17];
  const says = (type: string, on: EventTarget = words) => on.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, pointerType: 'touch', button: 0 }));
  const at = topOf(18);
  says('pointerdown'); await writes(1); expect(topOf(18), 'the finger is down').toBe(at);
  says('pointerup'); await writes(1); expect(topOf(18), 'the finger is up, and its click is on its way').toBe(at);
  says('click'); await expect.poll(fromEnd).toBe(0);
  for (const ends of ['pointerup', 'pointercancel', 'contextmenu']) {
   const then = topOf(20); says('pointerdown'); await writes(1); expect(topOf(20)).toBe(then);
   // A press elsewhere on the page meanwhile keeps this one's end.
   says(ends); says('pointerdown', document.body); await writes(1); expect(topOf(20), `${ends}, and its click may still come`).toBe(then);
   await expect.poll(fromEnd, { message: `${ends} and no click` }).toBe(0);
  }
  says('pointerdown', view); await writes(1); expect(fromEnd(), 'a press on its scrollbar').toBe(0);
 });

 test(`${name}: what a finger's tap opens at the end is in sight at once, with no other press`, async () => {
  const { view, fromEnd } = await chat(Of);
  const last = [...view.querySelectorAll<HTMLElement>('li')].at(-1)!; const tapped = new Promise(done => last.addEventListener('click', done, { once: true }));
  last.addEventListener('click', () => { last.style.height = '80px'; }, { once: true });
  const box = last.getBoundingClientRect(); const frame = window.frameElement?.getBoundingClientRect();
  const touchPoints = [{ x: box.x + 40 + (frame?.x ?? 0), y: box.y + 10 + (frame?.y ?? 0) }];
  await cdp().send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
  await cdp().send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await tapped; await expect.poll(fromEnd).toBe(0); expect(last.offsetHeight).toBe(80);
 });

 test(`${name}: an answer nobody touches is followed; a reader who scrolled up is left where they are until a message of their own`, async () => {
  const { screen, view, fromEnd, topOf, writes } = await chat(Of);
  await writes(3); expect(fromEnd()).toBe(0);
  view.scrollTop -= 400; await writes(0); const at = topOf(8); await writes(2); expect(topOf(8)).toBe(at);
  if (Of === Team) await writes(1, { own: 1 }); else { await screen.getByRole('button', { name: 'To my message' }).click(); await writes(1); }
  expect(fromEnd()).toBe(0); await writes(2); expect(fromEnd()).toBe(0);
 });
}
