// Deterministic words, ids and dates for the year-old Company, so every run of the script makes the same one.
import { createHash } from 'node:crypto';
export const hex = (seed, n = 32) => createHash('sha256').update(`gtmworks-year:${seed}`).digest('hex').slice(0, n);
export const uuid = seed => { const h = hex(seed); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
/** A seeded random number generator: one stream for each thing made. */
export const dice = seed => { let a = parseInt(hex(seed, 8), 16) >>> 0; const next = () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
 return Object.assign(next, { int: n => Math.floor(next() * n), of: list => list[Math.floor(next() * list.length)] }); };
export const months = 14;
/** The newest moment of the data, on the hour, so a second run within the hour says the same. */
export const now = Math.floor(Date.now() / 3600000) * 3600;
export const span = months * 30.4 * 86400;
const first = ['Omar', 'Mona', 'Ahmed', 'Layla', 'Sara', 'Youssef', 'Nour', 'Karim', 'Hana', 'Tarek', 'أحمد', 'محمد', 'سارة', 'منى', 'ليلى', 'يوسف', 'نور', 'كريم', 'هناء', 'طارق'];
const last = ['Hassan', 'Ali', 'Reed', 'Haddad', 'Mansour', 'Fahmy', 'حسن', 'علي', 'حداد', 'منصور', 'فهمي', 'عبد الرحمن'];
/** Names, many the same: two of the first ten people share one, in Arabic and in English. */
export const personName = n => n === 1 || n === 2 ? 'Ahmed Hassan' : n === 3 || n === 4 ? 'أحمد حسن' : n === 5 ? 'عبد الرحمن محمد عبد العزيز السيد المنشاوي الشهير بأبي عبد الله الإسكندراني' : `${first[n % first.length]} ${last[(n * 7) % last.length]}`;
const jobs = ['Copywriter', 'Ads Analyst', 'SEO Writer', 'Content Designer', 'كاتب المحتوى', 'محلل الإعلانات', 'مصمم المحتوى', 'مسؤول البريد', 'Researcher', 'Reporter'];
export const agentName = n => n === 10 ? 'Senior International Marketing Performance Reporter' : `${jobs[n % 10]} ${Math.floor(n / 10) + 1}`;
export const topics = ['خطة محتوى الشهر', 'Weekly plan', 'حملة رمضان', 'Ad spend last week', 'Landing page copy', 'تقرير المبيعات', 'Autumn launch', 'أفكار بوستات', 'Newsletter', 'Competitor prices', 'صفحة الحجز', 'Webinar follow-up'];
const said = ['Can you draft three options for the landing page headline?', 'محتاج ملخص سريع لأداء الحملة الأسبوع اللي فات', 'Keep it short and warm, please.', 'ممكن تراجع النص ده وتقولي رأيك؟', 'What changed in cost per lead since Monday?', 'ابعتلي الجدول النهائي قبل الساعة ٣', 'Looks good, publish it on Thursday.'];
const long = 'This is the long version of the brief, with every audience, every offer and every date written out so nobody has to ask again. الجمهور الأول هو أصحاب الشركات الصغيرة، والعرض خصم عشرين في المئة حتى نهاية الشهر. '.repeat(14);
export const words = roll => roll.int(40) === 0 ? long : roll.of(said);
export const answer = roll => roll.int(30) === 0 ? `## Plan\n\n${Array.from({ length: 12 }, (_, at) => `${at + 1}. ${roll.of(said)}`).join('\n')}\n\n| Channel | Spend | Leads |\n| --- | --- | --- |\n| Facebook | 1200 | 31 |\n| إنستجرام | 900 | 22 |` : `Done. ${roll.of(said)}`;
