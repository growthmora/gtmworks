import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useState } from 'react';
import { render } from 'vitest-browser-react';
import { commands, page, userEvent } from 'vitest/browser';
import { AgentPage, PageTalkPlace } from '@/app/agent-made-page';
import { pageDocument } from '@/lib/agent-made-page.mjs';
import { pressMost } from '@/lib/page-press.mjs';
import { ToastHost } from '@/app/toast';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

declare module 'vitest/browser' { interface BrowserCommands { inAgentPage: (selector: string, act?: { key?: string, hold?: number, hover?: true, tap?: number }) => Promise<boolean> } }
vi.mock('next/navigation', () => ({ usePathname: () => '/c/pq-learning/chat' }));

// #4565: a page an Agent made, in a real browser: its height, colours and font; a press on its button, which is one message;
// everything its scripts try instead of a press; and a spot marked on it by the pointer and by the keyboard. What it cannot
// read or ask for is components/reply-cards.test.tsx's.
const c = (key: string, ...values: unknown[]) => [key, ...values].join(' ');
const pressed: [string, string][] = [];
const heard: Record<string, unknown>[] = [];
const listen = (event: MessageEvent) => { if (event.data?.told) heard.push(event.data); };
beforeEach(() => { pressed.length = 0; heard.length = 0; window.addEventListener('message', listen); });
afterEach(() => window.removeEventListener('message', listen));
const press = (words: string, of: string) => { pressed.push([words, of]); return null; };
// The page tells the test what it found, past every frame above it: the message gtmworks never hears.
const tell = 'const tell = what => { for (let up = parent; ; up = up.parent) { up.postMessage({ told: true, ...what }, "*"); if (up === up.parent) break; } };';
const drawn = (html: string, more: Partial<Parameters<typeof AgentPage>[0]> = {}, talk = { press }) => <div className="gw" style={{ width: 520 }}>
 <button>Outside</button><PageTalkPlace value={talk}><AgentPage html={html} title="Plan" name="plan.html" c={c} {...more}/></PageTalkPlace><ToastHost/></div>;
// A test first looks into a page, or presses in it, once the page says it has loaded (#5914): a poll that did both had
// expect.poll's own second for drawing two sandboxed frames and for a real press, which a busy runner takes longer over.
const firstDraw = { timeout: 10000 };
const loaded = `<script>addEventListener("load", () => { ${tell} tell({ loaded: true }); })</script>`;
const isDrawn = () => expect.poll(() => heard.some(one => one.loaded), { ...firstDraw, message: 'the page is drawn' }).toBe(true);
const draw = async (html: string, ...more: Parameters<typeof drawn> extends [string, ...infer More] ? More : never) => { heard.length = 0; const screen = await render(drawn(html + loaded, ...more)); await isDrawn(); return screen; };
const height = () => Math.round(document.querySelector('iframe.apage')!.getBoundingClientRect().height);
const waited = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

test('a page is as tall as its content up to a limit, wherever its height comes from, and follows it as it changes', async () => {
 await page.viewport(900, 1000);
 const tall = async (html: string, want: number | ((seen: number) => boolean)) => { document.body.replaceChildren(); await draw(html); await expect.poll(() => typeof want === 'number' ? height() : want(height()), { message: html }).toBe(typeof want === 'number' ? want : true); };
 await tall('<div style="height:150px">x</div>', 150);
 await tall('<div style="height:5000px">x</div>', 640);
 await tall('<div id="a" style="height:80px"></div><script>setTimeout(() => { a.style.height = "410px"; setTimeout(() => { a.style.height = "95px"; }, 1000); }, 200)</script>', 410);
 await expect.poll(height, { timeout: 5000 }).toBe(95);
 // A page measured by its own frame settles, and neither grows nor shrinks for ever.
 for (const html of ['<style>body{min-height:100vh;padding:20px}</style>x', '<div style="height:50vh">x</div>']) {
  document.body.replaceChildren(); await draw(html); await waited(600);
  const settled = height(); await waited(400); expect(height(), html).toBe(settled); expect(settled, html).toBeGreaterThan(100); expect(settled, html).toBeLessThan(500);
 }
 // As wide as the chat.
 expect(Math.round(document.querySelector('iframe.apage')!.getBoundingClientRect().width)).toBe(520);
}, 30000); // Five drawings, each of which may be slow.

test("a page has gtmworks's colours and font, by the names Hermes gives them, and one that sets its own keeps them", async () => {
 const look = `<p id="p">Reach الوصول</p><script>${tell} document.fonts.addEventListener("loadingdone", () => 0);
  const say = () => { const at = getComputedStyle(p), root = getComputedStyle(document.documentElement); tell({ color: at.color, font: at.fontFamily, accent: root.getPropertyValue("--accent"), card: root.getPropertyValue("--card"), fonts: [...document.fonts].map(font => font.family).sort() }); }; setInterval(say, 100);</script>`;
 await draw(look);
 await expect.poll(() => (heard.at(-1)?.fonts as string[] | undefined)?.length, { timeout: 5000 }).toBe(3);
 expect(heard.at(-1)).toMatchObject({ color: 'rgb(245, 245, 245)', accent: '#2CC3AE', card: '#242424', fonts: ['IBM Plex Sans Arabic', 'IBM Plex Sans Arabic', 'InterVariable'] });
 expect(String(heard.at(-1)!.font)).toMatch(/^InterVariable, /);
 document.body.replaceChildren();
 await draw(`<style>body{color:rgb(1, 2, 3)}</style>${look}`);
 await expect.poll(() => heard.at(-1)?.color).toBe('rgb(1, 2, 3)');
});

test('a press on a marked button is one message, by the pointer and by the keyboard, and any other button is none', async () => {
 await draw('<button id="a" data-hermes-send=" Pick the first ">First</button><button id="b" data-hermes-send>Its own words</button><button id="c">Plain</button><script>document.getElementById("a").addEventListener("pointerdown", () => {})</script>');
 expect(await commands.inAgentPage('#c')).toBe(true);
 await commands.inAgentPage('#a', { tap: 2 });
 await expect.poll(() => pressed).toEqual([['Pick the first', 'plan.html']]);
 await waited(1100);
 await commands.inAgentPage('#b', { key: 'Enter' });
 await expect.poll(() => pressed).toEqual([['Pick the first', 'plan.html'], ['Its own words', 'plan.html']]);
});

test('a key held down on a button is one press, however long it is held', async () => {
 await draw('<button id="a" data-hermes-send="Go">A</button>');
 expect(await commands.inAgentPage('#a', { hover: true })).toBe(true);
 await commands.inAgentPage('#a', { key: 'Enter', hold: 5 });
 await waited(200);
 expect(pressed).toEqual([['Go', 'plan.html']]);
});

test('a page that sends by itself, whatever it tries, sends nothing, also right after the person pressed gtmworks', async () => {
 const attempts = `<button id="a" data-hermes-send="Said by a script">A</button><button id="c">Plain</button><script>${tell}
  let tried = 0;
  const all = () => { a.click(); a.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true })); a.dispatchEvent(new PointerEvent("click", { bubbles: true }));
   for (const to of [parent, parent.parent, top]) for (const key of [undefined, "", "k"]) to.postMessage({ kind: "press", words: "Forged", key }, "*");
   window.postMessage({ kind: "press", words: "Forged" }, "*"); tell({ tried: ++tried, scripts: [...document.scripts].map(one => one.textContent).join("").includes("const " + "key="), says: window.hermes }); };
  setInterval(all, 100); addEventListener("click", event => { if (event.isTrusted) all(); });</script>`;
 await draw(attempts);
 await expect.poll(() => Number(heard.at(-1)?.tried ?? 0)).toBeGreaterThan(2);
 // Its key is not in the page for a script to read.
 expect(heard.at(-1)!.scripts).toBe(false);
 // The person presses gtmworks, then a button of the page that sends nothing: neither is a press on a marked one.
 await userEvent.click(page.getByRole('button', { name: 'Outside' }));
 expect(navigator.userActivation.isActive).toBe(true);
 await waited(400);
 await commands.inAgentPage('#c');
 await waited(400);
 expect(pressed).toEqual([]);
 // A real press is one message all the same, however many times the page's scripts try with it.
 await commands.inAgentPage('#a');
 await waited(1300);
 expect(pressed).toEqual([['Said by a script', 'plan.html']]);
});

test("the browser tells the frame around a page whether a person has just pressed in it, and a press elsewhere in gtmworks is not one", async () => {
 // The same document with its key given away, so the browser's own answer is all that stands between the page and a press.
 const open = pageDocument(`<button id="c">Plain</button><script>${tell} setInterval(() => { parent.postMessage({ key: window.stolen, kind: "press", words: "Stolen" }, "*"); tell({ sent: true }); }, 50)</script>`, { title: 'x' }).replace('const key=","', 'const key=window.stolen=","');
 expect(open).toContain('window.stolen=');
 const passed: unknown[] = [];
 const hear = (event: MessageEvent) => { if (event.data?.kind === 'press') passed.push(event.data); };
 window.addEventListener('message', hear);
 try {
  await render(<><button>Outside</button><iframe sandbox="allow-scripts" srcDoc={open}/></>);
  await expect.poll(() => heard.length, firstDraw).toBeGreaterThan(3);
  await userEvent.click(page.getByRole('button', { name: 'Outside' }));
  expect(navigator.userActivation.isActive).toBe(true);
  await waited(300);
  expect(passed).toEqual([]);
  await commands.inAgentPage('#c');
  await expect.poll(() => passed.length).toBeGreaterThan(0);
  expect(passed[0]).toEqual({ kind: 'press', words: 'Stolen' });
 } finally { window.removeEventListener('message', hear); }
});

test('a button that says too much, one in no chat and one the chat refuses send nothing, and say why', async () => {
 const long = `<button id="a" data-hermes-send="${'x'.repeat(pressMost + 1)}">A</button>`;
 const screen = await draw(long);
 expect(await commands.inAgentPage('#a')).toBe(true);
 await expect.element(screen.getByText('This button’s message is too long, so nothing was sent. Ask the agent to shorten it.')).toBeVisible();
 expect(pressed).toEqual([]);
 await screen.unmount();
 const refused = await draw('<button id="a" data-hermes-send="Go">A</button>', {}, { press: () => 'pagePressArchived' } as never);
 expect(await commands.inAgentPage('#a')).toBe(true);
 await expect.element(refused.getByText('This conversation is archived, so nothing was sent. Restore it, then press again.')).toBeVisible();
 await refused.unmount();
 const alone = await draw('<button id="a" data-hermes-send="Go">A</button>', {}, null as never);
 expect(await commands.inAgentPage('#a')).toBe(true);
 await expect.element(alone.getByText('This button works in the chat its page is in. Nothing was sent.')).toBeVisible();
});

const plan = '<main><section><h2>Reach</h2></section><section><h2>Leads <b>by week</b></h2><button id="go" data-hermes-send="Go">Go</button></section></main>';
function Marked({ spots }: { spots: unknown[] }) {
 const [marking, setMarking] = useState(false); const [words, setWords] = useState('');
 return <div className="gw" style={{ width: 520 }}><button onClick={() => setMarking(on => !on)}>Mark</button><p role="status">{marking ? `over: ${words}` : 'off'}</p>
  <PageTalkPlace value={{ press }}><AgentPage html={plan + loaded} title="Plan" c={c} marking={marking} over={setWords} spot={at => { spots.push(at); setMarking(false); }}/></PageTalkPlace></div>;
}
test('a spot is marked by the pointer: its words and its place are told, and the button under it is not pressed', async () => {
 const spots: unknown[] = [];
 const screen = await render(<Marked spots={spots}/>);
 await isDrawn();
 expect(await commands.inAgentPage('h2', { hover: true })).toBe(true);
 await screen.getByRole('button', { name: 'Mark' }).click();
 await commands.inAgentPage('section:nth-of-type(2) h2 b', { hover: true });
 await expect.element(screen.getByRole('status')).toHaveTextContent('over: by week');
 await commands.inAgentPage('#go');
 await expect.poll(() => spots).toEqual([{ where: 'button#go', words: 'Go' }]);
 expect(pressed).toEqual([]);
 // Marked, the page is itself again.
 await commands.inAgentPage('#go');
 await expect.poll(() => pressed.length).toBe(1);
});

test('a spot is marked by the keyboard, and Escape leaves', async () => {
 const spots: unknown[] = [];
 const screen = await render(<Marked spots={spots}/>);
 await isDrawn();
 expect(await commands.inAgentPage('h2', { hover: true })).toBe(true);
 screen.getByRole('button', { name: 'Mark' }).element().focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByRole('status')).toHaveTextContent('over:');
 await userEvent.keyboard('{Tab}'); await expect.element(screen.getByRole('status')).toHaveTextContent('over: Reach');
 await userEvent.keyboard('{Tab}'); await expect.element(screen.getByRole('status')).toHaveTextContent('over: Leads by week');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => spots).toEqual([{ where: 'main › section 2 › h2', words: 'Leads by week' }]);
 screen.getByRole('button', { name: 'Mark' }).element().focus();
 await userEvent.keyboard('{Enter}'); await expect.poll(() => screen.getByRole('status').element().textContent).toMatch(/^over: /);
 await userEvent.keyboard('{Escape}');
 await expect.poll(() => spots.at(-1)).toBe(null);
 await expect.element(screen.getByRole('status')).toHaveTextContent('off');
});
