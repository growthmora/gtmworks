// The site a sign-in works on (#5403, ADR 0098): the origin of the address a person typed, alone, as Hermes keeps it. The
// form shows it before saving and the server cuts it again. Plain words, an email address and any address that is no website's are none.

/** @param {unknown} typed @returns {string|null} */
export function signInSite(typed) {
 const text=typeof typed==='string'?typed.trim():'';
 const full=/^[a-z][a-z0-9+.-]*:\/\//i.test(text);
 if(!text||/\s/.test(text)||!full&&/@/.test(text.split(/[/?#]/)[0])) return null;
 try {
  const url=new URL(full?text:`https://${text}`);
  if(url.protocol!=='https:'&&url.protocol!=='http:'||!full&&!url.hostname.includes('.')) return null;
  return url.host.length<=255?url.origin:null;
 } catch { return null; }
}
/** A site as a person reads it: its host alone; `http://` stays in view, because what is typed there is not kept private on its way.
 * @param {string} site */
export const siteWords=site=>site.replace(/^https:\/\//,'');
