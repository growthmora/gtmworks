// The working week of a time zone (#1392), read by the Add-on's automation rules (../dates.mjs) and by the page that
// makes them, which says which days a rule counts.
/**
 * The days a zone's working week has, 0 Sunday to 6 Saturday (#1392): Sunday to Thursday where the weekend is Friday and
 * Saturday (the countries of the table below), Monday to Friday in every zone not in it. gtmworks keeps no Company's
 * working week; a rule counts by its zone's. @param {string} zone
 */
export function workdays(zone) {
 return fridaySaturday.has(zone)?[0,1,2,3,4]:[1,2,3,4,5];
}
/**
 * The zones whose weekend is Friday and Saturday, by country: the table Hermes gave on #1392 (2026-12-06), each row its
 * country's official working week. The United Arab Emirates moved to a Saturday and Sunday weekend in 2022, so Asia/Dubai
 * is not here. A Company's own working week, when Omar decides on one, replaces this table.
 */
const fridaySaturday=new Set([
 'Africa/Cairo', // Egypt
 'Asia/Riyadh', // Saudi Arabia
 'Asia/Kuwait', // Kuwait
 'Asia/Qatar', // Qatar
 'Asia/Bahrain', // Bahrain
 'Asia/Muscat', // Oman
 'Asia/Amman', // Jordan
 'Asia/Baghdad', // Iraq
 'Asia/Damascus', // Syria
 'Asia/Aden', // Yemen
 'Africa/Tripoli', // Libya
 'Africa/Algiers', // Algeria
 'Africa/Khartoum', // Sudan
 'Asia/Jerusalem', 'Asia/Tel_Aviv', // Israel (Asia/Tel_Aviv is the same zone's older name)
]);
