import { areas } from './messages/areas.mjs';
// Every area's words in one catalogue per language (#2523). No two areas define a key (scripts/check-i18n.mjs), so the
// order they are put together in changes nothing.
const together = language => Object.assign({}, ...Object.values(areas).map(area => area[language]));
export const messages = { en: together('en'), ar: together('ar') };
export const localeFor = language => language === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US-u-nu-latn';
// A counted string's form (#1415). Its key is a base and one of four endings, the forms Egyptian Arabic takes: One,
// Two, Few (3 to 10, and 103 to 110 on) and Many (0, 11 and up), picked by Arabic's own plural rules so both catalogues
// share one rule; English words Few and Many alike. Returns [key, ...values], the values being the count alone unless
// others are given, to spread into t().
const arabicCount = new Intl.PluralRules('ar');
const forms = { one: 'One', two: 'Two', few: 'Few' };
export const counted = (base, count, ...values) => [base + (forms[arabicCount.select(count)] ?? 'Many'), ...(values.length ? values : [count])];
export function i18n(language = 'en') {
 const catalogue = messages[language];
 return { language, locale: localeFor(language), t(key, ...values) {
  if (!Object.hasOwn(catalogue, key)) throw new Error(`Missing message: ${key}`);
  return catalogue[key].replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)] ?? ''));
 } };
}
