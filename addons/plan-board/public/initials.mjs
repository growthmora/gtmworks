// The letters a face without a photo shows, for the page (page/faces.js) and for what the server draws (../pages.mjs).

/**
 * The first letter of a name's first two words. Two Arabic ones are kept from joining (U+200C, which shows as nothing):
 * joined, they read as a word («لح»). @param {string} name
 */
export function initials(name) {
 const letters=name.trim().split(/\s+/).slice(0,2).map(word=>[...word][0]??'');
 return letters.join(letters.every(letter=>/[\u0621-\u064a]/.test(letter))?'\u200c':'').toUpperCase()||'?';
}
