import en from '@/lib/messages/whiteboards.en.json';

export type Say = (key: keyof typeof en, ...values: (string | number)[]) => string;
/** The whiteboards' words: their own catalogue, kept out of the one every page loads (AGENTS.md, #5050). */
export const say: Say = (key, ...values) => en[key].replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)] ?? ''));
/** `one` for 1, else `many` with the number. */
export const counted = (one: keyof typeof en, many: keyof typeof en, count: number) => say(count === 1 ? one : many, count);
/** The words of a drawn description (app/card-description.tsx), by its own names for them. */
export const describes = (key: string) => say(key as keyof typeof en);
/** The last line of what is made from a board: the address it came from. */
export const backTo = (slug: string, board: string) => say('cardFrom', `${location.origin}/c/${slug}/work/whiteboards/${board}`);
/** A sentence cut where its values go: its own words at the even places, the number of a value at the odd ones, for a person's words drawn among them. */
export const cutAt = (key: keyof typeof en) => en[key].split(/\{(\d+)\}/);
