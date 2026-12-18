import { areas } from './messages/areas.mjs';
// The interface's words: English only, one dark look (ADR 0070). Every area's words in one catalogue (#2523). No two
// areas define a key (scripts/check-i18n.mjs), so the order they are put together in changes nothing.
export const messages = Object.assign({}, ...Object.values(areas));
// Numbers and dates are written in English with Latin digits.
export const locale = 'en-US-u-nu-latn';
// A counted string's form (#1415). Its key is a base and one of four endings, the plural forms the Egyptian Arabic
// catalogue needed before ADR 0070: One, Two, Few (3 to 10, and 103 to 110 on) and Many (0, 11 and up), chosen by
// Arabic's plural rules. The English catalogue keeps all four, so its keys are unchanged: it writes Two as its own
// sentence ("Two tasks moved") and Few and Many with the same words. Returns [key, ...values], the values being the
// count alone unless others are given, to spread into t().
const forms = { one: 'One', two: 'Two', few: 'Few' };
const countForm = new Intl.PluralRules('ar');
export const counted = (base, count, ...values) => [base + (forms[countForm.select(count)] ?? 'Many'), ...(values.length ? values : [count])];
export function i18n() {
 return { locale, t(key, ...values) {
  if (!Object.hasOwn(messages, key)) throw new Error(`Missing message: ${key}`);
  return messages[key].replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)] ?? ''));
 } };
}
