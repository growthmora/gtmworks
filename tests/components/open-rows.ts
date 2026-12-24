import { expect } from 'vitest';

// Opens every closed row of Settings' lists that opens in place (#4465: a Routine, a tool's key, a Member), for a test
// about what waits inside. A row is opened by its own button (app/row-opener.tsx), as a person opens it.
export async function openRows() {
 const closed = () => [...document.querySelectorAll<HTMLElement>(':is(.row-open, .ta-open)[aria-expanded="false"]')];
 await expect.poll(() => document.querySelector(':is(.row-open, .ta-open)')).not.toBeNull();
 for (const opener of closed()) opener.click();
 await expect.poll(() => closed().length).toBe(0);
}
