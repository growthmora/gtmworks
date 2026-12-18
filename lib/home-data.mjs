import { i18n, locale } from './i18n.mjs';
export const metricValue = value => value == null ? i18n().t('unavailable') : new Intl.NumberFormat(locale).format(value);
