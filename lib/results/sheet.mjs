// A sheet of figures as people have it (lab): pasted from a spreadsheet, or a CSV an ads manager exports, in English or in
// Arabic. The delimiter, the header, what each column is, the currency, how the dates are written and how the numbers are
// are read from the sheet itself, and shown so the person can correct any of them. Campaign rows of one day and channel
// are added together. Nothing is guessed about a cell that cannot be read: its row is counted as left out.

/** @typedef {'day'|'channel'|'spend'|'leads'|'sales'|'revenue'|'reach'|'clicks'|''} Field */
/** @typedef {import('./figures.mjs').Row} Row */
export const fields = /** @type {const} */ (['day', 'channel', 'spend', 'leads', 'sales', 'revenue', 'reach', 'clicks']);
export const resultChannels = ['instagram', 'facebook', 'tiktok', 'google', 'youtube', 'snapchat', 'linkedin', 'x', 'whatsapp', 'email', 'website', 'referral', 'other'];

// Each column is known by its head. The first pattern that fits wins, so the narrower names stand first.
/** @type {[Exclude<Field,''>,RegExp][]} */
const heads = [
 ['revenue', /conv(ersion)?s?\.? value|purchase.*value|revenue|sales (value|amount)|income|turnover|إيراد|الإيراد|ايراد|قيمة المبيعات|دخل/i],
 ['day', /^(day|date)$|reporting starts|^date|\bday\b|^تاريخ|التاريخ|اليوم/i],
 ['channel', /channel|platform|source|medium|network|قناة|القناة|المنصة|منصة|المصدر/i],
 ['spend', /amount spent|spend|spent|^cost( \(|$)|^cost$|budget used|الإنفاق|إنفاق|انفاق|المصروف|تكلفة الإعلان|المبلغ/i],
 ['sales', /purchases?|orders?|sales|customers|مبيعات|طلبات|الطلبات|شراء/i],
 ['leads', /leads?|results|conversions?|sign.?ups|messages|enquir|inquir|عملاء محتملين|محتمل|ليدز|النتائج|رسائل/i],
 ['reach', /reach|الوصول|وصول/i],
 ['clicks', /clicks?|نقرات|النقرات/i],
];
const notThese = /cost per|per result|per lead|cpl|cpa|cpc|cpm|ctr|roas|rate|%|frequency|unique|تكلفة ال(عميل|نتيجة)/i;
/** @type {[string,RegExp][]} */
const names = [['instagram', /insta|^ig\b|[إا]نست/i], ['facebook', /facebook|^fb\b|^meta|audience network|messenger|فيس/i], ['tiktok', /tik ?tok|تيك/i], ['youtube', /you ?tube|يوتيوب/i], ['google', /google|adwords|search|جوجل/i], ['snapchat', /snap|سناب/i], ['linkedin', /linked ?in|لينكد/i], ['x', /^x$|twitter|تويتر/i], ['whatsapp', /whats|واتس/i], ['email', /e-?mail|newsletter|mailchimp|klaviyo|بريد|ايميل|إيميل/i], ['website', /web|site|organic|direct|seo|موقع/i], ['referral', /referr|word of mouth|friend|ترشيح/i], ['other', /^other|أخرى|اخرى/i]];
/** The channel a name is, one of gtmworks's own when it is known, else the name itself. @param {string} name */
export const channelOf = name => { const said = name.trim(); return names.find(([, pattern]) => pattern.test(said))?.[0] ?? said.slice(0, 60); };

const western = (/** @type {string} */ text) => text.replace(/[٠-٩]/g, one => String(one.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, one => String(one.charCodeAt(0) - 0x6f0)).replace(/٫/g, '.').replace(/٬/g, ',').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
/** A cell as a number: “1,234.50”, “1.234,50”, “EGP 1,200”; undefined for an empty one, null for one that is not a number. @param {string} cell */
export function numberIn(cell) {
 const said = western(cell).trim();
 if (!said || /^(-|–|—|n\/?a|null)$/i.test(said)) return undefined;
 const found = /^[^\d-]{0,8}(\d[\d.,\s\u00a0]*)[^\d]{0,8}$/.exec(said); if (!found) return null;
 let digits = found[1].replace(/[\s\u00a0]/g, '').replace(/[.,]$/, '');
 const comma = digits.lastIndexOf(','), dot = digits.lastIndexOf('.');
 if (comma >= 0 && dot >= 0) digits = comma > dot ? digits.replace(/\./g, '').replace(',', '.') : digits.replace(/,/g, '');
 else if (comma >= 0) digits = /^\d{1,3}(,\d{3})+$/.test(digits) ? digits.replace(/,/g, '') : /,\d{1,2}$/.test(digits) && digits.indexOf(',') === comma ? digits.replace(',', '.') : digits.replace(/,/g, '');
 else if (dot >= 0 && digits.indexOf('.') !== dot) digits = digits.replace(/\./g, '');
 const value = Number(digits); return Number.isFinite(value) ? value : null;
}
const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const arabicMonths = [/^يناير/, /^فبراير/, /^مارس/, /^[أا]بريل/, /^مايو/, /^يوني[وه]/, /^يولي[وه]/, /^[أا]غسطس/, /^سبتمبر/, /^[أا]كتوبر/, /^نوفمبر/, /^ديسمبر/];
const monthOf = (/** @type {string} */ word) => { const at = months.indexOf(word.slice(0, 3).toLowerCase()); return at >= 0 ? at + 1 : arabicMonths.findIndex(one => one.test(word)) + 1; };
const real = (/** @type {number} */ year, /** @type {number} */ month, /** @type {number} */ day) => { const at = new Date(Date.UTC(year, month - 1, day)); return year >= 2000 && year < 2100 && at.getUTCMonth() === month - 1 && at.getUTCDate() === day ? at.toISOString().slice(0, 10) : null; };
/** A cell as a day. @param {string} cell @param {boolean} dayFirst @param {number} year the year of a date that names none @returns {string|null} */
export function dayIn(cell, dayFirst, year) {
 const said = western(cell).trim().replace(/[T ]\d{1,2}:\d{2}.*$/, '');
 let at = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(said); if (at) return real(+at[1], +at[2], +at[3]);
 at = /^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2}|\d{4}))?$/.exec(said);
 if (at) { const full = at[3] ? +at[3] + (at[3].length === 2 ? 2000 : 0) : year; return dayFirst ? real(full, +at[2], +at[1]) : real(full, +at[1], +at[2]); }
 const word = /[\p{L}]{3,}/u.exec(said.replace(/^(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*,?\s*/i, ''))?.[0], month = word ? monthOf(word) : 0; if (!month) return null;
 const all = said.match(/\d+/g) ?? [], day = all.find(one => one.length <= 2), full = all.find(one => one.length === 4) ?? (all.length > 1 ? `20${all[all.length - 1]}` : String(year));
 return day ? real(+full, month, +day) : null;
}
/** Text as cells, by its own delimiter, with quoted cells whole. @param {string} text @returns {string[][]} */
export function cellsOf(text) {
 const body = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'), first = body.split('\n').find(line => line.trim()) ?? '';
 const by = ['\t', ';', ','].map(mark => ({ mark, many: first.split(mark).length })).sort((a, b) => b.many - a.many)[0], mark = first.includes('\t') ? '\t' : by.many > 1 ? by.mark : ',';
 /** @type {string[][]} */ const rows = []; let row = [''], quoted = false;
 for (let i = 0; i < body.length; i++) {
  const one = body[i];
  if (quoted) { if (one === '"') { if (body[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else quoted = false; } else row[row.length - 1] += one; }
  else if (one === '"' && !row[row.length - 1].trim()) { row[row.length - 1] = ''; quoted = true; }
  else if (one === mark) row.push('');
  else if (one === '\n') { rows.push(row); row = ['']; }
  else row[row.length - 1] += one;
 }
 rows.push(row);
 return rows.map(cells => cells.map(cell => cell.trim())).filter(cells => cells.some(Boolean));
}
const currencyIn = (/** @type {string} */ text) => /\b(EGP|SAR|AED|USD|EUR|GBP|KWD|QAR|BHD|OMR|JOD|MAD|TRY|INR|CAD|AUD)\b/.exec(text)?.[1] ?? (/ج\.?م|جنيه/.test(text) ? 'EGP' : /ر\.?س|ريال/.test(text) ? 'SAR' : /د\.?إ|درهم/.test(text) ? 'AED' : /€/.test(text) ? 'EUR' : /£/.test(text) ? 'GBP' : /\$/.test(text) ? 'USD' : '');
/**
 * What a sheet is, before anything is read from it: its cells, its head, what each column seems to be, how its days are
 * written (`dayFirst`, and whether that is certain) and its currency.
 * @param {string} text
 */
export function lookAt(text) {
 const cells = cellsOf(text), width = Math.max(0, ...cells.slice(0, 50).map(row => row.length));
 // The head is the first of the first rows with two cells whose names are known; an export often has a title over it.
 const known = (/** @type {string[]} */ row) => row.filter(cell => cell && !notThese.test(cell) && heads.some(([, pattern]) => pattern.test(cell)) && dayIn(cell, true, 2020) === null).length;
 const at = cells.slice(0, 8).findIndex(row => known(row) >= 2), head = at >= 0 ? cells[at] : null, body = cells.slice(at + 1);
 /** @type {Field[]} */ const columns = Array.from({ length: width }, () => '');
 if (head) for (const [field, pattern] of heads) { if (columns.includes(field)) continue; const found = head.findIndex((cell, i) => !columns[i] && cell && !notThese.test(cell) && pattern.test(cell)); if (found >= 0) columns[found] = field; }
 const sample = body.slice(0, 200), filled = (/** @type {number} */ i) => sample.map(row => row[i] ?? '').filter(Boolean);
 if (!columns.includes('day')) { const found = columns.findIndex((field, i) => !field && filled(i).length > 0 && filled(i).every(cell => dayIn(cell, true, 2020) || dayIn(cell, false, 2020))); if (found >= 0) columns[found] = 'day'; }
 if (!columns.includes('channel')) { const found = columns.findIndex((field, i) => !field && filled(i).length > 0 && filled(i).filter(cell => names.some(([, pattern]) => pattern.test(cell))).length >= filled(i).length * .6); if (found >= 0) columns[found] = 'channel'; }
 const dates = columns.indexOf('day') >= 0 ? filled(columns.indexOf('day')).map(western) : [], parts = dates.flatMap(cell => { const said = /^(\d{1,2})[-/.](\d{1,2})(?:[-/.]\d{2,4})?$/.exec(cell); return said ? [[+said[1], +said[2]]] : []; });
 const firstBig = parts.some(([a]) => a > 12), secondBig = parts.some(([, b]) => b > 12);
 return { cells: body, head, columns, dayFirst: !secondBig || firstBig, dayKnown: !parts.length || firstBig !== secondBig, currency: currencyIn(`${head?.join(' ') ?? ''} ${sample.slice(0, 5).flat().join(' ')}`) };
}
/**
 * The rows of a sheet, one a day and channel, and how many of its lines could not be read.
 * @param {string[][]} cells @param {{columns:Field[],dayFirst:boolean,channel:string,today:string}} how @returns {{rows:Row[],left:number,later:number}}
 */
export function readRows(cells, { columns, dayFirst, channel, today }) {
 /** @type {Map<string,Row>} */ const rows = new Map(); let left = 0, later = 0;
 const at = (/** @type {Field} */ field) => columns.indexOf(field), year = Number(today.slice(0, 4)), dayAt = at('day'), channelAt = at('channel');
 for (const cell of cells) {
  const day = dayAt >= 0 ? dayIn(cell[dayAt] ?? '', dayFirst, year) : null, name = channelAt >= 0 ? channelOf(cell[channelAt] ?? '') : channel;
  /** @type {any} */ const values = {}; let bad = false;
  for (const field of fields.slice(2)) { const i = at(field); if (i < 0) continue; const value = numberIn(cell[i] ?? ''); if (value === null) bad = true; else if (value !== undefined) values[field] = field === 'spend' || field === 'revenue' ? Math.round(value * 100) / 100 : Math.round(value); }
  if (!day || !name || bad || !Object.keys(values).length) { left += 1; continue; }
  if (day > today) { later += 1; continue; }
  const key = `${day} ${name}`, held = rows.get(key);
  if (!held) rows.set(key, { day, channel: name, ...values });
  else for (const field of Object.keys(values)) /** @type {any} */ (held)[field] = Math.round(((/** @type {any} */ (held)[field] ?? 0) + values[field]) * 100) / 100;
 }
 return { rows: [...rows.values()].sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : a.channel.localeCompare(b.channel)), left, later };
}
