import { i18n, locale } from './i18n.mjs';
/**
 * @param {string | null} value
 * @param {Intl.DateTimeFormatOptions} [more] extra formatting, e.g. hour and minute (and the viewer's zone with `timeZone: undefined`)
 * @param {Date} [now] the time its year is left unsaid by: a part the browser hydrates passes useDrawnNow's (lib/hydrated)
 */
export function workDate(value, more, now) {
 if (!value) return i18n().t('noDate');
 const parsed = new Date(value);
 return Number.isNaN(parsed.getTime()) ? i18n().t('noDate') : parsed.toLocaleDateString(locale, {day:'numeric', month:'long', timeZone:'UTC', ...yearSaid(parsed, more && 'timeZone' in more ? more.timeZone : 'UTC', now), ...more});
}
/**
 * The year of a day written as its day and month, as part of its format: said when it is not this year, so last year's
 * "Nov 12, 2025" is not read as this year's. Every past day written without its year in every case takes it from here
 * (tests/year-said.test.mjs).
 * @param {string | number | Date} at @param {string} [zone] the zone the day is written in, the runtime's own without one @param {Date} [now]
 * @returns {{year?:'numeric'}}
 */
export function yearSaid(at, zone, now = new Date()) {
 const day = new Date(at);
 if (Number.isNaN(day.getTime())) return {};
 const year = (/** @type {Date} */ date) => !zone ? date.getFullYear() : zone === 'UTC' ? date.getUTCFullYear() : Number(date.toLocaleDateString('en-US', {year:'numeric', timeZone:zone}));
 return year(day) === year(now) ? {} : {year:'numeric'};
}
