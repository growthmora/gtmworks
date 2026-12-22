import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanKit, contrast, inkOn, plainKit, wholeShares } from '../lib/studio/brand.mjs';
import { captionFor, checkPost, lengthOn } from '../lib/studio/check.mjs';
import { cleanSlide, designSlides, formats, groundOf, slideKinds } from '../lib/studio/slides.mjs';
import { brandSkill, brandText } from '../lib/studio/brand-skill.mjs';

// The Brand of a Company (lab): its kit, the check every caption is read by, and the slides drawn from it.
const rules = found => found.map(one => one.rule);
const kit = cleanKit({
 words: [{ avoid: 'cheap', use: 'good value' }, { avoid: 'رخيص', use: 'سعره مناسب' }, { avoid: 'clients', use: '' }],
 calls: ['Book a tasting at the link in our bio'], rules: { prices: false, promises: true, call: true, hashtags: 2, emoji: 1, shouting: true },
 pillars: [{ name: 'Craft', share: 50 }, { name: 'People', share: 25 }, { name: 'Offers', share: 25 }],
});
const post = (caption, more = {}) => ({ caption, channels: ['facebook'], slides: [], ...more });

test('a call to action is offered only where it makes sense: no email sends its reader to a bio', () => {
 const two = cleanKit({ calls: ['Order from the link in bio', 'اطلب من اللينك في البايو', 'Write to us'] });
 const asked = channels => checkPost({ caption: 'Two farms this month.', slides: [{}], channels }, two).find(one => one.rule === 'call')?.swap;
 assert.equal(asked(['instagram', 'facebook']), 'Order from the link in bio');
 assert.equal(asked(['email']), 'Write to us'); assert.equal(asked(['linkedin', 'x']), 'Write to us');
 assert.equal(checkPost({ caption: 'Two farms this month.', slides: [{}], channels: ['email'] }, cleanKit({ calls: ['Link in bio'] })).find(one => one.rule === 'call')?.swap, undefined, 'and none is offered when none fits');
 assert.equal(designSlides({ caption: 'Two farms.', format: 'carousel', channels: ['linkedin'] }, two).at(-1).title, 'Write to us');
});
test('a kit from anything is whole: wrong fields take their defaults and lists are cut to size', () => {
 assert.deepEqual(cleanKit(null), cleanKit({}));
 assert.deepEqual(cleanKit(cleanKit(null)), cleanKit(null), 'cleaning a clean kit changes nothing');
 const odd = cleanKit({ palette: { ink: 'red', paper: '#abcdef' }, face: 'comic', words: [{ avoid: ' ' }, 'x', { avoid: 'a', use: 5 }], rhythm: { days: [9, 1, 1], times: ['25:00', '09:30'], channels: ['myspace'], zone: 'Mars/Base' }, dates: [{ date: '2026-02-30x', name: 'No' }, { date: '2026-03-01', name: 'Yes' }], hashtags: ['##Two Words', 'x', 'x'] });
 assert.equal(odd.palette.ink, plainKit.palette.ink); assert.equal(odd.palette.paper, '#ABCDEF'); assert.equal(odd.face, 'modern');
 assert.deepEqual(odd.words, [{ avoid: 'a', use: '' }]);
 assert.deepEqual([odd.rhythm.days, odd.rhythm.times, odd.rhythm.channels, odd.rhythm.zone], [[1], ['09:30'], plainKit.rhythm.channels, '']);
 assert.deepEqual(odd.dates, [{ date: '2026-03-01', name: 'Yes' }]);
 assert.deepEqual(odd.hashtags, ['TwoWords', 'x']);
});
test('pillar shares always add to 100, and two pillars never share a key', () => {
 for (const shares of [[1, 1, 1], [0, 0], [33, 33, 33, 1], [100]]) assert.equal(wholeShares(shares).reduce((a, b) => a + b, 0), 100);
 const twice = cleanKit({ pillars: [{ name: 'Tips', share: 1 }, { name: 'Tips', share: 1 }, { name: 'نصائح', share: 1 }] }).pillars;
 assert.deepEqual(twice.map(one => one.key), ['tips', 'tips-2', 'نصائح']);
});
test('a word the Company never writes is found whole, whatever its case, with the word to use instead', () => {
 const found = checkPost(post('Cheap beans? Cheaper is not cheap. Save this.'), kit).filter(one => one.rule === 'wordSwap');
 assert.deepEqual(found.map(one => [one.start, one.end, one.swap]), [[0, 5, 'good value'], [28, 33, 'good value']]);
 assert.deepEqual(rules(checkPost(post('Our clients, join us'), kit)), ['wordAvoid']);
});
test('Arabic is read as people type it: marks, joined letters, the article and an ending', () => {
 for (const text of ['ده رخيص جدا، احجز', 'والرخيص غالي، احجز', 'رَخِيص، احجز', 'بن رخيصة، احجز']) assert.ok(rules(checkPost(post(text), kit)).includes('wordSwap'), text);
 assert.ok(!rules(checkPost(post('ترخيص المحل طلع، احجز مكانك'), kit)).includes('wordSwap'), 'a word inside another word is not the word');
});
test('prices, promises, shouting and counts are marked where they stand', () => {
 const text = 'GUARANTEED BEST CUP!! Only EGP 1,250.50. Or 90 جنيه 😀😀 #a #b #c';
 const found = checkPost(post(text), kit), at = rule => found.filter(one => one.rule === rule).map(one => text.slice(one.start, one.end));
 assert.deepEqual(at('price'), ['EGP 1,250.50', '90 جنيه']);
 assert.deepEqual(at('promise'), ['GUARANTEED']);
 assert.deepEqual(at('exclaim'), ['!!']);
 assert.deepEqual(at('hashtags'), ['#c']);
 assert.ok(rules(found).includes('emoji') && rules(found).includes('call') && rules(found).includes('shouting'));
 assert.equal(found[0].level, 'fix', 'what must change comes first');
 const calm = cleanKit({ ...kit, rules: { prices: true, promises: false, call: false, hashtags: 9, emoji: 9, shouting: false } });
 assert.deepEqual(checkPost(post(text), calm), []);
});
test('each channel is held to what it takes, on its own caption', () => {
 const long = `${'word '.repeat(70)}. Join us`;
 const found = checkPost({ caption: long, channels: ['x', 'linkedin'], slides: [] }, kit);
 assert.deepEqual(found.filter(one => one.rule === 'long').map(one => [one.channel, one.values[1]]), [['x', 280]]);
 assert.ok(!rules(checkPost({ caption: long, variants: { x: 'Short. Join us' }, channels: ['x'], slides: [] }, kit)).includes('long'));
 assert.equal(lengthOn('see https://example.com/a/very/long/address/indeed', 'x'), 27);
 assert.equal(captionFor({ caption: 'a', variants: { x: 'b' } }, 'x'), 'b');
 assert.deepEqual(checkPost({ caption: 'Read more at example.com', channels: ['instagram'], slides: [{ title: 'x' }] }, kit).map(one => one.rule), ['deadLink']);
 assert.deepEqual(rules(checkPost({ caption: '', channels: [], slides: [] }, kit)), ['noChannel', 'empty']);
 assert.ok(rules(checkPost({ caption: 'Hi, join us', channels: ['instagram'], slides: [] }, kit)).includes('noPicture'));
});
test('what a slide says is checked too', () => {
 const found = checkPost({ caption: 'Join us', channels: ['facebook'], slides: [{ title: 'Cheap and cheerful', items: ['EGP 20'] }] }, kit);
 assert.deepEqual(found.map(one => [one.field, one.rule]), [['slides', 'wordSwap'], ['slides', 'price']]);
});
test('words on any ground of any palette can be read', () => {
 const odd = { ink: '#777777', paper: '#888888', accent: '#7F7F7F', second: '#FFFF00' };
 for (const palette of [plainKit.palette, odd]) for (const ground of [0, 1, 2, 3]) { const { back, words } = groundOf(palette, ground); assert.ok(contrast(back, words) >= 4.5, `${words} on ${back}`); }
 assert.equal(inkOn('#000000', plainKit.palette), plainKit.palette.paper);
});
test('a caption becomes slides with no model: its first sentence, its list, its figure, its last call', () => {
 const caption = 'Three things ruin a good cup.\n\n1. Water that is too hot\n2. Beans ground last week\n3. Rushing the pour\n\nSave this for tomorrow morning. #coffee';
 const slides = designSlides({ caption, format: 'carousel', pillar: 'craft' }, kit);
 assert.equal(slides[0].t, 'headline'); assert.equal(slides[0].title, 'Three things ruin a good cup'); assert.equal(slides[0].kicker, 'Craft');
 assert.deepEqual(slides.find(one => one.t === 'list')?.items, ['Water that is too hot', 'Beans ground last week', 'Rushing the pour']);
 assert.equal(slides[slides.length - 1].title, 'Save this for tomorrow morning');
 assert.ok(slides.every(one => !JSON.stringify(one).includes('#coffee')));
 assert.equal(designSlides({ caption, format: 'post' }, kit).length, 1);
 assert.notDeepEqual(designSlides({ caption: 'One idea.', format: 'post' }, kit, 0), designSlides({ caption: 'One idea.', format: 'post' }, kit, 1), 'another arrangement of the same words');
 for (const format of Object.keys(formats)) for (const text of ['', 'ا', caption]) for (const turn of [0, 1, 2, 3]) { const made = designSlides({ caption: text, title: 'T', format }, kit, turn); assert.ok(made.length >= 1 && made.length <= 10); assert.deepEqual(made, made.map(cleanSlide)); assert.ok(made.every(one => slideKinds.includes(one.t))); }
});
test('the Agents are told the kit in words, and never a number they could take for a rule that is off', () => {
 const text = brandText(kit);
 assert.match(text, /Never write "cheap"\. Write "good value"\./); assert.match(text, /Never put a price/); assert.match(text, /Craft \(key `craft`\): 50%/); assert.match(text, /instagram: at most 2200 characters, folded after 125, and a link/);
 assert.doesNotMatch(brandText({ rules: { prices: true, promises: false } }), /price|promise/i);
 assert.match(brandSkill(kit), /^---\nname: gtmworks-brand\ndescription: /);
});
