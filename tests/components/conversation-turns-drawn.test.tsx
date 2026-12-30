import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import type { ComponentProps } from 'react';
import { ConversationTurns } from '@/app/conversation-thread';
import type { ConversationRecord } from '@/lib/conversation-frame';

// #4308: a page of 50 landing above 500 messages draws those 50 and none of the 500: a turn already drawn is drawn
// again only when its own message or its place changes.
const drawn: string[] = [];
vi.mock('@/app/reply-markdown', async importOriginal => {
 const actual = await importOriginal<typeof import('@/app/reply-markdown')>();
 const react = await import('react');
 return {
  ...actual,
  Words: (props: ComponentProps<typeof actual.Words>) => { drawn.push(props.text); return react.createElement(actual.Words, props); },
 };
});

const conversation = { id: 'cv-draws', agent_id: null, agent_name: 'Mona', face: 'c-2' };
const record = (messages: ConversationRecord['messages']): ConversationRecord => ({
 conversation, messages, usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false,
});
const all: ConversationRecord['messages'] = Array.from({ length: 550 }, (_, at) => ({
 id: at + 1, author: 'person' as const, author_name: 'Omar', body: `Message ${at + 1}`,
 created_at: new Date(Date.UTC(2026, 5, 10, 0, 0, at)).toISOString(),
}));
const show = (messages: ConversationRecord['messages']) => <div className="chat">
 <ConversationTurns slug="rs-learning" company="co-1" record={record(messages)} writer={false} asked={() => {}}
  live={{ view: null, reply: '', working: false }}/>
</div>;

test('a page of 50 landing above 500 messages draws those 50 and none of the 500', async () => {
 const screen = await render(show(all.slice(50)));
 expect(drawn).toEqual(all.slice(50).map(message => message.body));
 drawn.length = 0;
 await screen.rerender(show(all));
 expect(drawn).toEqual(all.slice(0, 50).map(message => message.body));
});

// #4350: a turn is drawn once, so its Send again is offered by the same draw that says it was not sent, never a later one.
test('a message whose send is lost is offered Send again as it is drawn not sent, and the press sends that message', async () => {
 const sent: number[] = [];
 const message = { ...all[0], kind: 'sending' as const };
 const lost = (unsent: boolean, busy = false) => <div className="chat">
  <ConversationTurns slug="rs-learning" company="co-1" record={record([unsent ? { ...message, ended: true as const, unsent: true as const } : message])} writer asked={() => {}}
   live={{ view: null, reply: '', working: false, sendAgain: { of: id => unsent ? () => { sent.push(id); } : undefined, busy } }}/>
 </div>;
 const screen = await render(lost(false));
 await expect.element(screen.getByText('Message 1', { exact: true })).toBeVisible();
 expect(screen.getByRole('button', { name: 'Send again' }).query()).toBeNull();
 await screen.rerender(lost(true));
 await screen.getByRole('button', { name: 'Send again' }).click();
 expect(sent).toEqual([message.id]);
 await screen.rerender(lost(true, true));
 await expect.element(screen.getByRole('button', { name: 'Send again' })).toBeDisabled();
});

// A Regenerate writes the person's message on a new row of the Engine's, so a read that lands after it names it anew (#4455).
test('an editor opened just after Regenerate keeps the words typed in it as the read names the message anew', async () => {
 const earlier = { ...all[0], id: 7, row: 7, body: 'The same words' }, asked = { ...all[1], id: 9, row: 9, uid: 'before', body: 'The same words' };
 const edits: [number | undefined, string][] = [];
 const rerun = { regenerate: () => {}, edit: async (message: ConversationRecord['messages'][number], words: string) => { edits.push([message.row, words]); return true; } };
 const thread = (messages: ConversationRecord['messages'], rerunning: boolean) => <div className="chat">
  <ConversationTurns slug="rs-learning" company="co-1" record={record(messages)} writer asked={() => {}} rerun={rerun} rerunning={rerunning}
   live={{ view: null, reply: '', working: false }}/>
 </div>;
 const screen = await render(thread([asked], true));
 await screen.getByRole('button', { name: 'Edit', exact: true }).click();
 const box = screen.getByRole('textbox', { name: /^Edit your .+ message$/ }), send = screen.getByRole('button', { name: 'Rerun from this prompt' });
 await box.fill('Better words');
 // The Regenerate is not drawn yet: the edit waits for it rather than going nowhere.
 await expect.element(send).toBeDisabled();
 await screen.rerender(thread([{ ...asked, id: 12, row: 12, uid: 'after' }], false));
 await expect.element(box).toHaveValue('Better words');
 // An earlier message with the same words, drawn above it since, is not the one being edited.
 await screen.rerender(thread([earlier, { ...asked, id: 12, row: 12, uid: 'after' }], false));
 await expect.poll(() => screen.container.querySelectorAll('.editbox').length).toBe(1);
 expect(screen.container.querySelector('.editbox textarea')?.id).toBe('edit-12');
 // The message is gone: its editor goes with it, and opens on no other.
 await screen.rerender(thread([earlier], false));
 await expect.poll(() => screen.container.querySelectorAll('.editbox').length).toBe(0);
});

// A Turn the Engine began by itself is one line of its own, and its reply offers no Regenerate: there is no message of the
// person's to run again since it, and the one before it would cut the Conversation back past every such Turn.
test('a Turn the Engine began by itself is one line, and its reply offers no Regenerate', async () => {
 const at = (id: number) => ({ id, row: id, author_name: '', created_at: new Date(Date.UTC(2026, 5, 10, 0, 0, id)).toISOString() });
 const asked = { ...at(1), author: 'person' as const, body: 'Write the launch notes' };
 const reply = (id: number) => ({ ...at(id), author: 'agent' as const, body: `Reply ${id}` });
 const rerun = { regenerate: () => {}, edit: async () => true };
 const thread = (messages: ConversationRecord['messages']) => <div className="chat">
  <ConversationTurns slug="rs-learning" company="co-1" record={record(messages)} writer asked={() => {}} rerun={rerun}
   live={{ view: null, reply: '', working: false }}/>
 </div>;
 const screen = await render(thread([asked, reply(2)]));
 expect(screen.container.querySelector('[data-act="regenerate"]')).not.toBeNull();
 for (const [line, words] of [[{ kind: 'goalTurn' as const, body: '' }, 'Went on with the goal'], [{ kind: 'loopTurn' as const, body: '', loopRun: 2 }, 'Loop, run 2'],
  [{ kind: 'processTurn' as const, body: 'Background Process Finished: npm run build' }, 'Background Process Finished: npm run build'], [{ kind: 'processTurn' as const, body: '' }, 'A notice from the Agent’s background work']] as const) {
  await screen.rerender(thread([asked, reply(2), { ...at(3), author: 'engine', ...line }, reply(4)]));
  await expect.element(screen.getByText(words, { exact: true })).toBeVisible();
  expect(screen.container.querySelector('[data-act="regenerate"]')).toBeNull();
 }
});
