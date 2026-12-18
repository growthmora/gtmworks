import { i18n, locale } from './i18n.mjs';
/**
 * @param {string | null} value
 * @param {Intl.DateTimeFormatOptions} [more] extra formatting, e.g. hour and minute (and the viewer's zone with `timeZone: undefined`)
 */
export function workDate(value, more) {
 if (!value) return i18n().t('noDate');
 const parsed = new Date(value);
 return Number.isNaN(parsed.getTime()) ? i18n().t('noDate') : parsed.toLocaleDateString(locale, {day:'numeric', month:'long', timeZone:'UTC', ...more});
}
