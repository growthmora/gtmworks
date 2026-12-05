import { emojiTableOf } from './emoji-shortcodes.mjs';

// The `:shortcode:` table (#1468), loaded once for the page, the first time a box is focused or a colon is typed in it.
// A load that failed (offline, a build replaced) is tried again next time, and turns nothing meanwhile.
let table:Map<string,string>|null=null; let loading:Promise<Map<string,string>>|null=null;
export const loadedEmojiTable=()=>table;
export const loadEmojiTable=()=>loading??=import('emojibase-data/en/shortcodes/emojibase.json')
 .then(codes=>table=emojiTableOf(codes.default as Record<string,string|string[]>),()=>{ loading=null; return new Map<string,string>(); });
