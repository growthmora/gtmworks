// What a person meant by a name they typed to find something (#5334), for the page's lists, the store's search and the app's own
// lists. Somebody who writes Arabic and Latin has two keyboards, and the one that is on is seldom the one the next name wants:
// the keys of `@co` write waw with a hamza and khah on the Arabic one, and `o'm` is the Arabic word for a plan. What was typed always comes first; only where it finds nothing are the same keys read
// on the other keyboard, so a name found as it was typed is found as before, and alone.
import { folded } from './folded.mjs';

// The keys of a QWERTY keyboard, and what each writes on the Arabic keyboard of a PC and on a Mac's, whose lowest row is another
// (the `basic` and `mac` layouts of X's own keyboard data). The PC's B writes two letters.
const keys=[...`qwertyuiop[]asdfghjkl;'zxcvbnm,./`];
const pc=[...'ضصثقفغعهخحجدشسيبلاتنمكطئءؤر','لا',...'ىةوزظ'], mac=[...'ضصثقفغعهخحجةشسيبلاتنمك؛ظطذدزرو،./'];
// What a PC's Arabic keyboard writes with Shift, for a name begun with a capital; a Mac's writes nothing for most.
const shifted={q:['\u064e'],w:['\u064b'],e:['\u064f'],r:['\u064c'],t:['لإ'],y:['إ'],u:['`','‘'],i:['÷'],o:['×'],p:['؛'],a:['\u0650'],s:['\u064d'],d:[']'],f:['['],g:['لأ'],h:['أ'],j:['ـ'],k:['،'],l:['/'],
 z:['~'],x:['\u0652'],c:['}'],v:['{'],b:['لآ'],n:['آ']};
/** The key that writes each letter. @param {string[]} written @returns {[string,string][]} */
const written=written=>written.map((letter,at)=>[letter,keys[at]]);
const onPc=new Map([...Object.entries(shifted).flatMap(([key,letters])=>letters.map(letter=>/** @type {[string,string]} */([letter,key]))),...written(pc)]), onMac=new Map(written(mac));
const toPc=new Map(keys.map((key,at)=>[key,pc[at]])), toMac=new Map(keys.map((key,at)=>[key,mac[at]]));

const arabic=/[\u0600-\u06ff]/, latin=/[a-z]/i;
/** @param {string} typed @param {Map<string,string>} other @param {RegExp} [each] */
const read=(typed,other,each=/[^]/gu)=>typed.replace(each,letter=>other.get(letter)??letter);

/** The words the same keys write on the other keyboard, the likeliest first; none for words of both scripts, or of neither: those
 * were written on purpose. @param {unknown} typed @returns {string[]} */
export function readings(typed) {
 const words=String(typed??'').normalize('NFKC');
 if(arabic.test(words)===latin.test(words)) return [];
 // Lam and alef are one key on a PC, or two: "board" and "insights". A reading that keeps an Arabic letter is of no such keyboard.
 const found=latin.test(words)?[read(words.toLowerCase(),toPc),read(words.toLowerCase(),toMac)]
  :[read(words,onPc,/ل[اأإآ]|[^]/gu),read(words,onPc,/ل[أإآ]|[^]/gu),read(words,onMac)].filter(one=>!arabic.test(one));
 // A word that is read as nothing (the hamza alone, X's) would find everything.
 return [...new Set(found)].filter(one=>one.trim().split(/\s+/).every(word=>folded(word)));
}

/** The words to look for: those typed when `finds` finds something by them, or else the first of their readings that does; those
 * typed when none does. @param {string} typed @param {(words:string)=>boolean} finds @returns {string} */
export const meant=(typed,finds)=>finds(typed)?typed:readings(typed).find(finds)??typed;

/** The ones of `list` that `typed` names, as `names` says it of one.
 * @template T @param {readonly T[]} list @param {string} typed @param {(one:T,words:string)=>boolean} names @returns {T[]} */
export function named(list,typed,names) {
 const words=meant(typed,words=>list.some(one=>names(one,words)));
 return list.filter(one=>names(one,words));
}

/** The same of a store that is asked: what `ask` answers to the words typed, or, where `none` says that is nothing, to the first of
 * their readings that is something. @template A @param {string} typed @param {(words:string)=>Promise<A>} ask @param {(answer:A)=>boolean} none @returns {Promise<A>} */
export async function askedAs(typed,ask,none) {
 const first=await ask(typed); if(!none(first)) return first;
 for(const words of readings(typed)) { const other=await ask(words); if(!none(other)) return other; }
 return first;
}

/** The same list with those first whose name begins with what was typed, for a list whose first one Enter takes: "@copy" is
 * Copywriter before Arabic Copywriter. @template T @param {readonly T[]} list @param {string} typed @param {(one:T)=>string} nameOf @returns {T[]} */
export function begunFirst(list,typed,nameOf) {
 const wanted=[typed,...readings(typed)].map(words=>folded(words).trim()).filter(Boolean);
 const begins=(/** @type {T} */ one)=>wanted.some(words=>folded(nameOf(one)).startsWith(words));
 return [...list.filter(begins),...list.filter(one=>!begins(one))];
}
