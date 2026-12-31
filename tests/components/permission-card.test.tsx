import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { ReplyCard } from '@/app/reply-card';
import type { DecidePermission, PermissionOutcome } from '@/app/permission-card';
import { locale } from '@/lib/i18n.mjs';
import type { PermissionChoice, ReplyCard as Card } from '@/lib/conversations';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.useRealTimers(); });

// #163, design-reference: cardHTML's approval branch, OUTCOME and waitLineHTML, worded as the reference words them.
type Request = Extract<Card, { kind: 'permission' }>;
const request = (more: Partial<Request> = {}): Request => ({ id: 7, kind: 'permission', title: 'delete the old exports', description: 'delete the old exports', command: 'rm -r /srv/exports', choices: ['once', 'always', 'deny'], state: 'open', ...more } as Request);
const words = {
 en: { label: 'Approval request: delete the old exports', command: 'Command', deny: 'Deny', always: 'Always allow', once: 'Allow once', wait: 'Waiting for someone on the team to approve', closed: 'Closed with no answer',
  runCommand: 'Run a command', showAll: 'Show all', showLess: 'Show less',
  outcome: { once: 'Allowed once', always: 'Always allowed', deny: 'Not allowed' }, refused: 'Your role cannot start or write in a conversation.' }
};
const everyone: PermissionChoice[] = ['once', 'always', 'deny'];
const drawn = (card: Card, decide?: DecidePermission, may: PermissionChoice[] = everyone) =>
 render(<><div><ReplyCard card={card} fresh={false} decide={decide} may={may}/></div></>);
const buttons = (group: { element: () => Element }) => [...group.element().querySelectorAll('button')].map(button => [button.textContent, button.className]);
const timeOf = (value: string) => new Date(value).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
// The outcome line: its words, then the time in its own element.
const outcomeOf = (group: { element: () => Element }) => group.element().querySelector('.card__outcome')?.textContent;

test('an open request shows the tile, the Engine\'s words as title and command row, and Don\'t allow, Always allow, Allow once in that order, the card in the interface\'s direction', async () => {
 const screen = await drawn(request(), async () => ({ state: 'closed', first: false }));
 const group = screen.getByRole('group', { name: words.en.label });
 await expect.element(group).toBeVisible();
 expect(group.element().matches(`:dir(${'ltr'})`), 'the card follows the interface').toBe(true);
 expect(group.element().querySelector('.card__head .tool-tile.tool-tile--lg')?.textContent).toBe('·');
 await expect.element(group.getByText('delete the old exports', { exact: true })).toBeVisible();
 expect([...group.element().querySelectorAll('dt, dd')].map(text => text.textContent)).toEqual([words.en.command, 'rm -r /srv/exports']);
 expect(group.getByText('rm -r /srv/exports', { exact: true }).element().matches(':dir(ltr)'), 'the command keeps its own direction').toBe(true);
 expect(group.element().querySelector('dd')!.matches(`:dir(${'ltr'})`), 'its row starts where the card does, as the reference\'s rows do').toBe(true);
 expect(buttons(group)).toEqual([[words.en.deny, 'btn btn--secondary'], [words.en.always, 'btn btn--secondary'], [words.en.once, 'btn btn--primary']]);
 expect(group.element().querySelector('.card__outcome'), 'no outcome while it waits').toBeNull();
});

test('a request the Engine will not keep for later has two buttons, and so does a Contributor\'s', async () => {
 const offered = await drawn(request({ choices: ['once', 'deny'] }), async () => ({ state: 'closed', first: false }));
 expect(buttons(offered.getByRole('group', { name: words.en.label })).map(([text]) => text)).toEqual([words.en.deny, words.en.once]);
 await offered.unmount();
 const contributor = await drawn(request(), async () => ({ state: 'closed', first: false }), ['once', 'deny']);
 expect(buttons(contributor.getByRole('group', { name: words.en.label })).map(([text]) => text)).toEqual([words.en.deny, words.en.once]);
});

test('a Viewer sees the wait line with its clock and no button', async () => {
 const closing: DecidePermission = async () => ({ state: 'closed', first: false });
 for (const [decide, may] of [[undefined, everyone], [closing, []]] as [DecidePermission | undefined, PermissionChoice[]][]) {
  const screen = await drawn(request(), decide, may);
  const group = screen.getByRole('group', { name: words.en.label });
  await expect.element(group.getByText(words.en.wait, { exact: true })).toBeVisible();
  expect(group.element().querySelectorAll('button').length).toBe(0);
  expect(group.element().querySelector('.card__outcome .gw-icon')).not.toBeNull();
  await screen.unmount();
 }
});

test.each([['en', 'once'], ['en', 'always'], ['en', 'deny']] as const)('in the %s interface, %s is sent once, also on a double press, and the card then shows the outcome and its time and settles once', async (language, choice) => {
 const at = new Date().toISOString();
 let answer: (outcome: PermissionOutcome) => void = () => {};
 const decide = vi.fn<DecidePermission>(() => new Promise(resolve => { answer = resolve; }));
 const screen = await drawn(request(), decide);
 const group = screen.getByRole('group', { name: words.en.label });
 const button = group.getByRole('button', { name: words.en[choice] });
 // The second press lands on the button the first one disabled.
 await button.click(); await button.click({ force: true });
 expect(decide.mock.calls).toEqual([[7, choice]]);
 answer({ state: 'decided', choice, at, first: true });
 await expect.poll(() => outcomeOf(group)).toBe(`${words.en.outcome[choice]} · ${timeOf(at)}`);
 expect(group.element().querySelectorAll('button').length, 'the buttons are gone').toBe(0);
 expect(group.element().classList.contains('is-just'), 'it settles on the page where it was decided').toBe(true);
 expect(group.element().classList.contains('is-resolved')).toBe(true);
 expect(group.element().querySelector('.card__outcome time')?.getAttribute('dateTime')).toBe(at);
 await expect.poll(() => group.element().classList.contains('is-just'), { timeout: 2000 }).toBe(false);
 expect(decide).toHaveBeenCalledTimes(1);
});

test('a press another tab was first to answers that first choice and does not settle', async () => {
 const at = new Date().toISOString();
 const screen = await drawn(request(), async () => ({ state: 'decided', choice: 'always', at, first: false }));
 const group = screen.getByRole('group', { name: words.en.label });
 await group.getByRole('button', { name: words.en.once }).click();
 await expect.poll(() => outcomeOf(group)).toBe(`${words.en.outcome.always} · ${timeOf(at)}`);
 expect(group.element().classList.contains('is-just')).toBe(false);
});

// #3784: the Engine's own word that a request settled can reach the page before gtmworks's answer to the press, which comes
// only once gtmworks recorded the choice (who allowed an Always allow). While this page's press is on its way the card stays
// busy, whatever the record says, and shows the outcome when its press is answered: "Always allowed" is never read before
// it is recorded.
test('a record that lands while this page\'s press is on its way is drawn only once the press is answered', async () => {
 const at = new Date().toISOString();
 let answer: (outcome: PermissionOutcome) => void = () => {};
 const decide = vi.fn<DecidePermission>(() => new Promise(resolve => { answer = resolve; }));
 const screen = await drawn(request(), decide);
 const group = screen.getByRole('group', { name: words.en.label });
 await group.getByRole('button', { name: words.en.always }).click();
 await screen.rerender(<><div><ReplyCard card={request({ state: 'decided', choice: 'always', at } as Partial<Request>)} fresh={false} decide={decide} may={everyone}/></div></>);
 expect(outcomeOf(group), 'no outcome while the press is on its way').toBeUndefined();
 expect(group.getByRole('button', { name: words.en.always }).element().getAttribute('aria-busy')).toBe('true');
 answer({ state: 'decided', choice: 'always', at, first: true });
 await expect.poll(() => outcomeOf(group)).toBe(`${words.en.outcome.always} · ${timeOf(at)}`);
 expect(group.element().classList.contains('is-just'), 'it settles on the page where it was decided').toBe(true);
});

// #2834: a Team chat's past request the Engine's session says was allowed, which keeps no choice: "Allowed", its icon and time.
test.each([['en', 'Allowed']] as const)('in the %s interface, a past request allowed with no choice kept is drawn allowed with its icon and its time, and no button', async (language, allowed) => {
 const at = new Date().toISOString();
 const screen = await drawn(request({ state: 'allowed', at } as Partial<Request>));
 const group = screen.getByRole('group', { name: words.en.label });
 await expect.poll(() => outcomeOf(group)).toBe(`${allowed} · ${timeOf(at)}`);
 expect(group.element().querySelectorAll('button').length).toBe(0);
 expect(group.element().querySelector('.card__outcome .gw-icon path')?.getAttribute('d')).toBe('M5 12.5l4.5 4.5L19 7.5');
});

test.each([['en', 'once'], ['en', 'deny']] as const)('in the %s interface, a request decided %s is drawn on load with its outcome, its icon and its time, and no button', async (language, choice) => {
 const at = new Date().toISOString();
 const screen = await drawn(request({ state: 'decided', choice, at } as Partial<Request>), async () => ({ state: 'closed', first: false }));
 const group = screen.getByRole('group', { name: words.en.label });
 await expect.poll(() => outcomeOf(group)).toBe(`${words.en.outcome[choice]} · ${timeOf(at)}`);
 expect(group.element().querySelectorAll('button').length).toBe(0);
 expect(group.element().classList.contains('is-just'), 'a card drawn on load does not settle').toBe(false);
 const icon = group.element().querySelector('.card__outcome .gw-icon path')?.getAttribute('d');
 expect(icon).toBe(choice === 'deny' ? 'M6 6l12 12M18 6L6 18' : 'M5 12.5l4.5 4.5L19 7.5');
});

test('a request the Engine stopped waiting for shows the closed line, and so does a press it answered closed', async () => {
 const closed = await drawn(request({ state: 'closed' }), async () => ({ state: 'closed', first: false }));
 const group = closed.getByRole('group', { name: words.en.label });
 await expect.element(group.getByText(words.en.closed, { exact: true })).toBeVisible();
 expect(group.element().querySelectorAll('button').length).toBe(0);
 await closed.unmount();
 const pressed = await drawn(request(), async () => ({ state: 'closed', first: true }));
 const open = pressed.getByRole('group', { name: words.en.label });
 await open.getByRole('button', { name: words.en.deny }).click();
 await expect.element(open.getByText(words.en.closed, { exact: true })).toBeVisible();
 expect(open.element().classList.contains('is-just'), 'nothing was decided, so nothing settles').toBe(false);
});

test('a refusal keeps the buttons, says why, and the next press is sent', async () => {
 const decide = vi.fn<DecidePermission>(async () => ({ error: 'conversationNotAllowed' }));
 const screen = await drawn(request(), decide);
 const group = screen.getByRole('group', { name: words.en.label });
 await group.getByRole('button', { name: words.en.once }).click();
 await expect.element(group.getByRole('alert')).toHaveTextContent(words.en.refused);
 await group.getByRole('button', { name: words.en.deny }).click();
 expect(decide.mock.calls).toEqual([[7, 'once'], [7, 'deny']]);
});

test('while a press is on its way every button is disabled and the pressed one is marked busy, and a refusal brings them back', async () => {
 let answer: (outcome: PermissionOutcome | { error: string }) => void = () => {};
 const decide = vi.fn<DecidePermission>(() => new Promise(resolve => { answer = resolve; }));
 const screen = await drawn(request(), decide);
 const group = screen.getByRole('group', { name: words.en.label });
 const state = () => [...group.element().querySelectorAll('button')].map(button => [button.textContent, button.disabled, button.getAttribute('aria-busy')]);
 const actions = () => group.element().querySelector('.card__actions')?.getAttribute('aria-busy');
 await group.getByRole('button', { name: words.en.always }).click();
 await expect.poll(state).toEqual([[words.en.deny, true, null], [words.en.always, true, 'true'], [words.en.once, true, null]]);
 expect(actions(), 'the buttons are busy').toBe('true');
 expect(group.element().querySelector('.card__outcome'), 'nothing is decided yet').toBeNull();
 answer({ error: 'conversationNotAllowed' });
 await expect.element(group.getByRole('alert')).toHaveTextContent(words.en.refused);
 expect(state()).toEqual([[words.en.deny, false, null], [words.en.always, false, null], [words.en.once, false, null]]);
 expect(actions()).toBeNull();
});

// #4167: the Engine's approval card never uses the command as its title; with no description it says a plain sentence,
// and a long command keeps its line breaks, code font and left-to-right direction, folded until Show all so the buttons
// stay in view at desktop and phone widths, keyboard included.
test('a 39,000-character command with no reason has a plain title, folds its row until Show all, and keeps the buttons in view', async () => {
 const sheets = await Promise.all(['app/tokens.css', 'app/shell.css'].map(async file => (await import(/* @vite-ignore */ `/${file}?inline`)).default as string));
 const styles = sheets.map(css => Object.assign(document.createElement('style'), { textContent: css }));
 document.head.append(...styles);
 onTestFinished(() => styles.forEach(style => style.remove()));
 const command = Array.from({ length: 650 }, (_, at) => `echo "line ${at + 1} — a long run of words, enough to wrap over many lines on a phone and on a computer"`).join('\n');
 expect(command.length).toBeGreaterThan(39_000);
 for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  await page.viewport(width, height);
  const screen = await render(<div dir="ltr" className="gw"><div><ReplyCard card={request({ title: '', description: '', command })} fresh={false} decide={async () => ({ state: 'closed', first: false })} may={everyone}/></div></div>);
  const group = screen.getByRole('group', { name: `Approval request: ${words.en.runCommand}` });
  await expect.element(group).toBeVisible();
  expect(group.element().querySelector('.card__title')?.textContent).toBe(words.en.runCommand);
  const code = group.element().querySelector('.pcmd__code')!;
  expect(code.textContent).toBe(command);
  expect(code.matches(':dir(ltr)'), 'the command is left to right').toBe(true);
  expect(getComputedStyle(code).fontFamily).toContain('mono');
  expect(getComputedStyle(code).whiteSpace).toBe('pre-wrap');
  expect(group.element().querySelector('.pcmd')!.classList.contains('is-folded')).toBe(true);
  const actions = group.element().querySelector('.card__actions')!.getBoundingClientRect();
  expect(actions.bottom, `the buttons stay in view at ${width}px`).toBeLessThanOrEqual(height);
  const more = group.getByRole('button', { name: words.en.showAll });
  await expect.element(more).toBeVisible();
  expect(more.element().getAttribute('aria-expanded')).toBe('false');
  (more.element() as HTMLElement).focus();
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => group.element().querySelector('.pcmd')!.classList.contains('is-folded')).toBe(false);
  await expect.element(group.getByRole('button', { name: words.en.showLess })).toBeVisible();
  expect(getComputedStyle(group.element().querySelector('.pcmd')!).maxHeight).toBe('none');
  expect(code.getBoundingClientRect().height).toBeGreaterThan(220);
  expect(code.scrollHeight).toBe(code.clientHeight);
  await screen.unmount();
 }
});

// #5144: a held tool's call is told an argument to a line, so the change being allowed is on the card after Show all.
test('a request for an App\'s tool is titled by the App and the tool and shows every argument after Show all; a call cut short says so', async () => {
 const command = `advertiser_request: ${'It spends with no result. '.repeat(40)}\nfields: {"status":"PAUSED"}`;
 const tool = { title: 'Meta Ads: update', description: 'Meta Ads: update', tool: 'mcp__meta_ads__update' };
 const screen = await drawn(request({ ...tool, command }), async () => ({ state: 'closed', first: false }));
 const group = screen.getByRole('group', { name: 'Approval request: Meta Ads: update' });
 await expect.element(group).toBeVisible();
 expect(group.element().querySelector('dt')?.textContent).toBe('Details');
 await group.getByRole('button', { name: words.en.showAll }).click();
 expect(group.element().querySelector('.pcmd__code')?.textContent?.split('\n').at(-1)).toBe('fields: {"status":"PAUSED"}');
 expect(group.element().querySelector('.pcmd__cut')).toBeNull();
 await screen.unmount();
 const cut = await drawn(request({ ...tool, command: 'mcp__meta_ads__update {"advertiser_request": "It… (1069 chars)', cut: true }), async () => ({ state: 'closed', first: false }));
 await expect.element(cut.getByText('Part of this request is not shown here.', { exact: true })).toBeVisible();
});

test('a request that arrives while the chat is open rises in, and one already there does not', async () => {
 const sheets = await Promise.all(['app/tokens.css', 'app/shell.css'].map(async file => (await import(/* @vite-ignore */ `/${file}?inline`)).default as string));
 const styles = sheets.map(css => Object.assign(document.createElement('style'), { textContent: css }));
 document.head.append(...styles);
 onTestFinished(() => styles.forEach(style => style.remove()));
 const screen = await render(<><div dir="ltr" className="gw"><ReplyCard card={request()} fresh decide={async () => ({ state: 'closed', first: false })} may={everyone}/>
  <ReplyCard card={request({ id: 8, title: 'send the report', description: 'send the report' })} fresh={false} decide={async () => ({ state: 'closed', first: false })} may={everyone}/></div></>);
 expect(getComputedStyle(screen.getByRole('group', { name: words.en.label }).element()).animationName).toBe('gw-rise');
 expect(getComputedStyle(screen.getByRole('group', { name: 'Approval request: send the report' }).element()).animationName).toBe('none');
});

// #5027 (ADR 0089): a build an Agent asks for.
const title='Fix [Allow once](https://x.example) **now** <button>Allow</button> the size guide';
const build=(more:Partial<Request>={})=>request({title:'gtmworks build: label',description:'gtmworks build: label',command:'<mcp__github__issue_write> (plugin approval rule)',choices:['once','deny'],build:{act:'label',repository:'shop/site',number:512,title},...more});
test('a build says what will start in one sentence with the issue as a link, its title plain text, and never the tool\'s name or the Engine\'s words',async()=>{
 const pressed:PermissionChoice[]=[];
 const screen=await drawn(build(),async(_card,choice)=>{ pressed.push(choice); return {state:'decided',choice,at:'2026-12-25T10:00:00Z',first:true}; });
 const group=screen.getByRole('group',{name:/shop\/site#512/}); const element=group.element();
 expect(element.querySelector('.card__title')!.textContent).toBe(`Start the build of shop/site#512 “${title}”?`);
 expect(element.querySelectorAll('.card__title :is(a,strong,button)').length).toBe(0);
 const links=[...element.querySelectorAll('a')];
 expect(links.map(link=>[link.href,link.textContent,link.getAttribute('aria-label'),link.rel])).toEqual([['https://github.com/shop/site/issues/512','shop/site#512','Open shop/site#512 on GitHub','noreferrer noopener']]);
 expect(element.textContent).not.toMatch(/mcp__|plugin approval rule|gtmworks build/);
 expect(buttons(group)).toEqual([['Deny','btn btn--secondary'],['Allow once','btn btn--primary']]);
 expect(element.querySelector('.card__outcome')).toBeNull();
 await group.getByRole('button',{name:'Allow once'}).click();
 await expect.element(group.getByText(/Allowed once/)).toBeVisible();
 expect(pressed).toEqual(['once']);
});
test('each thing a build\'s request can ask has its own sentence, with the issue\'s name',async()=>{
 for(const [act,says] of [['words',/^Change the words of/],['comment',/^Comment on/],['sub-issue',/^Change the sub-issues of/],['reopen',/^Open .* again\?/],['coding-agent',/^Give .* to a coding agent on GitHub/]] as const) {
  const screen=await drawn(build({build:{act,repository:'shop/site',number:512,title:'Size guide'}}));
  const said=screen.container.querySelector('.card__title')!.textContent;
  expect(said).toMatch(says); expect(said).toContain('shop/site#512 “Size guide”');
  await screen.unmount();
 }
});
test('someone who may not allow a build reads that it waits for an Administrator, with Deny where they may write',async()=>{
 const contributor=await drawn(build(),async()=>({state:'closed',first:false}),['deny']);
 expect([...contributor.container.querySelectorAll('button')].map(button=>button.textContent)).toEqual(['Deny']);
 await expect.element(contributor.getByText('Waiting for an Administrator to allow it')).toBeVisible();
 await contributor.unmount();
 const viewer=await drawn(build(),undefined,[]);
 expect(viewer.container.querySelectorAll('button').length).toBe(0);
 await expect.element(viewer.getByText('Waiting for an Administrator to allow it')).toBeVisible();
});
