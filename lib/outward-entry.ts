import type { Who } from '@/lib/log-entry';

// One act of an Agent outside gtmworks as the Activity log draws it (#5939): plain data, made on the server by lib/outward-acts.ts and
// drawn by app/c/[slug]/log/outward.tsx. Like lib/log-entry.ts it loads no server code.
export type OutwardEntry = {
 id: number, at: string, who: Who,
 state: string, app: string, tool: string,
 /** Whether the tool's maker says what it does: without a mark it only may have changed something. */
 marked: boolean,
 /** A call that sends words to a person. */
 message: boolean,
 target: string,
 /** `chars` stands for words that are not kept, `hidden` for a secret. */
 fields: { name: string, after?: string, before?: string, chars?: number, hidden?: boolean }[],
 amount?: { name: string, value: string, currency?: string },
 /** Where the App shows it. */
 link: string,
 /** The rule that refused it, or why it failed. */
 why: string, yes: string,
 /** chat, team, task, routine; empty for a line that stands for one that could not be written. */
 place: string,
 /** The address of that place, for a reader who may open it. */
 open?: string,
};

const lines: Record<string, string> = { started: 'logOutsideStarted', failed: 'logOutsideFailed', refused: 'logOutsideRefused', unknown: 'logOutsideUnknown', missing: 'logOutsideMissing' };
/** The words of an act's sentence, a key of the catalogue. */
export const outwardLine = (entry: Pick<OutwardEntry, 'state' | 'marked' | 'message'>) =>
 lines[entry.state] ?? (entry.message ? 'logOutsideSent' : entry.marked ? 'logOutsideDone' : 'logOutsideMaybe');
/** A tool's or a field's own name, as words. */
export const plainName = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/\s*\.\s*/g, ' › ').trim();
