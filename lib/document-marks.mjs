// What the document of every page says of this browser before anything is drawn: the root layout writes it, and so does the
// Device app's start page (app/device/route.ts, #5783).
/** The manifest's theme colour, where the browser reads it (#453). */
export const themeColor = '#1C1C1C';
const densities = new Set(['compact', 'comfortable']);
/** The marks on `<html>`, from the cookies this browser keeps. Density (#3701, Settings › Your account,
 * app/settings-account-parts.tsx): compact or comfortable, as they chose it; with no choice a computer is compact, and a phone is always
 * comfortable (app/shell/frame.css). Reduce motion (#3704): from the cookie that mirrors the person's own row
 * (app/reduce-motion-mark.tsx), so a page is drawn calm from its first paint.
 * @param {(name: string) => string | undefined} cookie */
export function documentMarks(cookie) {
 const density = cookie('gw-density');
 return { 'data-density': density && densities.has(density) ? density : undefined, 'data-reduce-motion': cookie('gw-reduce-motion') === 'on' ? 'on' : undefined };
}
