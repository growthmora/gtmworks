import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { MessageBox } from '@/app/conversation-composer';
import AgentChat from '@/app/c/[slug]/chat/[[...agent]]/agent-chat';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import { EditBox } from '@/app/conversation/rerun';
import conversationEn from '@/lib/messages/conversation.en.json';
import type { ConversationMessage } from '@/lib/conversations';
import { LanguageProvider } from '@/lib/i18n-client';
import type { Language } from '@/lib/i18n.mjs';
import type { ConversationRecord } from '@/lib/conversation-frame';
import { messageChars } from '@/lib/message-length.mjs';
import { messages as appMessages } from '@/lib/i18n.mjs';
const en = appMessages.en;
const ar = appMessages.ar;
import '@/app/tokens.css';
import '@/app/shell.css';

// #1585: words past the limit of one message (lib/message-length.mjs) say so under the box before anything is sent, with
// the limit; Send is off and the words stay. The Conversation's box, the Agent's empty chat and the Team chat share it.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/chat', useSearchParams: () => new URLSearchParams(), useSelectedLayoutSegments: () => ['chat'] }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

const fetches = vi.fn();
const drawn: { unmount: () => void }[] = [];
beforeEach(() => { fetches.mockReset(); fetches.mockImplementation(async () => new Response(JSON.stringify({ messages: [], writing: false, failed: false, more: false, nextOffset: 0 }), { status: 200 })); vi.stubGlobal('fetch', fetches); });
afterEach(() => { drawn.splice(0).forEach(screen => screen.unmount()); vi.unstubAllGlobals(); });
const keep = <T extends { unmount: () => void }>(screen: T) => { drawn.push(screen); return screen; };

const catalogues = { en, ar };
const words = (count: number) => 'ملاحظات اجتماع Excel meeting notes - '.repeat(Math.ceil(count / 36)).slice(0, count);
const sendButton = (language: Language) => ({ name: catalogues[language].conversationSend, exact: true });

test('the line names the limit the rule holds, in both catalogues', () => {
 for (const catalogue of [en, ar]) for (const key of ['conversationTooLong', 'conversationTooLongFile'] as const)
  expect(catalogue[key]).toContain(messageChars.toLocaleString('en-US'));
});

for (const language of ['en', 'ar'] as const) for (const anyFile of [true, false]) {
 test(`${language}, ${anyFile ? 'a box on the Engine\'s socket' : 'a box that takes images'}: 20,001 characters say the limit, Send is off, the words stay; 20,000 go`, async () => {
  const send = vi.fn(async () => null);
  const screen = keep(await render(<div className="gw" dir={language === 'ar' ? 'rtl' : 'ltr'}><LanguageProvider language={language}><div className="composer-area">
   <MessageBox placeholder="Write" anyFile={anyFile} agent="Lead" send={send}/>
  </div></LanguageProvider></div>));
  const field = screen.getByRole('textbox');
  const line = catalogues[language][anyFile ? 'conversationTooLongFile' : 'conversationTooLong'];
  await field.fill(words(messageChars + 1));
  await expect.element(screen.getByRole('alert')).toHaveTextContent(line);
  await expect.element(screen.getByRole('button', sendButton(language))).toBeDisabled();
  await userEvent.click(field);
  await userEvent.keyboard('{Enter}');
  expect(send).not.toHaveBeenCalled();
  await expect.element(field).toHaveValue(words(messageChars + 1));
  await field.fill(words(messageChars));
  await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
  await screen.getByRole('button', sendButton(language)).click();
  await expect.poll(() => send.mock.calls.length).toBe(1);
  expect((send.mock.calls[0] as unknown[])[0]).toBe(words(messageChars));
 });
}

test('a route\'s too-long refusal reads its own line, never "Could not send the message"', async () => {
 const screen = keep(await render(<div className="gw"><LanguageProvider language="en"><div className="composer-area">
  <MessageBox placeholder="Write" send={async () => 'conversationTooLong'}/>
 </div></LanguageProvider></div>));
 await screen.getByRole('textbox').fill('Hello');
 await screen.getByRole('button', sendButton('en')).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent(en.conversationTooLong);
 await expect.element(screen.getByRole('textbox')).toHaveValue('Hello');
});

test('the Agent\'s empty chat says it before sending, and sends nothing', async () => {
 const lead = { id: 'ag-1', connection_id: 'c-1', name: 'Lead', speciality: 'General', main: true };
 const screen = keep(await render(<div className="gw"><LanguageProvider language="en">
  <AgentChat slug="rs-learning" company="co-1" agent={lead} details={null} writer team empty={{ state: 'main', reader: 'owner', owners: [] }}/>
 </LanguageProvider></div>));
 const field = screen.getByRole('textbox', { name: 'Message' });
 await field.fill(words(messageChars + 1));
 await expect.element(screen.getByRole('alert')).toHaveTextContent(en.conversationTooLong);
 await expect.element(screen.getByRole('button', sendButton('en'))).toBeDisabled();
 await userEvent.click(field);
 await userEvent.keyboard('{Enter}');
 expect(fetches.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST')).toEqual([]);
 await expect.element(field).toHaveValue(words(messageChars + 1));
});

test('the Team chat\'s box says it before sending, and sends nothing', async () => {
 const record: ConversationRecord = { conversation: { id: 'cv-1', agent_id: null, agent_name: 'Mona', face: 'c-2' }, messages: [], usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false };
 const screen = keep(await render(<div className="gw"><LanguageProvider language="ar">
  <TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" record={record} writer writing={false} more={false} nextOffset={0}/>
 </LanguageProvider></div>));
 const field = screen.getByRole('textbox');
 await field.fill(words(messageChars + 1));
 await expect.element(screen.getByRole('alert')).toHaveTextContent(ar.conversationTooLong);
 await expect.element(screen.getByRole('button', sendButton('ar'))).toBeDisabled();
 await userEvent.click(field);
 await userEvent.keyboard('{Enter}');
 expect(fetches.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST')).toEqual([]);
 await expect.element(field).toHaveValue(words(messageChars + 1));
});

test('an edited message past the limit says it under the editor, and the rerun stays off', async () => {
 const c = (key: string, ...values: unknown[]) => (conversationEn as Record<string, string>)[key].replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)] ?? ''));
 const rerun = vi.fn(async () => true);
 const message = { id: 3, body: 'Plan next week' } as unknown as ConversationMessage;
 const screen = keep(await render(<div className="gw"><LanguageProvider language="en">
  <EditBox c={c} message={message} time="10:00" agent="Lead" later={false} close={() => {}} say={() => {}} rerun={rerun}/>
 </LanguageProvider></div>));
 const field = screen.getByRole('textbox');
 await field.fill(words(messageChars + 1));
 await expect.element(screen.getByRole('alert')).toHaveTextContent(en.conversationTooLong);
 await expect.element(screen.getByRole('button', { name: conversationEn.messageRerun })).toBeDisabled();
 await userEvent.click(field);
 await userEvent.keyboard('{Control>}{Enter}{/Control}');
 expect(rerun).not.toHaveBeenCalled();
 await expect.element(field).toHaveValue(words(messageChars + 1));
 await field.fill(words(messageChars));
 await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: conversationEn.messageRerun })).toBeEnabled();
});
