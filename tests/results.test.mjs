import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byChannel, daily, figure, goalsNow, measureOf, saysOf, windowOf } from '../lib/results/figures.mjs';
import { cellsOf, channelOf, dayIn, lookAt, numberIn, readRows } from '../lib/results/sheet.mjs';

const today = '2026-12-22';
const read = (text, more = {}) => { const seen = lookAt(text); return { seen, ...readRows(seen.cells, { columns: seen.columns, dayFirst: seen.dayFirst, channel: 'instagram', today, ...more }) }; };

test('a Meta Ads export is read as it is: its title line, its campaigns added up by day, its other columns left alone', () => {
 const { seen, rows, left } = read('Copperleaf report\nCampaign name,Day,Platform,Results,Cost per result,Amount spent (EGP),Reach,"Link clicks"\n"Autumn, one",2026-12-01,facebook,3,40,"1,120.50",900,31\nAutumn two,2026-12-01,Facebook,2,40,80,100,4\nAutumn two,2026-12-02,instagram,,,60,200,\nTotal,,,5,,"1,260.50",,');
 assert.deepEqual(seen.columns, ['', 'day', 'channel', 'leads', '', 'spend', 'reach', 'clicks']); assert.equal(seen.currency, 'EGP');
 assert.deepEqual(rows, [{ day: '2026-12-01', channel: 'facebook', spend: 1200.5, leads: 5, reach: 1000, clicks: 35 }, { day: '2026-12-02', channel: 'instagram', spend: 60, reach: 200 }]);
 assert.equal(left, 1, 'the total line has no day and is left out');
});
test('an Arabic sheet is read, its digits, its heads and its months included', () => {
 const { seen, rows } = read('التاريخ\tالمنصة\tالإنفاق\tعملاء محتملين\n١ ديسمبر ٢٠٢٦\tانستجرام\t١٬٢٠٠٫٥٠ ج.م\t١٢\n2 ديسمبر 2026\tتيك توك\t٣٠٠\t٤');
 assert.equal(seen.currency, 'EGP');
 assert.deepEqual(rows, [{ day: '2026-12-01', channel: 'instagram', spend: 1200.5, leads: 12 }, { day: '2026-12-02', channel: 'tiktok', spend: 300, leads: 4 }]);
});
test('the order of day and month is read from the sheet, and said to be unsure when it does not show', () => {
 assert.deepEqual(['13/12/2026', '12/13/2026', '01/02/2026'].map(day => { const { dayFirst, dayKnown } = lookAt(`Date,Leads\n${day},4`); return [dayFirst, dayKnown]; }), [[true, true], [false, true], [true, false]]);
 assert.equal(read('Date,Leads\n12/13/2026,4').rows[0].day, '2026-12-13');
});
test('a sheet with no head is read by what its cells are', () => {
 const { seen } = read('2026-12-01;tiktok;4;100\n2026-12-02;tiktok;5;90');
 assert.deepEqual(seen.columns, ['day', 'channel', '', '']); assert.equal(seen.head, null);
});
test('a day still to come, a word for a number and a line with no figure are left out and counted', () => {
 const { rows, left, later } = read('Day,Leads\n2026-12-24,3\n2026-12-20,many\n2026-12-20,\n2026-12-21,2');
 assert.deepEqual(rows, [{ day: '2026-12-21', channel: 'instagram', leads: 2 }]); assert.equal(left, 2); assert.equal(later, 1);
});
test('numbers and days as people write them', () => {
 assert.deepEqual(['1,234.50', '1.234,50', '1,234', '12,5', 'EGP 1,200', '$1 200', '٣٤', '—', '', 'abc', '1.234.567'].map(numberIn), [1234.5, 1234.5, 1234, 12.5, 1200, 1200, 34, undefined, undefined, null, 1234567]);
 assert.deepEqual([['21 Dec 2026'], ['Dec 21, 2026'], ['21/12/26'], ['2026-12-21 00:00'], ['31/2/2026'], ['Mon, 21 Dec']].map(([day]) => dayIn(day, true, 2026)), ['2026-12-21', '2026-12-21', '2026-12-21', '2026-12-21', null, '2026-12-21']);
 assert.deepEqual(['IG', 'Google Ads', 'Newsletter', 'Our stand'].map(channelOf), ['instagram', 'google', 'email', 'Our stand']);
 assert.deepEqual(cellsOf('a,"b ""c"", d"\n"two\nlines",e'), [['a', 'b "c", d'], ['two\nlines', 'e']]);
});

const days = (from, many, row) => Array.from({ length: many }, (_, at) => ({ day: new Date(Date.parse(from) + at * 86400000).toISOString().slice(0, 10), ...row }));
test('a period ends yesterday until today has a figure, and stands beside the same days before it', () => {
 const rows = days('2026-12-08', 14, { channel: 'instagram', spend: 10, leads: 2 });
 const window = windowOf(rows, today, 7);
 assert.deepEqual(window, { from: '2026-12-15', to: '2026-12-21', days: 7, was: { from: '2026-12-08', to: '2026-12-14' } });
 assert.equal(windowOf([...rows, { day: today, channel: 'x', leads: 1 }], today, 7).to, today);
 assert.deepEqual(figure(rows, window, 'leads'), { value: 14, was: 14, change: 0 });
});
test('what nobody gave is never a zero, and a cost per lead uses only days that give both', () => {
 assert.equal(measureOf([{ day: today, channel: 'x', spend: 5 }], 'leads'), null);
 assert.equal(measureOf([{ day: today, channel: 'x', spend: 50 }, { day: today, channel: 'email', leads: 9 }, { day: today, channel: 'tiktok', spend: 30, leads: 3 }], 'costPerLead'), 10);
 assert.deepEqual(daily([{ day: '2026-12-02', channel: 'x', leads: 3 }], { from: '2026-12-01', to: '2026-12-02' }, 'leads'), [{ day: '2026-12-01', value: null }, { day: '2026-12-02', value: 3 }]);
});
test('a channel that takes more than it brings is said, a small change is not', () => {
 const rows = [...days('2026-12-01', 21, { channel: 'instagram', spend: 60, leads: 6 }), ...days('2026-12-01', 21, { channel: 'tiktok', spend: 40, leads: 1 })], window = windowOf(rows, today, 7);
 const said = saysOf(rows, window, { leads: 200 }, today);
 assert.deepEqual(said.map(one => one.key), ['heavy', 'cheapest', 'goalOn_leads']);
 assert.deepEqual(said[0], { key: 'heavy', values: [40, 14], tone: 'bad', channel: 'tiktok' }); assert.equal(said[1].channel, 'instagram');
 assert.deepEqual(saysOf([], windowOf([], today, 7), {}, today), []);
 assert.deepEqual(byChannel(rows, window).map(one => [one.channel, one.leads, one.costPerLead]), [['instagram', 42, 10], ['tiktok', 7, 40]]);
});
test('a goal is held to the pace of the days told so far', () => {
 const [leads] = goalsNow(days('2026-12-01', 15, { channel: 'x', leads: 2 }), { leads: 60, spend: 0 }, today);
 assert.equal(leads.value, 30); assert.equal(leads.share, .5); assert.equal(Math.round(leads.pace), 62);
 assert.equal(Math.round(goalsNow(days('2026-12-01', 15, { channel: 'x', leads: 2 }).reverse(), { leads: 60 }, today)[0].pace), 62, 'whatever the order of the rows');
});
