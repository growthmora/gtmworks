import { commands } from 'vitest/browser';
import type { WhatsNewEntry } from '@/lib/updates.mjs';

declare module 'vitest/browser' {
 interface BrowserCommands {
  whatsNew: () => Promise<WhatsNewEntry[]>,
 }
}

// What's new as the server reads it from lib/whats-new/ and lib/whats-new.json (#1231, vitest.config.mts): the list the
// server hands About and Update ready.
export const whatsNew = await commands.whatsNew();
