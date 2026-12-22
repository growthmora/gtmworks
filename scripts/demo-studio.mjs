import { createHash } from 'node:crypto';
import { cleanKit } from '../lib/studio/brand.mjs';
import { brandText } from '../lib/studio/brand-skill.mjs';
import { cleanContent, dayAfter, instantOf, placeIn } from '../lib/studio/posts.mjs';
import { designSlides } from '../lib/studio/slides.mjs';

// The demo Company's Studio (lab): its Brand and two months of posts around today, some out with their numbers, some
// waiting on a person, some only ideas. Every record has a fixed identity, so running it again leaves one copy.
const idOf = seed => { const hex = createHash('sha256').update(`gtmworks-demo:studio:${seed}`).digest('hex'); return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`; };

const zone = 'Africa/Cairo';
export const demoKit = (/** @type {string} */ today) => cleanKit({
  audience: 'People who make one good cup at home before work and want it to taste like the café’s.',
  tone: 'Warm, plain and a little dry. Short sentences. We explain without showing off, and we never talk down to someone who likes sugar.',
  dialect: 'Egyptian Arabic, as spoken, not formal',
  examples: ['Your grinder matters more than your kettle. Sorry to your kettle.', 'Roasted Tuesday. At your door Thursday. Gone by Sunday, if you’re anything like us.'],
  calls: ['Order from the link in bio', 'Order your box', 'Send it to the friend who still buys pre-ground'],
  hashtags: ['copperleafcoffee', 'freshlyroasted', 'cairocoffee'],
  words: [{ avoid: 'cheap', use: 'fairly priced' }, { avoid: 'consumers', use: 'coffee drinkers' }, { avoid: 'premium', use: '' }],
  never: ['Say anything about health or weight', 'Compare us with another roaster by name'],
  rules: { prices: true, promises: true, call: true, hashtags: 5, emoji: 2, shouting: true },
  palette: { ink: '#2A1A14', paper: '#FBF3EA', accent: '#C4502B', second: '#F0B67F' }, face: 'editorial',
  pillars: [{ key: 'brew', name: 'Brew better', share: 40, colour: '#5EC2B7' }, { key: 'roastery', name: 'Inside the roastery', share: 25, colour: '#8EA7FF' }, { key: 'drinkers', name: 'Our drinkers', share: 15, colour: '#E58BC0' }, { key: 'offers', name: 'Shop', share: 20, colour: '#F2A65A' }],
  offerings: [{ key: 'box', name: 'Monthly box', line: 'Two fresh roasts and a brew card, on the first of the month' }, { key: 'winter', name: 'Winter roast', line: 'Cocoa, dried orange, long finish' }, { key: 'class', name: 'Saturday brew class', line: 'Six people, two hours, one kettle each' }],
  dates: [{ date: dayAfter(today, 3), name: 'Christmas' }, { date: dayAfter(today, 10), name: 'New Year' }, { date: dayAfter(today, 24), name: 'January box ships' }],
  rhythm: { perWeek: 4, days: [0, 1, 3, 4], times: ['09:00', '18:30'], channels: ['instagram', 'facebook', 'email'], weekStart: 0, zone },
});

const ig = ['instagram'], both = ['instagram', 'facebook'];
// [key, days from today, time, status, pillar, format, channels, title, caption, maker, more]
const posts = [
  ['water', -44, '09:00', 'published', 'brew', 'carousel', both, 'Water first', 'Your coffee is 98% water.\nSo start there.\n- Filter it, or use a low-mineral bottle\n- Heat it to 94°C, just off the boil\n- Weigh it: 16 g of water for each gram of coffee\nChange only the water tomorrow and tell us what moved.\n#copperleafcoffee #freshlyroasted', 'copywriter', { numbers: { reach: 6420, likes: 412, comments: 38, saves: 366, shares: 121, clicks: 74 }, turn: 1 }],
  ['tuesday', -42, '18:30', 'published', 'roastery', 'post', ig, 'Roast day', 'We roast on Tuesdays. The whole street knows it before we open the door.\nOrder from the link in bio.\n#copperleafcoffee', 'layla', { numbers: { reach: 3110, likes: 244, comments: 19, saves: 41, shares: 22, clicks: 31 }, turn: 2 }],
  ['hana', -39, '09:00', 'published', 'drinkers', 'post', both, 'Hana’s first cup', '“I make one cup before anyone wakes up. It is the only quiet I get, and I refuse to spend it on bad coffee.”\nHana, teacher, box number 14.\n#copperleafcoffee', 'copywriter', { numbers: { reach: 3890, likes: 361, comments: 47, saves: 58, shares: 64, clicks: 22 }, turn: 0 }],
  ['grinder', -35, '09:00', 'published', 'brew', 'post', both, 'Grinder before kettle', 'Your grinder matters more than your kettle. Sorry to your kettle.\nAn even grind is most of a good cup. Spend there first.\nSend it to the friend who still buys pre-ground.\n#copperleafcoffee #freshlyroasted', 'copywriter', { numbers: { reach: 7240, likes: 533, comments: 71, saves: 402, shares: 188, clicks: 96 }, turn: 1 }],
  ['boxnov', -33, '18:30', 'published', 'offers', 'post', both, 'The box is packed', 'This month’s box: a washed Ethiopian that tastes of apricot, and a Brazilian for the mornings you want no surprises.\nOrder from the link in bio.\n#copperleafcoffee', 'jonah', { numbers: { reach: 2480, likes: 118, comments: 9, saves: 26, shares: 8, clicks: 143 }, turn: 3, offering: 'box' }],
  ['bloom', -30, '09:00', 'published', 'brew', 'reel', ['instagram', 'tiktok'], '30 seconds of patience', 'Pour a little. Wait 30 seconds. Then pour the rest.\nThose bubbles are gas leaving, and it has to leave before the good part can get out.\n#copperleafcoffee', 'copywriter', { numbers: { reach: 11800, likes: 902, comments: 84, saves: 611, shares: 340, clicks: 58 }, turn: 2 }],
  ['sack', -26, '18:30', 'published', 'roastery', 'post', ig, 'Lot 41', 'Lot 41 came in on Sunday. We cupped it eleven times and argued about it twice.\nIt wins. It goes in the winter roast.\n#copperleafcoffee #cairocoffee', 'layla', { numbers: { reach: 2870, likes: 201, comments: 24, saves: 30, shares: 12, clicks: 18 }, turn: 4 }],
  ['fridge', -23, '09:00', 'published', 'brew', 'carousel', both, 'Not in the fridge', 'Please take your coffee out of the fridge.\n- Coffee drinks up every smell around it\n- Cold beans sweat when they meet warm air\n- A closed bag in a dark cupboard is all it wants\nSend it to the friend who keeps theirs next to the onions.\n#copperleafcoffee', 'copywriter', { numbers: { reach: 9630, likes: 701, comments: 132, saves: 548, shares: 402, clicks: 67 }, turn: 0 }],
  ['classnov', -20, '18:30', 'published', 'offers', 'post', both, 'Saturday, one kettle each', 'Saturday brew class. Six people, two hours, one kettle each.\nYou leave knowing why yesterday’s cup was sour.\nBook from the link in bio.\n#copperleafcoffee', 'jonah', { numbers: { reach: 2210, likes: 96, comments: 17, saves: 44, shares: 19, clicks: 88 }, turn: 1, offering: 'class' }],
  ['omar', -17, '09:00', 'published', 'drinkers', 'post', ig, 'Two sugars, no apology', '“Two sugars. My grandfather took three. Nobody at Copperleaf has ever said a word about it.”\nSamir, taxi driver, 6 am regular.\n#copperleafcoffee #cairocoffee', 'copywriter', { numbers: { reach: 5320, likes: 588, comments: 96, saves: 71, shares: 133, clicks: 20 }, turn: 4 }],
  ['ratio', -14, '09:00', 'published', 'brew', 'post', both, 'The only ratio you need', '1:16. One gram of coffee, sixteen of water.\nStart there. Stronger? 1:15. Lighter? 1:17. Write down the one you liked.\n#copperleafcoffee #freshlyroasted', 'copywriter', { numbers: { reach: 8120, likes: 604, comments: 58, saves: 690, shares: 211, clicks: 81 }, turn: 1 }],
  ['winterarrives', -11, '18:30', 'published', 'offers', 'post', both, 'Winter roast is in', 'The winter roast is in the shop. Cocoa, dried orange, and a finish that hangs around like a good guest.\nOrder from the link in bio.\n#copperleafcoffee', 'jonah', { numbers: { reach: 3940, likes: 262, comments: 31, saves: 88, shares: 27, clicks: 236 }, turn: 2, offering: 'winter' }],
  ['cupping', -8, '09:00', 'published', 'roastery', 'reel', ['instagram', 'tiktok'], 'Why we slurp', 'Yes, we slurp. Loudly.\nIt sprays the coffee across your whole mouth, so you taste all of it at once. Try it when you are alone.\n#copperleafcoffee', 'layla', { numbers: { reach: 7710, likes: 640, comments: 77, saves: 143, shares: 260, clicks: 25 }, turn: 3 }],
  ['sour', -5, '09:00', 'published', 'brew', 'carousel', both, 'Sour or bitter?', 'Sour cup? Grind finer. Bitter cup? Grind coarser.\n- Sour means the water left too soon\n- Bitter means it stayed too long\n- Move one step, then taste again\nSave this for tomorrow morning.\n#copperleafcoffee', 'copywriter', { numbers: { reach: 8830, likes: 655, comments: 92, saves: 734, shares: 265, clicks: 70 }, turn: 2 }],
  ['frost', -2, '18:30', 'published', 'roastery', 'post', ig, 'The door sticks in December', 'The roastery door sticks in December. Push with your shoulder. There is coffee on the other side.\n#copperleafcoffee #cairocoffee', 'layla', { numbers: { reach: 2640, likes: 233, comments: 28, saves: 19, shares: 15, clicks: 9 }, turn: 5 }],
  ['lastorders', -1, '18:30', 'approved', 'offers', 'story', ig, 'Last orders before Christmas', 'Order by Wednesday, drink it by the tree.\nOrder from the link in bio.', 'jonah', { turn: 0, offering: 'winter' }],
  ['giftguide', 0, '18:30', 'approved', 'offers', 'carousel', both, 'A present for someone who has everything except good coffee', 'For the person who has everything except good coffee.\n- The winter roast, 250 g\n- Three months of the box\n- A seat at the Saturday class\nOrder from the link in bio.\n#copperleafcoffee', 'copywriter', { turn: 1, offering: 'box' }],
  ['cairocold', 1, '09:00', 'review', 'brew', 'carousel', both, 'القهوة الساقعة في الشتا', 'أيوه، قهوة ساقعة في ديسمبر.\n- ٦٠ جرام بن مطحون خشن\n- لتر مية ساقعة\n- سيبها في التلاجة ١٢ ساعة\nصفّيها الصبح، واشربها وانت لابس الجاكيت.\nابعتها لصاحبك اللي بيشرب ساقع طول السنة.\n#copperleafcoffee', 'copywriter', { turn: 0 }],
  ['steam', 2, '09:00', 'review', 'roastery', 'post', ig, 'What the first crack sounds like', 'Nine minutes in, the beans start to pop like quiet popcorn. That is first crack.\nEverything we care about happens in the ninety seconds after it.\n#copperleafcoffee #freshlyroasted', 'copywriter', { turn: 1 }],
  ['christmas', 3, '10:00', 'approved', 'drinkers', 'post', both, 'Closed today', 'We’re closed today. Make a pot, not a cup.\nBack on Sunday.\n#copperleafcoffee', 'layla', { turn: 4 }],
  ['subemail', 5, '09:00', 'review', 'offers', 'email', ['email'], 'Your January box, before anyone else sees it', 'Hello,\n\nThe January box is a cheap way to taste two farms we have wanted to work with for years.\n\nThe first is a washed Colombian that tastes of red apple. The second is a natural Ethiopian that tastes, honestly, of jam.\n\nBoxes ship on the 15th. If yours should go somewhere else this month, change the address before the 10th.', 'copywriter', { turn: 0, offering: 'box', link: 'https://copperleaf.example.com/box' }],
  ['freshness', 6, '09:00', 'changes', 'brew', 'post', both, 'When is coffee too old?', 'We guarantee your coffee tastes best 7 to 30 days after roasting.\nBefore that it is still full of gas. After that it goes quiet.\nLook for the roast date on the bag.\n#copperleafcoffee', 'copywriter', { turn: 2, note: 'Love the last line. We can’t guarantee it though, say what we’ve found instead.' }],
  ['newyear', 9, '18:30', 'draft', 'brew', 'carousel', both, 'One small change for January', 'Forget the resolution. Change one thing about your coffee.\n- Week one: weigh it\n- Week two: grind it yourself\n- Week three: better water\n- Week four: do nothing, enjoy it\nWhich one are you starting with?\n#copperleafcoffee', 'copywriter', { turn: 3 }],
  ['farm', 12, '09:00', 'draft', 'roastery', 'article', ['blog', 'linkedin'], 'What we paid for coffee this year', 'We think you should know what the farm was paid. So here is every lot we bought this year, what we paid for it, and what the market price was that day.', 'seo', { turn: 0, link: 'https://copperleaf.example.com/journal' }],
  ['kettleidea', 14, '09:00', 'idea', 'brew', 'reel', ['instagram', 'tiktok'], 'Do you need a gooseneck kettle?', '', 'layla', { brief: 'Honest answer: no, but it helps. Pour side by side with a normal one, taste both blind.' }],
  ['classjan', 16, '18:30', 'idea', 'offers', 'post', both, 'January class dates', '', 'jonah', { brief: 'Three Saturdays, six seats each. Ask Layla for the photos from November.', offering: 'class' }],
  ['neighbour', null, '', 'idea', 'drinkers', 'post', ig, 'The bakery next door', '', 'layla', { brief: 'They have used our beans since day one and nobody knows.' }],
  ['mugs', null, '', 'idea', 'drinkers', 'carousel', ig, 'Show us your ugliest mug', '', 'copywriter', { brief: 'Ask for photos in stories, share the best ten.' }],
  ['decaf', null, '', 'draft', 'brew', 'post', both, 'In defence of decaf', 'Decaf drinkers are the only ones here purely for the taste.\nBe nice to them.\n#copperleafcoffee', 'copywriter', { turn: 5 }],
];

/**
 * The demo Company's Brand and posts, written straight to the database as the demo's people and Agents.
 * @param {import('pg').Client} sql @param {{company:string,people:Record<string,{id:string}>,agents:Record<string,{id:string}>,now?:number}} given
 */
export async function seedStudio(sql, { company, people, agents, now = Date.now() }) {
  const today = placeIn(now, zone).day, kit = demoKit(today);
  const who = { layla: people.contributor.id, jonah: people.manager.id };
  await sql.query('delete from public.brand_versions where company_id=$1', [company]);
  await sql.query('insert into public.brand_versions(company_id,version,kit,person_id) values($1,1,$2,$3)', [company, kit, people.owner.id]);
  await sql.query('delete from public.posts where id=any($1::uuid[])', [posts.map(([key]) => idOf(key))]);
  for (const [key, on, time, status, pillar, format, channels, title, caption, maker, more] of posts) {
    const base = { title, caption, pillar, format, channels, offering: more.offering ?? '', link: more.link ?? '', brief: more.brief ?? '' };
    const content = cleanContent({ ...base, slides: caption ? designSlides(base, kit, more.turn ?? 0) : [] });
    const day = on === null ? null : dayAfter(today, on), at = day && instantOf(day, time, zone);
    const person = who[maker] ?? null, agent = person ? null : agents[maker].id, made = new Date((at ? Date.parse(at) : now) - 6 * 86400000);
    const from = new Date(Math.min(made.getTime(), now - 3600000 * 30)).toISOString(), later = hours => new Date(Math.min(Date.parse(from) + hours * 3600000, now - 60000 * 20)).toISOString();
    const decided = ['approved', 'published', 'changes'].includes(status), out = status === 'published';
    await sql.query(`insert into public.posts(id,company_id,content,status,at,revision,maker_person,maker_agent,decided_by,decided_at,decided_note,published_at,published_url,numbers,created_at,updated_at)
      values($1,$2,$3,$4,$5,1,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [idOf(key), company, content, status, at, person, agent, decided ? people.manager.id : null, decided ? later(28) : null, more.note ?? null, out ? at : null, out ? `https://www.instagram.com/p/${key}` : null, more.numbers ?? {}, from, later(29)]);
    const events = [['made', person, agent, null, from], ...(status === 'idea' || status === 'draft' ? [] : [['sent', person, agent, null, later(20)]]), ...(decided ? [[status === 'changes' ? 'changes' : 'approved', people.manager.id, null, more.note ?? null, later(28)]] : []), ...(out ? [['published', people.contributor.id, null, null, at]] : [])];
    for (const [kind, by, agentBy, note, when] of events) await sql.query('insert into public.post_events(company_id,post_id,kind,person_id,agent_id,note,content,at,created_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9)', [company, idOf(key), kind, by, agentBy, note, content, at, when]);
  }
  return { posts: posts.length, brand: brandText(kit).length > 0 };
}

/** A demo day's figures: weekday rhythm, a slow rise, and one channel that costs more than it brings. */
const media = [['instagram', 410, 9, 0.02], ['google', 260, 5, 0], ['tiktok', 330, 3, -0.012], ['email', 0, 2, 0.03]];
/**
 * The demo Company's figures: 75 days of four channels up to yesterday, kept in two goes, and this month's goals.
 * @param {import('pg').Client} sql @param {{company:string,people:Record<string,{id:string}>,agents:Record<string,{id:string}>,now?:number}} given
 */
export async function seedResults(sql, { company, people, agents, now = Date.now() }) {
  const today = placeIn(now, zone).day, rows = [];
  for (let back = 75; back >= 1; back--) {
    const day = dayAfter(today, -back), week = new Date(`${day}T00:00:00Z`).getUTCDay(), busy = [1.15, 1.1, 1, 1, .9, .62, .8][week];
    media.forEach(([channel, spend, leads, growth], at) => {
      const wobble = 1 + Math.sin(back * (1.7 + at * .9) + at * 2) * .22 + Math.cos(back * .61 + at) * .1, grown = 1 + growth * (75 - back) / 2;
      const got = Math.max(0, Math.round(leads * busy * wobble * grown)), sales = Math.round(got * (.24 + at * .03));
      rows.push({ day, channel, ...(spend ? { spend: Math.round(spend * busy * (1 + (wobble - 1) / 3)) } : {}), leads: got, sales, revenue: sales * (480 + at * 35), reach: Math.round((spend || 90) * 16 * wobble), clicks: Math.round((spend || 60) * .5 * wobble) });
    });
  }
  await sql.query('delete from public.results where company_id=$1', [company]);
  await sql.query('delete from public.result_keeps where company_id=$1', [company]);
  const recent = dayAfter(today, -2);
  await sql.query('select public.results_put($1,$2,null,$3,gen_random_uuid(),$4)', [company, people.contributor.id, 'pasted', JSON.stringify(rows.filter(row => row.day <= recent))]);
  await sql.query("update public.result_keeps set created_at=now()-interval '26 hours' where company_id=$1", [company]);
  await sql.query('select public.results_put($1,null,$2,$3,gen_random_uuid(),$4)', [company, agents.ads.id, 'agent', JSON.stringify(rows.filter(row => row.day > recent))]);
  await sql.query("insert into public.result_goals(company_id,goals,currency) values($1,$2,'EGP') on conflict (company_id) do update set goals=excluded.goals,currency=excluded.currency", [company, { leads: 900, revenue: 120000, spend: 30000 }]);
  return rows.length;
}
