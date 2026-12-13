import { after } from 'next/server';
import { seenAgents } from './engine/handle.mjs';
import { engineOf } from './company-engine.mjs';
import { keptHeld, keptOfSection } from './settings-part-kept.mjs';
import { settingsPartReadLine } from './diagnostics.mjs';

// What a Settings page draws its parts with before it is drawn (ADR 0030 point 4, #2477): the last good read of each part
// of its section that the web process kept for this reader (lib/settings-part-kept.mjs). It is read here, on the server,
// beside the page's own reads, so the first bytes of the page already hold it and the browser asks for nothing: a part
// answers at once, whatever its age, while the browser reads the Engine again behind it. Each part so given writes its
// `settings_part_read` line, source `kept`, as the one the browser asked the route for does.

/**
 * @param {any} db @param {{company:string,person:string,role:string,section:string}} draw
 * `section` says which section the page was drawn for, so a part of it that is not in `reads` had nothing kept then (#3216).
 * @returns {Promise<{company:string,section:string,reads:{[of:string]:{data:unknown,readAt:number}}}>}
 */
export async function keptForPage(db, { company, person, role, section }) {
  const none = { company, section, reads: {} };
  try {
    // Nothing kept for this reader's draw of this section: nothing more is read.
    if (!keptHeld({ company, person, section })) return none;
    const began = performance.now();
    const [seen, record] = await Promise.all([seenAgents(db, company), engineOf(company)]);
    if (!seen || !record) return none;
    const found = keptOfSection({ company, engine: record.address, person, role, seen, section });
    const ms = performance.now() - began;
    try { after(() => { for (const [of, read] of Object.entries(found)) { try { console.log(settingsPartReadLine({ company, part: of.split('|')[0], ms, profiles: read.profiles, source: 'kept' })); } catch { /* A broken log never breaks a page. */ } } }); } catch { /* Outside a request there is nothing to log after. */ }
    return { company, section, reads: Object.fromEntries(Object.entries(found).map(([of, read]) => [of, { data: read.data, readAt: read.readAt }])) };
  } catch { return none; }
}
