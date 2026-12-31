import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import type { ComponentProps } from 'react';
import EngineLogs from '@/app/settings-engine';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/settings' }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(async () => { vi.unstubAllGlobals(); await page.viewport(1440, 900); });

test('a long host name leaves the system\'s name readable on a phone', async () => {
  await page.viewport(390, 900);
  // The name a cloud server gives itself.
  const host = 'ip-172-31-45-123.eu-central-1.compute.internal', os = 'Linux 6.8.0-1015-aws';
  const system = { version: '1.1.0', os, arch: 'x86_64', hostname: host, cpuCount: 8, cpuPercent: 12, memory: null, disk: null, uptimeSeconds: 90061 };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const what = new URL(url, 'http://gtm.test').searchParams.get('what');
    return Response.json(what === 'system' ? { system } : what === 'logs' ? { entries: [] } : { hooks: [] });
  }));
  const screen = await render(<div className="gw sov-root"><div className="sov"><div className="sov-page"><EngineLogs slug="pq-learning" company="co"/></div></div></div>);
  const name = screen.getByText(os, { exact: true });
  await expect.element(name).toBeVisible();
  const row = name.element().closest('.panel-row')!.getBoundingClientRect();
  expect(row.height, 'two or three lines, not a letter a line').toBeLessThan(100);
  const meta = name.element().closest('.panel-row')!.querySelector('.panel-row__meta')!;
  expect(meta.textContent).toContain(host);
  expect(meta.getBoundingClientRect().right).toBeLessThanOrEqual(row.right + 0.5);
});
