import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { planBoardServer } from '../addons/plan-board/app.mjs';
import { visitorPath } from '../addons/plan-board/contract.mjs';
import { calendarLinkOf, calendarPath, calendarText } from '../addons/plan-board/routes/calendar.mjs';

// A person's calendar link to a Plan board (#1383, spec #1365 story 24) as the Add-on answers it: a calendar asks for it
// with no sign-in, through gtmworks's gate as a visitor, and gets the board's dated cards and checklist items as
// iCalendar text only while the link's mark is the install's gate key's for its id and the store still answers the id.
const key=randomBytes(32).toString('hex');
// The port the OS hands the server (#2150), so files running at once never take each other's.
let port;
const company='10000000-0000-0000-0000-000000000001';
const link='72000000-0000-4000-8000-000000000001', gone='72000000-0000-4000-8000-000000000002';
const feed={board:{id:'70000000-0000-4000-8000-000000000001',name:'Content plan; December, 2026'},
 cards:[{id:'71000000-0000-4000-8000-000000000001',name:'Launch post',start:new Date('2026-12-08T07:00:00Z'),due:new Date('2026-12-10T09:30:00Z'),complete:false,list:'Doing',number:7},
  {id:'71000000-0000-4000-8000-000000000002',name:`A card whose name runs on past one line: ${'كلام '.repeat(20)}`,start:null,due:new Date('2026-12-11T00:00:00Z'),complete:true,list:'Done',number:8}],
 items:[{id:'73000000-0000-4000-8000-000000000001',name:'Write the caption\nand the alt text',due:new Date('2026-12-09T15:00:00Z'),checked:false,card:'Launch post'}]};
/** Who asked the store for which feed, and the feeds it holds: the link switched off or regenerated, `gone`, answers none. */
const asked=[];
const store={boards:async()=>[],board:async()=>null,make:async()=>{ throw new Error('no'); },
 calendarFeed:async(of,id)=>{ asked.push([of,id]); return id===link?feed:null; }};
let addon;
before(async()=>{ addon=planBoardServer({key,store}); await new Promise(resolve=>addon.listen(0,'127.0.0.1',resolve)); port=addon.address().port; });
after(()=>{ addon?.closeAllConnections(); addon?.close(); });
const visitor={'x-gtmworks-gate':key,'x-gtmworks-person':'','x-gtmworks-company':company,'x-gtmworks-role':'visitor',
 'x-gtmworks-language':'en','x-gtmworks-theme':'device','x-forwarded-prefix':'/c/rs-learning/plan/addon'};
const ask=(path,headers=visitor)=>fetch(`http://127.0.0.1:${port}/${path}`,{headers});

test('a calendar link is its id and the gate key\'s mark of it, and the gate passes it to the Add-on for a visitor alone so (#1383)',()=>{
 const path=calendarPath(key,link);
 assert.match(path,/^calendar\/72000000-0000-4000-8000-000000000001\/[0-9a-f]{64}\.ics$/);
 assert.equal(calendarLinkOf(key,`/${path}`),link);
 assert.equal(calendarLinkOf(key,`/${path.toUpperCase().replace('.ICS','.ics').replace('CALENDAR','calendar')}`),link,'its letters in either case');
 // Another key's mark, another id under this mark, a mark cut short: none is a link.
 assert.equal(calendarLinkOf(randomBytes(32).toString('hex'),`/${path}`),null);
 assert.equal(calendarLinkOf(key,`/${path.replace(link,gone)}`),null);
 assert.equal(calendarLinkOf(key,`/${path.replace(/[0-9a-f]\.ics$/,'.ics')}`),null);
 assert.ok(visitorPath.test(`/${path}`));
 for(const other of [`/${path}x`,`/calendar/${link}.ics`,`/calendar/${link}/${'a'.repeat(63)}.ics`,`/calendar/${link}/${'a'.repeat(64)}.ics/more`]) assert.ok(!visitorPath.test(other),other);
});

test('a calendar link answers the board\'s dated cards and items as iCalendar while its store answers it, and the missing page otherwise (#1383)',async()=>{
 const answer=await ask(calendarPath(key,link));
 assert.equal(answer.status,200);
 assert.equal(answer.headers.get('content-type'),'text/calendar; charset=utf-8');
 assert.equal(answer.headers.get('cache-control'),'no-store');
 const text=await answer.text();
 assert.deepEqual(asked.at(-1),[company,link]);
 assert.match(text,/^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n/);
 assert.match(text,/\r\nEND:VCALENDAR\r\n$/);
 assert.match(text,/\r\nX-WR-CALNAME:Content plan\\; December\\, 2026\r\n/);
 assert.match(text,/UID:card-71000000-0000-4000-8000-000000000001@plan-board\r\nDTSTAMP:\d{8}T\d{6}Z\r\nDTSTART:20261208T070000Z\r\nDTEND:20261210T093000Z\r\nSUMMARY:Launch post\r\nDESCRIPTION:#7 · Doing\r\n/);
 assert.match(text,/UID:item-73000000-0000-4000-8000-000000000001@plan-board\r\nDTSTAMP:\d{8}T\d{6}Z\r\nDTSTART:20261209T150000Z\r\nSUMMARY:Write the caption\\nand the alt text\r\nDESCRIPTION:Launch post\r\n/);
 assert.match(text,/SUMMARY:✓ A card whose name/,'a complete card is marked');
 assert.equal((text.match(/BEGIN:VEVENT/g)??[]).length,3);
 // Every line is 75 octets at most, a longer one folded onto lines that start with a space, and unfolded it is whole.
 for(const line of text.split('\r\n')) assert.ok(Buffer.byteLength(line)<=75,line);
 assert.match(text.replace(/\r\n /g,''),new RegExp(`SUMMARY:✓ A card whose name runs on past one line: ${'كلام '.repeat(20)}\r\n`));
 // Regenerated or switched off, its person no longer reading the board: the store answers none, and the link is missing.
 assert.equal((await ask(calendarPath(key,gone))).status,404);
 // A mark that is not the key's is missing before the store is asked.
 const before=asked.length;
 assert.equal((await ask(calendarPath(randomBytes(32).toString('hex'),link))).status,404);
 assert.equal(asked.length,before);
 // Nothing but through the gate.
 assert.equal((await ask(calendarPath(key,link),{})).status,404);
});

test('an event of a feed is written as RFC 5545 has it: text escaped, instants in UTC, its stamp the time it was asked (#1383)',()=>{
 const text=calendarText({board:{id:'b',name:'B'},cards:[],items:[{id:'i',name:'a\\b;c,d',due:new Date('2026-01-02T03:04:05.678Z'),checked:true,card:'C'}]},new Date('2026-12-06T10:00:00Z'));
 assert.equal(text,['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//gtmworks//Plan board//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:B',
  'BEGIN:VEVENT','UID:item-i@plan-board','DTSTAMP:20261206T100000Z','DTSTART:20260102T030405Z','SUMMARY:✓ a\\\\b\\;c\\,d','DESCRIPTION:C','END:VEVENT','END:VCALENDAR',''].join('\r\n'));
});
