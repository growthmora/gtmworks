// A time zone by its IANA name ("Africa/Cairo"), as a browser says its own and as a request names one.

// The zones a browser may still say by a name IANA has replaced, which the Engine does not know (v0.23.0
// zoneinfo.available_timezones, against Intl.supportedValuesOf('timeZone')).
/** @type {Record<string,string>} */
const renamed={'Africa/Asmera':'Africa/Asmara','America/Buenos_Aires':'America/Argentina/Buenos_Aires','America/Catamarca':'America/Argentina/Catamarca',
 'America/Cordoba':'America/Argentina/Cordoba','America/Godthab':'America/Nuuk','America/Indianapolis':'America/Indiana/Indianapolis','America/Jujuy':'America/Argentina/Jujuy',
 'America/Louisville':'America/Kentucky/Louisville','America/Mendoza':'America/Argentina/Mendoza','Asia/Calcutta':'Asia/Kolkata','Asia/Katmandu':'Asia/Kathmandu',
 'Asia/Rangoon':'Asia/Yangon','Asia/Saigon':'Asia/Ho_Chi_Minh','Atlantic/Faeroe':'Atlantic/Faroe','Europe/Kiev':'Europe/Kyiv','Pacific/Enderbury':'Pacific/Kanton',
 'Pacific/Ponape':'Pacific/Pohnpei','Pacific/Truk':'Pacific/Chuuk'};
/** The zone this browser is in, or null when it does not say. @returns {string|null} */
export const browserZone=()=>{ try { const zone=Intl.DateTimeFormat().resolvedOptions().timeZone; return renamed[zone]??(zone||null); } catch { return null; } };

const zoneName=/^[A-Za-z_+-]{1,40}(\/[A-Za-z0-9_+-]{1,40}){0,2}$/;
/** The zone a request names when this runtime knows it. @param {unknown} name @returns {string|undefined} */
export function knownZone(name) {
 if(typeof name!=='string'||!zoneName.test(name)) return undefined;
 try { new Intl.DateTimeFormat('en-US',{timeZone:name}); return name; } catch { return undefined; }
}
