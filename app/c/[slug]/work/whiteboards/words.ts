import en from '@/lib/messages/whiteboards.en.json';

export type Say = (key: keyof typeof en, ...values: (string | number)[]) => string;
/** The whiteboards' words: their own catalogue, kept out of the one every page loads (AGENTS.md, #5050). */
export const say: Say = (key, ...values) => en[key].replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)] ?? ''));
/** `one` for 1, else `many` with the number. */
export const counted = (one: keyof typeof en, many: keyof typeof en, count: number) => say(count === 1 ? one : many, count);
