// The words of a piece of HTML a reply or a page holds (#1489): its tags taken out, then its character references read
// (so an escaped `&lt;T&gt;` stays words), and its spaces made one. Shared by an artifact's title (lib/reply-embeds.mjs) and a link card's (lib/link-card.mjs).
const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
/** @param {string} value */
export const htmlWords=value=>value.replace(/<[^>]*>/g,' ').replace(/&(amp|lt|gt|quot|apos|nbsp);|&#(\d{1,6});|&#x([0-9a-f]{1,6});/gi,(_,named,decimal,hex)=>{
 if(named) return entities[/** @type {keyof typeof entities} */(named.toLowerCase())];
 const code=decimal?Number(decimal):parseInt(hex,16);
 return code>0&&code<0x110000?String.fromCodePoint(code):'';
}).replace(/\s+/g,' ').trim();
// A site as a person agrees to load from it: its host, without its `www.`.
/** @param {string} host */
export const siteName=host=>host.toLowerCase().replace(/^www\./,'');
