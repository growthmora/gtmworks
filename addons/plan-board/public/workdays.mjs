// The working week of a time zone (#1392), read by the Add-on's automation rules (../dates.mjs) and by the page that
// makes them, which says which days a rule counts.
/**
 * The days a zone's working week has, 0 Sunday to 6 Saturday (#1392): Sunday to Thursday where the weekend is Friday and
 * Saturday (Egypt and most of the Arab world), Monday to Friday elsewhere. gtmworks keeps no Company's working week; a
 * rule counts by its zone's. @param {string} zone
 */
export function workdays(zone) {
 return fridaySaturday.has(zone)?[0,1,2,3,4]:[1,2,3,4,5];
}
/** The zones whose weekend is Friday and Saturday. */
const fridaySaturday=new Set(['Africa/Cairo','Asia/Riyadh','Asia/Qatar','Asia/Kuwait','Asia/Bahrain','Asia/Muscat','Asia/Amman','Asia/Baghdad',
 'Africa/Algiers','Africa/Tripoli','Asia/Aden','Africa/Khartoum','Asia/Jerusalem','Asia/Tel_Aviv','Asia/Damascus','Asia/Gaza','Asia/Hebron']);
