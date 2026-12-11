import { expect, type Page } from './fresh-seed';

// A save written to the Company's Engine drops what the web process kept of its Settings parts (#2477,
// lib/settings-part-kept.mjs), so the next open of a part is a first read again: the one an Owner's page makes of an
// Agent's display personality, written through the Engine's profile. Each call writes a value the profile does not hold:
// a save of the value it already holds writes nothing, and so drops nothing.
let written = 0;
export async function dropKept(page: Page, company: string, agent: string) {
  const saved = await page.request.post('/api/agent-settings', { data: { company, agent, setting: 'display.personality', value: `concise-${Date.now()}-${written++}` } });
  expect(saved.ok(), 'a save that drops what the web process kept').toBe(true);
}
