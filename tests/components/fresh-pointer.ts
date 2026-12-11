import { beforeEach } from 'vitest';
import { commands } from 'vitest/browser';

declare module 'vitest/browser' {
 interface BrowserCommands {
  parkPointer: () => Promise<void>,
 }
}

// Vitest runs the component test files one after another in one browser tab, so they share its pointer too (#2713). The
// browser points again at whatever is drawn under a pointer that stayed put, so a link a later test drew where an earlier
// one left the pointer was prepared as if the person had pointed at it (tests/components/link.test.tsx). The test frame
// fills the whole window, so each test starts with the pointer just outside it, on no part of any page.
beforeEach(async () => { await commands.parkPointer(); });
