// The mark of a page read whole ahead of a press (#5459): lib/link.tsx adds it, lib/diagnostics.mjs reads it. Next.js sends that
// request as an open's to the letter, so without the mark the log counts a link only pointed at as a page a person opened.
export const readAheadHeader = 'x-gtmworks-read-ahead';
