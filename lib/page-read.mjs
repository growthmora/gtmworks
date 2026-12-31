/** On a request the Device app makes for a page it opens (device/reads.ts): the page's path. lib/link.tsx follows these as it
 * follows Next's own requests for a page. */
export const pageReadHeader = 'x-gtmworks-page';
/** The build that answered a screen's read, for the Device app's files to tell whether they are of the same release (device/reads.ts). */
export const buildHeader = 'x-gtmworks-build';
