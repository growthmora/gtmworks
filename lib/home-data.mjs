import { i18n } from './i18n.mjs';
export const metricValue = (value, language = 'en') => value == null ? i18n(language).t('unavailable') : new Intl.NumberFormat(i18n(language).locale).format(value);
/** The Cards Home's "Stopped cards" counts (spec #1554): parked by a person or stopped after repeated failures (lib/board-columns.mjs cardSymbol). */
export const stoppedCount = cards => cards.filter(card => card.symbol?.kind === 'stopped' || card.symbol?.kind === 'failed').length;
