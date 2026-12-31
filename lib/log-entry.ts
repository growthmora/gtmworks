import type { LogLink, LogValue } from '@/lib/activity-log.mjs';
import type { I18n } from '@/lib/i18n.mjs';

// One row of the Activity log as a screen is given it (#5790): what its line says and nothing else of the row, so a reader
// is told no more than the line shows them (an Invite link's row holds the ids of Agents hidden from them, and its line
// leaves those out). lib/activity-log-read.ts entryOf makes it on the server; app/c/[slug]/log/entries.tsx draws it. This
// file imports no server code and no describing of rows, so a client component may load it.
// face: the id a Company Agent's face is asked for by (components/agent-face); its look outlives the Agent, so a removed
// Agent's line keeps its face. A person, and an old row a legacy role agent wrote (spec #695), show their name's first
// letter.
export type Who = { kind: 'person' | 'agent' | 'system', id: string | null, name: string, face?: string };
/** A line's act and its change, each a key of the catalogue with its values, or the text a person or an Agent wrote. */
type Said = { act: [string, ...LogValue[]], from?: LogValue, to?: LogValue };
export type LogEntryData = Said & { id: number, at: string, who: Who, obj?: string, link?: LogLink, skill?: { agent: string, name: string }, auto?: string,
 note?: string, via?: string, knowledge?: { old: string, new: string } | 'older' };

/** The words of a line's act and of its change. */
export function entryWords(line: Said, t: I18n['t']) {
 const value = (v: LogValue): string => 'text' in v ? v.text : t(v.key, ...(v.values || []).map(arg => typeof arg === 'string' ? arg : value(arg)));
 const [key, ...args] = line.act;
 const act = t(key, ...args.map(arg => { const text = value(arg); return 'key' in arg && !arg.proper ? text.toLowerCase() : text; }));
 return { act, from: line.from && value(line.from), to: line.to && value(line.to) };
}
