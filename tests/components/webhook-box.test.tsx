import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { WebhookBox } from '@/app/conversation/webhook-box';

// #5330: the control that gives a new webhook's secret once, where a browser refuses the clipboard, where another press took the
// secret first, and for a reader who is no Administrator.
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const webhook = { name: 'payments', copy: 'c'.repeat(32), agent: { id: 'a-1', name: 'Mona' } };
const text = () => document.querySelector('[data-box="webhook"]')?.textContent ?? '';
const answering = (posts: Record<string, [number, object]>, waits = true) => {
 const asked: string[] = [];
 vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
  asked.push(`${options?.method ?? 'GET'} ${String(url).split('?')[0]}`);
  const [status, body] = String(url).startsWith('/api/webhook-secret') ? options?.method === 'POST' ? posts.press : [200, { waits }] as [number, object] : posts.who ?? [200, {}] as [number, object];
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
 }));
 return asked;
};

test('a secret whose hour is over, or that was copied, is offered to nobody', async () => {
 answering({ press: [410, { error: 'gone' }] }, false);
 await render(<WebhookBox company="co-1" webhook={webhook}/>);
 await vi.waitFor(() => expect(text()).toContain('The secret can no longer be copied from here'));
 expect(document.querySelectorAll('[data-box="webhook"] button')).toHaveLength(0);
});

test('a press that comes after another took the secret says that it is gone', async () => {
 const asked = answering({ press: [410, { error: 'gone' }], who: [200, { may: true, who: [] }] });
 const page = await render(<WebhookBox company="co-2" webhook={webhook}/>);
 await page.getByRole('button', { name: 'Copy the secret of payments' }).click();
 await vi.waitFor(() => expect(text()).toContain('The secret can no longer be copied from here'));
 expect(asked.filter(one => one === 'POST /api/webhook-secret')).toHaveLength(1);
});

test('where the browser refuses the clipboard the secret is shown to copy by hand, and only then', async () => {
 answering({ press: [200, { secret: 'only-once' }], who: [200, { may: true, who: [] }] });
 vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('refused')); document.execCommand = () => false;
 const page = await render(<WebhookBox company="co-3" webhook={webhook}/>);
 expect(document.querySelector('input')).toBeNull();
 await page.getByRole('button', { name: 'Copy the secret of payments' }).click();
 await expect.element(page.getByLabelText('Secret')).toHaveValue('only-once');
 expect(text()).toContain('it is not shown again');
});

test('whoever is no Administrator sees that there is a secret and who can copy it', async () => {
 answering({ press: [403, {}], who: [200, { may: false, who: ['Omar', 'Mona'] }] });
 await render(<WebhookBox company="co-4" webhook={webhook}/>);
 await vi.waitFor(() => expect(text()).toContain('Omar or Mona can copy it.'));
 expect(text()).toContain('The secret is kept in the engine');
 expect(document.querySelectorAll('[data-box="webhook"] button')).toHaveLength(0);
});
