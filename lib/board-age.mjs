// How long ago a Task was made, as its face says it (#2156; the Engine's own page: `timeAgo(created_at)`): the largest whole
// unit. Seconds since the epoch, as the Engine keeps them.
const units = /** @type {const} */([['year', 365 * 24 * 3600], ['month', 30 * 24 * 3600], ['day', 24 * 3600], ['hour', 3600], ['minute', 60]]);

/**
 * @param {number|null|undefined} at when the Task was made, in seconds since the epoch @param {string} locale the reader's locale
 * @param {number} [now] the time now, in milliseconds
 * @returns {string} empty when the Engine gave no time
 */
export function ageWords(at, locale, now = Date.now()) {
 if (typeof at !== 'number' || !Number.isFinite(at)) return '';
 const seconds = Math.max(0, Math.floor(now / 1000 - at));
 const format = new Intl.RelativeTimeFormat(locale, { numeric: 'always', style: 'short' });
 for (const [unit, size] of units) if (seconds >= size) return format.format(-Math.floor(seconds / size), unit);
 return format.format(-seconds, 'second');
}

/**
 * How long something has gone on since `at`, in its largest whole unit, a minute the smallest (#4908): a Run at work.
 * @param {number|null|undefined} at when it began, in seconds since the epoch @param {string} locale the reader's locale
 * @param {number} [now] the time now, in milliseconds
 * @returns {string} empty when the Engine gave no time
 */
export function forWords(at, locale, now = Date.now()) {
 if (typeof at !== 'number' || !Number.isFinite(at)) return '';
 const seconds = Math.max(0, Math.floor(now / 1000 - at));
 const words = (/** @type {number} */ count, /** @type {string} */ unit) => new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(count);
 for (const [unit, size] of units) if (seconds >= size) return words(Math.floor(seconds / size), unit);
 return `<${words(1, 'minute')}`;
}
