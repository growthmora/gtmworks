import { expect, type Page } from './fresh-seed';

// A save written to the Company's Engine drops what the web process kept of its Settings parts (#2477,
// lib/settings-part-kept.mjs), so the next open of a part is a first read again: the one an Owner's page makes of an
// Agent's display personality, written through the Engine's profile. A save of the value the profile already holds writes
// nothing, and so drops nothing, and the Engine takes only a personality it knows (#3707, lib/personalities.mjs): two of
// its built-in names are written in turn, so at least one of them changes what the profile holds.
export async function dropKept(page: Page, company: string, agent: string) {
  for (const value of ['pirate', 'noir']) {
    const saved = await page.request.post('/api/agent-settings', { data: { company, agent, setting: 'display.personality', value } });
    expect(saved.ok(), 'a save that drops what the web process kept').toBe(true);
  }
}
