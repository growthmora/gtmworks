/** A text of words.en.json with what it names put in, for the program and its page alike. @param {string} text @param {string[]} named */
export const fill = (text, named) => text.replace(/\{(\d)\}/g, (_, at) => named[Number(at)] ?? '');
