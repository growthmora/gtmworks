// The platforms a channel of a card's content may name (#5837): each one's key, as a submission holds it, with the message
// its name is in (messages/content.en.json). Its logo is the Add-on's own file, platforms/<key>.svg, so a page asks no
// platform for anything. The store checks a submission by this list (../store/content.mjs), the page draws from it, and
// the Agents' tool names the same keys (lib/engine/gtmworks-plugin/board.py). This file imports nothing.
export const platforms=Object.freeze({
 facebook:'contentPlatformFacebook',instagram:'contentPlatformInstagram',tiktok:'contentPlatformTiktok',youtube:'contentPlatformYoutube',linkedin:'contentPlatformLinkedin',
 x:'contentPlatformX',threads:'contentPlatformThreads',whatsapp:'contentPlatformWhatsapp',telegram:'contentPlatformTelegram',snapchat:'contentPlatformSnapchat',
 email:'contentPlatformEmail',website:'contentPlatformWebsite',other:'contentPlatformOther'});
/** The platforms of some channels, each once, in the channels' order. @param {{platform?:string|null}[]} channels @returns {string[]} */
export const platformsOf=channels=>[...new Set(channels.flatMap(one=>one.platform?[one.platform]:[]))];
