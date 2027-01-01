// How a moment is written, for every page: the log's own words are in lib/activity-log.mjs, which comes with its page.

// Building a date formatter costs far more than using one, and the log formats a day and a time for each of up to 300
// rows while its page opens: each formatter is built once per locale, options and zone, then reused.
const formatters = new Map();
// So does asking the runtime its zone (50 microseconds, 40 times a format), and a chat's rail asks for each of its marks at
// each message scrolled past: it is asked once for all that is drawn in one go, and again for the next, so a device that
// changes zone gets a new formatter.
/** @type {string|undefined} */
let zoneNow;
const runtimeZone = () => {
 if (zoneNow === undefined) { zoneNow = new Intl.DateTimeFormat().resolvedOptions().timeZone; queueMicrotask(() => { zoneNow = undefined; }); }
 return zoneNow;
};
/** @param {string} locale @param {Intl.DateTimeFormatOptions} options */
export function dateFormatter(locale, options) {
 const zone = options.timeZone ?? runtimeZone();
 const key = `${locale}|${zone}|${JSON.stringify({ ...options, timeZone: undefined })}`;
 let formatter = formatters.get(key);
 if (!formatter) formatters.set(key, formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone: zone }));
 return formatter;
}

// A row's day in the reader's time zone (undefined: the runtime's own), as YYYY-MM-DD.
export function dayOf(iso, timeZone) {
 const parts = dateFormatter('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }).formatToParts(new Date(iso));
 const get = type => parts.find(part => part.type === type)?.value;
 return `${get('year')}-${get('month')}-${get('day')}`;
}
