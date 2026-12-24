// How the page meets a phone's keyboard, said once for every screen in its viewport tag; the Plan board's frame follows the
// page that holds it.
// - `interactiveWidget`: an Android phone's keyboard makes the page shorter instead of lying over its foot, so a box's Save,
//   a list's last rows and a dialog's buttons stay above it. A computer has no such keyboard, and Safari does not read it.
// - `maximumScale`: Safari on an iPhone zooms the page in on a field whose letters are under 16 px, as most here are, and
//   leaves it zoomed, wider than the screen, after every message written. A page that asks for no more than its own size is
//   not zoomed so, and Safari still lets a person zoom it with two fingers, whatever the page asks. A browser that obeys the
//   limit (Android's) is not sent it.
/** @param {string|null|undefined} userAgent the browser's own header */
export const phoneViewport = userAgent => ({
 width: 'device-width', initialScale: 1, interactiveWidget: /** @type {const} */ ('resizes-content'),
 ...(/\b(?:iPhone|iPod)\b/.test(userAgent ?? '') ? { maximumScale: 1 } : {}),
});
