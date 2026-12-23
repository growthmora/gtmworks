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
