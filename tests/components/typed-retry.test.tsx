import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { useTypedRetry } from '@/app/conversation/typed-retry';
import type { ConversationMessage } from '@/lib/conversations';

// #4413: a Turn's end can reach the page after its reply does. A typed /retry in between was told "/retry waits for the reply to
// end. Stop it first", over a reply that was done and with no Stop on the page.
const message = (id: number, row?: number): ConversationMessage => ({ id, author: 'person', author_name: 'Omar', body: `Ask ${id}`, created_at: '2026-12-23T10:00:00Z', ...(row === undefined ? {} : { row }) });
type Drawn = Parameters<typeof useTypedRetry>[0];
const idle: Drawn = { working: false, shown: false, replied: true, asked: message(1, 4), rerunning: false };
async function page(first: Drawn) {
 const again = vi.fn(async () => true); let typed!: () => Promise<'busy' | 'nothing' | null>;
 function Probe({ now }: { now: Drawn }) { const retry = useTypedRetry(now, again); return <button ref={() => { typed = retry; }}>page</button>; }
 const screen = await render(<Probe now={first}/>);
 return { again, retry: () => typed(), draws: (now: Drawn) => screen.rerender(<Probe now={now}/>) };
}

test('over a drawn reply whose end has not reached the page, /retry waits for it and then asks again', async () => {
 const { again, retry, draws } = await page({ ...idle, working: true });
 let answered: unknown = 'not yet'; const answer = retry().then(said => { answered = said; });
 await draws({ ...idle, working: true, asked: message(1, 4) });
 expect(answered).toBe('not yet'); expect(again).not.toHaveBeenCalled();
 // The end is told: what it asks again is the last message as it is drawn then.
 await draws({ ...idle, asked: message(2, 6) });
 await answer;
 expect(answered).toBe(null);
 expect(again).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 2 }));
});

test('it is told to wait for the reply once the page shows a Turn after all, and at once while no reply is drawn', async () => {
 const { again, retry, draws } = await page({ ...idle, working: true });
 const answer = retry();
 await draws({ ...idle, working: true, shown: true });
 expect(await answer).toBe('busy');
 await draws({ ...idle, working: true, replied: false });
 expect(await retry(), 'a message just sent, its Turn not shown yet (#1918)').toBe('busy');
 expect(again).not.toHaveBeenCalled();
});

test('with nothing working it asks at once, says when there is nothing, and waits for a row the Engine has not written', async () => {
 const { again, retry, draws } = await page(idle);
 expect(await retry()).toBe(null); expect(again).toHaveBeenCalledOnce();
 await draws({ ...idle, asked: undefined }); expect(await retry()).toBe('nothing');
 await draws({ ...idle, asked: message(3) }); expect(await retry()).toBe('busy');
 await draws({ ...idle, rerunning: true }); expect(await retry()).toBe('busy');
 expect(again).toHaveBeenCalledOnce();
});
