import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import type { ComponentProps } from 'react';
import EngineLogs from '@/app/settings-engine';
import en from '@/lib/messages/areas/settings-engine.en.json';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/settings' }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); });

test('hooks that cannot be read say so, never that the logs could not be read', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const what = new URL(url, 'http://gtm.test').searchParams.get('what');
    return what === 'hooks' ? Response.json({ error: 'engineOpsFailed' }, { status: 502 }) : Response.json(what === 'logs' ? { entries: [] } : { error: 'engineOpsFailed' }, { status: what === 'logs' ? 200 : 502 });
  }));
  const screen = await render(<div className="gw"><EngineLogs slug="pq-learning" company="co"/></div>);
  await expect.element(screen.getByText(en.engineLogNone)).toBeVisible();
  const hooks = screen.getByRole('region', { name: 'Hooks' });
  await expect.element(hooks.getByRole('alert')).toHaveTextContent(`${en.engineHooksUnread} Try again`);
  expect(document.body.textContent).not.toContain(en.engineLogUnread);
});
