import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import EngineCapabilities from '@/app/settings-capabilities';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/settings', useSearchParams: () => new URLSearchParams() }));
// A row of Settings › Everything the Engine can do takes its direction from its own words (settings.css), so the Agent's
// name that opens "…’s Memory tab" is isolated: an Arabic one would otherwise turn the whole line round.
test('an Arabic Agent name is isolated where a row says which of its tabs holds a capability', async () => {
  const name = 'مساعد التسويق';
  await render(<EngineCapabilities slug="pq-learning" role="owner" installOwner main={{ id: '1', name }}/>);
  const named = [...document.querySelectorAll('.cap-row .panel-row__d')].filter(row => row.textContent?.startsWith(name));
  expect(named.length).toBeGreaterThan(0);
  expect(named.every(row => row.querySelector('bdi')?.textContent === name)).toBe(true);
});
