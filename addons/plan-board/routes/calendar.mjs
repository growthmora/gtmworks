import { createHmac, timingSafeEqual } from 'node:crypto';
import { uuid } from '../contract.mjs';
import { id } from './requests.mjs';

// The calendar link (#1383, spec #1365 story 24): a person's own link to a board, which a calendar asks for with no
// sign-in, through gtmworks's gate as a visitor's read (contract.mjs visitorPath). The link is its row's id and a mark of
// the id under the install's gate key: a link nobody was given cannot be made, and the row holds nothing that opens it.
// It answers the board's dated Plan cards and checklist items as an iCalendar feed (RFC 5545) while the row is there and
// its person reads the board; regenerated or switched off, the row is gone and the link is the missing page at once.
/** @typedef {import('./requests.mjs').Route} Route */
/** @typedef {import('../store/calendar.mjs').Feed} Feed */

/** A link's mark: the gate key's HMAC of its id. @param {string} key @param {string} link */
const markOf=(key,link)=>createHmac('sha256',key).update(`plan-board calendar ${link.toLowerCase()}`).digest('hex');
/** A calendar link's path under the Add-on's address. @param {string} key @param {string} link */
export const calendarPath=(key,link)=>`calendar/${link.toLowerCase()}/${markOf(key,link)}.ics`;
/** A calendar link's path as it is asked for: its id and its mark. */
const calendarAsked=new RegExp(`^/calendar/(${uuid.source.slice(1,-1)})/([0-9a-f]{64})\\.ics$`,'i');
/** The link's id, when its mark is the gate key's; null otherwise. @param {string} key @param {string} path */
export function calendarLinkOf(key,path) {
 const asked=calendarAsked.exec(path);
 if(!asked) return null;
 const mark=Buffer.from(markOf(key,asked[1]),'hex'), given=Buffer.from(asked[2].toLowerCase(),'hex');
 return mark.length===given.length&&timingSafeEqual(mark,given)?asked[1].toLowerCase():null;
}

/** Text as an iCalendar value writes it: its backslashes, semicolons, commas and lines escaped. @param {string} text */
const escaped=text=>text.replace(/[\\;,]/g,mark=>`\\${mark}`).replace(/\r\n|\r|\n/g,'\\n');
/** An instant in UTC as iCalendar writes it. @param {Date} at */
const instant=at=>at.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
/** One content line, folded at 75 octets with a space starting each line it goes on to, never inside a character. @param {string} line */
function folded(line) {
 const out=[]; let current='', size=0;
 for(const character of line) {
  const bytes=Buffer.byteLength(character);
  if(size+bytes>(out.length?74:75)) { out.push(current); current=''; size=0; }
  current+=character; size+=bytes;
 }
 out.push(current);
 return out.join('\r\n ');
}
/**
 * A board's calendar feed as iCalendar text: an event at each dated Plan card's due time (from its start, when it has one) and each dated checklist
 * item's, a complete card and a ticked item marked ✓. Each event's id is its card's or item's, so a calendar moves it
 * when its date changes. @param {Feed} feed @param {Date} [now]
 */
export function calendarText(feed,now=new Date()) {
 const stamp=instant(now);
 // A card with a start date before its due date spans from one to the other; any other is an instant at its due time.
 /** @param {string} uid @param {Date|null} start @param {Date} due @param {string} summary @param {string} description */
 const event=(uid,start,due,summary,description)=>['BEGIN:VEVENT',`UID:${uid}@plan-board`,`DTSTAMP:${stamp}`,
  ...start&&start<due?[`DTSTART:${instant(start)}`,`DTEND:${instant(due)}`]:[`DTSTART:${instant(due)}`],
  `SUMMARY:${escaped(summary)}`,`DESCRIPTION:${escaped(description)}`,'END:VEVENT'];
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//gtmworks//Plan board//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH',`X-WR-CALNAME:${escaped(feed.board.name)}`,
  ...feed.cards.flatMap(card=>event(`card-${card.id}`,card.start&&new Date(card.start),new Date(card.due),`${card.complete?'✓ ':''}${card.name}`,`#${card.number} · ${card.list}`)),
  ...feed.items.flatMap(item=>event(`item-${item.id}`,null,new Date(item.due),`${item.checked?'✓ ':''}${item.name}`,item.card)),
  'END:VCALENDAR'];
 return lines.map(folded).join('\r\n')+'\r\n';
}

/** The routes that answer a calendar link's id, which app.mjs writes as the link's path under the gate key. */
export const calendarLinkRoutes=new Set();
/** @type {Route[]} */
export const calendarRoutes=[
 // The person's own: a Viewer's and a Guest's too, as they read the board.
 ['GET',new RegExp(`^/api/boards/${id}/calendar$`,'i'),async(store,by,[board])=>[200,await store.calendarLink(by,board)]],
 ['POST',new RegExp(`^/api/boards/${id}/calendar$`,'i'),async(store,by,[board])=>[201,await store.makeCalendarLink(by,board)],true],
 ['DELETE',new RegExp(`^/api/boards/${id}/calendar$`,'i'),async(store,by,[board])=>[200,await store.dropCalendarLink(by,board)],true],
];
for(const [,,route] of calendarRoutes) calendarLinkRoutes.add(route);
