import { createHash, timingSafeEqual } from 'node:crypto';

// What gtmworks's gate tells the Plan board Add-on, and how the Add-on knows a request came through it (ADR 0045 item 1,
// #1366). gtmworks's web server (lib/plan-board-gate.mjs) asks who the person is and whether they are a Member of the
// Company the address names, then passes the request on with these headers; the Add-on trusts nothing else. The gate's
// key is the install's secret (PLAN_BOARD_KEY, lib/install-env.mjs), held by gtmworks's web server, its worker (which signs an
// alert's push with it, #4439) and the Add-on alone:
// a request that does not carry it, whatever else it says, did not come through the gate and gets the missing page.
// This file is the one place both sides read the contract from; it imports nothing beyond Node's own modules, as the
// Add-on's image has nothing else.

/** The headers the gate writes, each by its lower-case name. */
export const gateHeaders=Object.freeze({
 key:'x-gtmworks-gate',
 person:'x-gtmworks-person',
 company:'x-gtmworks-company',
 // The Company's name, base64url of its UTF-8, so a workspace it names reads as the person knows it (#2360).
 companyName:'x-gtmworks-company-name',
 role:'x-gtmworks-role',
 // The path the Add-on is served under, so its links and its socket stay behind the gate.
 prefix:'x-forwarded-prefix',
 // When the Plan board was last turned on for the Company, as the gate read it when it let the request through
 // (public.plan_board_turned_on, #1628): the Add-on goes on only while it is still on under that turn-on, so a request
 // let through before a turn-off never writes after the Company's data was erased, even once it is installed again. A
 // visitor's request names none.
 onSince:'x-gtmworks-on-since',
 // An Agent mentioned on a Plan card (#1384), acting for the person the gate names, who mentioned it: the Agent and the
 // mention its Run answers (a row of public.plan_board_mentions). Only gtmworks's route for the Agent's tools writes
 // them (lib/plan-board-agent.mjs), and with them the Add-on answers its Agent routes alone (routes/agent.mjs).
 agent:'x-gtmworks-agent',
 mention:'x-gtmworks-mention',
 // Or the AI act its Run does instead of a mention (#1385, a row of public.plan_board_acts), with the Agent: the
 // Company's main Agent, acting for the person who asked. With it the Add-on answers its act routes alone (routes/acts.mjs).
 act:'x-gtmworks-act',
 // A member Agent's (#3421): the Engine session its tool runs in, so an act done in the Run a rule's "mention an Agent"
 // started is known as such and sets no rule's "mention an Agent" going (ADR 0068 item 5, store/rule-runs.mjs).
 session:'x-gtmworks-session',
 // Whether the install's photo library is set (#1382): 'on' when the install owner gave gtmworks its key. The Add-on offers
 // photos only then; the key itself stays with the gate.
 photos:'x-gtmworks-photos',
 // Whether the person may make a Company (#2458): 'on' for the install owner, who makes one on the server with
 // `gtmworks company add`. Sent on the boards home's pages alone, where Create Workspace says how; the Add-on makes no Company.
 makesCompanies:'x-gtmworks-makes-companies',
 // The hosts the install lets an import send its key and token to (#1398, PLAN_BOARD_IMPORT_HOSTS), comma-separated, so
 // the import page says when a board's files can only come in as links. The gate alone sends the key, and checks again.
 importHosts:'x-gtmworks-import-hosts',
 // The install's own address (APP_ORIGIN), so what the Add-on hands out to be kept elsewhere (a board's CSV export, #1382)
 // links back to gtmworks's pages.
 origin:'x-gtmworks-origin',
 // The domain the install receives email at, once its owner set receiving (#1396): the Add-on shows a board's and a
 // card's addresses only then. The secret its mail service hands messages over with stays with the gate.
 receiving:'x-gtmworks-receiving',
 // On a message received (`emailInPath`): the addresses the install's mail service says it was delivered to.
 mailTo:'x-gtmworks-mail-to',
 // On a message with files (#1834), the gate's first ask, with the message's head alone (`mailAsk` 'company'): which
 // Company and address the message would be written at, so the gate stores its files in that Company's folder. Then, on
 // its handover, the files it stored (`mailFiles`), as JSON: [{part,id,size,type}], `part` being the file's place among
 // the message's files as mail-in.mjs filesOf reads them, and that one address (`mailAt`), as JSON `{token}` or
 // `{card,person}`: the Add-on takes the message there alone, since another Company cannot take files stored in this one.
 mailAsk:'x-gtmworks-mail-ask',
 mailFiles:'x-gtmworks-mail-files',
 mailAt:'x-gtmworks-mail-at',
 // The install's map (#1389): the tiles a board's Map view and a card's location are drawn from, street and, where the
 // install has one, satellite, each with its attribution (`mapLayersOf`), as JSON in base64url. The places a location is
 // searched in are the gate's to ask (`placeSearchPath`); the Add-on is never told where.
 map:'x-gtmworks-map',
 // Where the install's code and guides are (lib/repository.mjs): the Automation panel's video overview of rules links to
 // the Plan board's guide there (#2595). An address of http or https alone; the Add-on names no owner of its own.
 docs:'x-gtmworks-docs',
 // Company-wide AI (#3704, Settings › Company): 'off' when the Company's Administrator turned AI off for the whole Company,
 // absent otherwise (an older gate names none, so AI stays on). The Add-on reads it as `companyAi` and offers no AI act and
 // no suggestion while it is false; the Agents keep working in chats, which are gtmworks's, not the Add-on's.
 companyAi:'x-gtmworks-company-ai',
});
/**
 * A Member's Role in the Company, from the weakest (lib/member-roles.mjs), and a Guest's standing there (#1371): a
 * person outside the Company invited to its boards, with no Role in it. A Guest is on the boards they were invited to
 * and reaches nothing else of the Company: no other board, no board made by them, no Agent.
 */
const roles=Object.freeze(['guest','viewer','contributor','manager','owner']);
/** A Guest's standing, as the gate passes it in place of a Role. */
export const guest='guest';
/**
 * A visitor's standing: someone who is no Member of the Company (signed out, or of another Company) opening a public
 * board by its address (#1370). The gate passes them with no person, and only for the paths `visitorPath` names; the
 * Add-on serves them a public board's page, its cards' own addresses and its read alone.
 */
export const visitor='visitor';
/**
 * The addresses of the Plan board's pages that left it (#3420), by their one path segment, and where each leads now: the
 * Personal Settings pages to a section of gtmworks's Settings (`profile` or `account`), the Drawer, the Planner and the
 * split screen to the board's Home (`home`). The gate's frame and the Add-on both send an old link there, so it never
 * shows an error. @type {Readonly<Record<string,'profile'|'account'|'home'>>}
 */
const goneAddresses=Object.freeze({profile:'profile',settings:'account',apps:'account',ai:'account',labs:'account',help:'account',
 privacy:'account',account:'account',switch:'account',drawer:'home',planner:'home',inbox:'home',split:'home'});
/**
 * Where a gone page's address leads (#3420): gtmworks's Settings at its section, or the Plan board's Home; null for an
 * address that is no gone page. A Guest has no Settings of gtmworks's, so every gone page leads them to the board's Home.
 * @param {string} slug the Company's address @param {string} segment @param {{guest?:boolean}} [who]
 */
export function goneAddressTo(slug,segment,{guest:isGuest=false}={}) {
 const to=Object.hasOwn(goneAddresses,segment)?goneAddresses[segment]:null;
 return to===null?null:to==='home'||isGuest?`/c/${slug}/plan`:`/c/${slug}/settings?section=${to}`;
}
/**
 * A member Agent's standing (#3421, ADR 0068): one of the Company's Agents working a Plan board it is a member of, as
 * itself. The gate passes it with its own id as the person and as the Agent, and no act; its reach is its
 * member row and Board role alone (store/access.mjs), never the Company's editing or a board's visibility.
 */
export const agentRole='agent';
/**
 * The activity a board's Admins alone are told of (#1370): its invite links, the requests to join it, and the Guests
 * invited to it by email (#1371). Its other readers read the rest of its activity, on its socket and in its activity read
 * alike.
 */
export const adminsAlone=Object.freeze(['link.made','link.deleted','join.asked','join.declined','guest.invited']);
/**
 * Every kind of a board's activity entry, as its database checks them (the last of migrations/ to set them): its Activity
 * panel (#1381) has a sentence for each. A comment's kinds start `comment.`: the panel's Comments tab reads those alone.
 */
export const activityKinds=Object.freeze(['board.created','list.created','list.renamed','list.moved',
 'list.archived','list.restored','card.created','card.moved','card.renamed','list.copied','list.sorted','list.colourChanged',
 'list.collapsed','list.expanded','list.pinned','list.unpinned','list.watched','list.unwatched','list.limitChanged',
 'card.archived','board.visibility','member.added','member.role','member.removed','member.left',
 'member.joined','link.made','link.deleted','join.asked','join.declined',
 'card.member_added','card.member_removed','card.label_added','card.label_removed','label.created','label.changed','label.deleted',
 'card.start_changed','card.due_changed','card.completed','card.repeat_changed','card.reminder_changed','card.repeated',
 'board.renamed','board.described','board.setting','board.closed','board.reopened','board.deleted','board.watched','board.unwatched',
 'checklist.added','checklist.renamed','checklist.moved','checklist.deleted',
 'item.added','item.renamed','item.checked','item.unchecked','item.moved','item.deleted','item.member_changed','item.due_changed','item.converted',
 'card.described','card.file_added',
 'card.restored','card.deleted','guest.invited',
 'card.attachment_added','card.attachment_renamed','card.attachment_deleted','card.cover_changed',
 'card.sticker_placed','card.sticker_moved','card.sticker_removed',
 'comment.added','comment.edited','comment.deleted','comment.reacted','comment.unreacted','card.watched','card.unwatched',
 'card.template','card.merged','card.voted','card.unvoted','board.background','board.template',
 'board.feature','field.created','field.changed','field.moved','field.deleted','card.field_set','card.field_changed','card.field_cleared',
 'board.imported','card.location_set','card.location_removed','rule.made','rule.changed','rule.deleted','rule.stopped',
 'board.content_reviewer','card.content_submitted','card.content_withdrawn','card.content_answered','card.content_allowed',
 'member.manages_given','member.manages_taken',
 'board.schedule_list','card.content_held','card.content_released','card.piece_joined','card.piece_left',
 'card.content_written','card.content_unsent']);
/**
 * A board's settings (#1381) as its API names them, each with the values it may take; only its Admins change them.
 * `commenting`: who may comment on its Plan cards; `addingMembers`: who may add and remove its members;
 * `companyEditing`: whether a Member of the Company who reads it may change it and join it unasked; `showComplete`,
 * `covers`, `cardCounts`: what Plan card fronts and list heads show; `cardAging`: whether an untouched Plan card fades or wears;
 * `votingFrom` and `votesHidden`: Voting's settings (#2449), who may vote and whether a card's votes are hidden from a
 * person until they vote on it.
 */
export const boardSettings=Object.freeze({
 commenting:Object.freeze(['disabled','members','observers','company','public']),
 addingMembers:Object.freeze(['admins','members']),
 companyEditing:Object.freeze([true,false]),
 showComplete:Object.freeze([true,false]),
 covers:Object.freeze([true,false]),
 cardCounts:Object.freeze([true,false]),
 cardAging:Object.freeze(['off','fade','wear']),
 votingFrom:Object.freeze(['members','company']),
 votesHidden:Object.freeze([true,false]),
});
/**
 * A board's features (#1386), each turned on or off by its Admins in the board features panel; one that is off is offered
 * nowhere on the board. List Limits is one since #2449. Nothing else can be added to a board: an outside service's
 * Power-Up is a link to gtmworks's Connect apps (Omar, 2026-12-11), never a feature of the board.
 */
export const boardFeatures=Object.freeze(/** @type {const} */(['customFields','voting','cardAging','calendarSync','map','listLimits']));
/** The kinds a Custom Field is of (#1386). */
export const fieldKinds=Object.freeze(/** @type {const} */(['text','number','date','checkbox','dropdown']));
/** An id as Postgres writes a uuid. */
export const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * The Add-on's paths a visitor may be passed on for: a board's page, a Plan card's own address (its board's page with
 * the card open, #1644), the board's read, the page's own files, the images its Plan cards' descriptions show (#1373),
 * gtmworks's own stickers (#1375), the logos of the platforms a channel of content may name (#5837), and a file of a public board (an attachment, a cover or a person's sticker on it,
 * #1375), which the Add-on serves a visitor for a public board alone. The page's own files are named by the rule app.mjs
 * serves them and pages.mjs links them by, with no list of names (#1829): any `[a-z-]+.css`, `.js` or `.mjs` at the top
 * of public/, the board's look split by area under styles/ (#2402), the modules of its areas under page/ (#1701) and the page's
 * bundled scripts and their chunks under built/ (assets.mjs, #3452); each
 * ships in public/ and holds no data, and a path of
 * that shape that is no such file is the missing page. Each at its own address or under the name of this release's
 * files (assets.mjs, #1887). And
 * a person's calendar link to a board (#1383): a calendar asks for it with no sign-in, and the Add-on answers it only
 * when its mark is the gate key's for its id and its person still reads the board (routes/calendar.mjs).
 */
export const visitorPath=(id=>new RegExp(`^/(?:(?:b|c|api/boards|api/files|files)/${id}|api/boards/${id}/dashboard|calendar/${id}/[0-9a-f]{64}\\.ics|(?:assets/[0-9a-f]{16}/)?(?:[a-z-]+\\.(?:css|js|mjs)|styles/[a-z-]+\\.css|page/[a-z-]+\\.js|built/[a-z0-9-]+\\.js|(?:stickers|platforms)/[a-z-]+\\.svg))$`,'i'))(uuid.source.slice(1,-1));

// The Plan board's files (#1375, spec #1365 stories 45 to 47): attachments, uploaded covers, uploaded stickers and the
// images of a card's description (#1719), kept in the install's storage under their Company, never in the Engine. gtmworks's gate holds the storage key and does every
// store and read of a file; the Add-on keeps who may read each and tells the gate, by these headers, what to do.
//
// - A page sends a file as the body of a POST, its name in `uploadHeader` (URI-encoded) and its type as the request's
//   type. The gate lists the file on public.plan_board_file_drops under a new id, stores it in the Company's folder, at
//   most `largestFile`, then passes the request on with no body and the file's id, size and type in `fileHeaders`. The
//   Add-on takes the file off that list in the transaction that makes its row (`takeFile` in db.mjs); a file it does not
//   take is deleted (by the gate at once when the Add-on refuses it, else by gtmworks's worker ten minutes later).
// - An answer of the Add-on that names a file in `fileHeaders.send` is that file: the gate sends it from the Company's
//   folder in the answer's place, with the type and disposition the Add-on wrote.
// - A row that names a file, deleted, lists its file on public.plan_board_file_drops in the same transaction, and
//   gtmworks's worker deletes it from the Company's folder.
// - A row copied with its file (a card's description images, #1719) names a copy of it under a new id, written to
//   public.plan_board_file_writes in the same transaction; gtmworks's worker makes the copy in the Company's folder.
// - Before it reads the file, the gate asks the Add-on whether the person may send it there (#1674): the same POST, with
//   no body and `uploadAskHeader`, answered 204 when they may, else refused as the upload would be; the gate then reads
//   nothing of a file the Add-on would refuse.
/** The header a page names the file it sends in. */
export const uploadHeader='x-plan-board-upload';
/** The header of the gate's ask whether a file may be sent where a page sends it, before the gate reads it (#1674). */
export const uploadAskHeader='x-plan-board-upload-ask';
/**
 * Dictation (#3421): the gate's own path, under a board, where a page sends a recording (POST) or reads the listening
 * language (GET) for one of its boxes (`?box=comment` or `?box=card`). The gate asks the Add-on whether the person may
 * write in that box (`GET /api/boards/<id>/writes?box=`, 204 when they may) and turns the recording into words on the
 * Company's Engine (lib/plan-board-dictation.mjs); the Add-on never receives a recording.
 */
export const dictationPath=/^\/api\/boards\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/dictation$/i;
/**
 * The paths a file is sent to: a card's attachments, an image of its description (#1719), a person's own stickers, a
 * board's background, and the image a Plan card is made from in a list (#1385). The gate stores a file sent anywhere
 * else for no one, so it refuses it before keeping anything.
 */
export const uploadPath=new RegExp(`^/api/(?:cards/${uuid.source.slice(1,-1)}/(?:attachments|files)|me/stickers|boards/${uuid.source.slice(1,-1)}/background|lists/${uuid.source.slice(1,-1)}/acts)$`,'i');
/** The gate's headers about files: on a request it passes on (`stored`, `size`, `type`), and on an answer (`send`, `photo`). */
export const fileHeaders=Object.freeze({
 stored:'x-gtmworks-file',
 size:'x-gtmworks-file-size',
 type:'x-gtmworks-file-type',
 send:'x-plan-board-send-file',
 photo:'x-plan-board-send-photo',
 // An answer that is a ZIP archive the gate writes (#3704, the workspace export with its attachments): the answer's body
 // names the archive's entries, a JSON file's text and the Company's stored files by id, and the gate sends the archive.
 archive:'x-plan-board-send-archive',
});
// A face's photo (#3514): the Add-on answers a person's photo to the people who share a board with them, a Guest's to the
// board's other people and a Member's to a Guest, which gtmworks's own photo route (Company-scoped, public.people's
// policies) cannot. Its answer to `facePhotoPath` names the person's photo, as public.people.photo names it, in
// `fileHeaders.photo`, and the gate sends that file from the install's `profile-photos` bucket in the answer's place: only
// a name of `profilePhotoName`'s shape, in the folder of the person the path names.
/** The path a page asks a face's photo at: the person's id. */
export const facePhotoPath=new RegExp(`^/api/people/(${uuid.source.slice(1,-1)})/photo$`,'i');
/** A profile photo's name in its bucket, as gtmworks's photo route writes it (app/api/profile/photo/route.ts): its person's folder, then the file. */
export const profilePhotoName=new RegExp(`^(${uuid.source.slice(1,-1)})/[0-9a-f]{32}\\.(png|jpg|webp)$`,'i');

// The install's photo library (#1382, spec #1365 stories 19 and 46): photos a board's background or a Plan card's cover
// is chosen from, found with the install owner's key, which gtmworks's gate alone holds (lib/plan-board-photos.mjs). The
// gate answers the search itself at `photoSearchPath`, and the Add-on is never asked. A page chooses a photo by a PUT of
// a board's background or a card's cover naming the photo's id in `photoHeaders.chosen`: the gate reads that photo from
// the library, tells the library it was used, as its terms ask, and passes the request on with the photo as the library
// describes it in `photoHeaders.photo` (its JSON, base64url), so the Add-on keeps only a photo the library gave, with
// whom it is by.
/** The path the gate answers a search of the photo library at, for a person let in (no visitor). */
export const photoSearchPath='/api/photos';
/** The path a photo is chosen at: a board's background. */
export const backgroundPath=new RegExp(`^/api/boards/(${uuid.source.slice(1,-1)})/background$`,'i');
/** The path a photo is chosen at: a Plan card's cover. */
export const coverPath=new RegExp(`^/api/cards/(${uuid.source.slice(1,-1)})/cover$`,'i');
/** The gate's headers about a photo: on a page's request (`chosen`, the photo's id) and on the one it passes on (`photo`). */
export const photoHeaders=Object.freeze({chosen:'x-plan-board-photo',photo:'x-gtmworks-photo'});
/** A photo's id in the library: letters, digits, `_` and `-`. */
export const photoId=/^[A-Za-z0-9_-]{1,64}$/;
/**
 * A photo as the Add-on keeps it: its id, the address of its image at a board's size and of its thumbnail, its page in
 * the library, and whom it is by with their page; null for anything else. Every address is http or https.
 * @param {unknown} value @returns {{id:string,image:string,thumb:string,link:string,by:string,byLink:string}|null}
 */
export function photoOf(value) {
 if(!value||typeof value!=='object') return null;
 const photo=/** @type {Record<string,unknown>} */(value);
 const address=(/** @type {unknown} */ one)=>{
  if(typeof one!=='string'||one.length>2048) return null;
  try { const url=new URL(one); return url.protocol==='https:'||url.protocol==='http:'?url.href:null; } catch { return null; }
 };
 const id=typeof photo.id==='string'&&photoId.test(photo.id)?photo.id:null;
 const by=typeof photo.by==='string'?photo.by.replace(/\s+/g,' ').trim().slice(0,200):'';
 const image=address(photo.image), thumb=address(photo.thumb), link=address(photo.link), byLink=address(photo.byLink);
 return id&&by&&image&&thumb&&link&&byLink?{id,image,thumb,link,by,byLink}:null;
}

// The install's map (#1389, spec #1365 stories 49 and 73): OpenStreetMap's tiles and its place search (Nominatim) unless
// the install names other addresses (lib/plan-board-map.mjs). The browser draws the tiles from the address the gate passes
// in `gateHeaders.map`, crediting each layer as its terms ask; a place is searched through the gate, which answers it
// itself at `placeSearchPath` within the search's usage limits, so the Add-on and the page never reach it.
/** The path the gate answers a search of places at (`q`, a search, or `lat` and `lng`, the place at a point). */
export const placeSearchPath='/api/places';
/**
 * A map layer as the gate passes it: its tiles' address, with {z}, {x} and {y}; its attribution and the page that says
 * it, the deepest zoom it has. Null for anything else: an address that is not https (or http on this machine alone, a
 * test's fake), or lacks one of its three places. @param {unknown} value
 * @returns {{tiles:string,attribution:string,link:string|null,maxZoom:number}|null}
 */
/** A coordinate as another service writes it, a number or a number's text; NaN for anything else, missing or blank (Number would make those 0). @param {unknown} value */
export const coordinateOf=value=>typeof value==='number'||(typeof value==='string'&&value.trim()!=='')?Number(value):NaN;
/** Whether an address is this machine's own, where a test's fake may answer over plain http. @param {URL} url */
export const onThisMachine=url=>url.hostname==='localhost'||/^127(\.\d{1,3}){3}$/.test(url.hostname);
export function mapLayerOf(value) {
 if(!value||typeof value!=='object') return null;
 const layer=/** @type {Record<string,unknown>} */(value);
 if(typeof layer.tiles!=='string'||layer.tiles.length>500||!['{z}','{x}','{y}'].every(part=>String(layer.tiles).includes(part))) return null;
 let url;
 try { url=new URL(layer.tiles.replace(/\{([xyz])\}/g,'0')); } catch { return null; }
 if(url.username||url.password||!(url.protocol==='https:'||(url.protocol==='http:'&&onThisMachine(url)))) return null;
 const attribution=typeof layer.attribution==='string'?layer.attribution.replace(/\s+/g,' ').trim().slice(0,300):'';
 if(!attribution) return null;
 let link=null;
 if(typeof layer.link==='string') { try { const at=new URL(layer.link); if(at.protocol==='https:') link=at.href; } catch { /* no link */ } }
 const maxZoom=Number.isInteger(layer.maxZoom)&&Number(layer.maxZoom)>=1&&Number(layer.maxZoom)<=22?Number(layer.maxZoom):19;
 return {tiles:layer.tiles,attribution,link,maxZoom};
}
/**
 * The Company's name as the gate names it (#2360): base64url of its UTF-8, at most 200 characters; '' when the gate named
 * none or something that is not one.
 * @param {string} value
 */
export function companyNameOf(value) {
 if(!value||value.length>1200) return '';
 let name;
 try { name=Buffer.from(value,'base64url').toString('utf8'); } catch { return ''; }
 // A name that did not survive the round trip is not one.
 if(Buffer.from(name,'utf8').toString('base64url')!==value) return '';
 const said=name.replace(/\s+/g,' ').trim();
 return [...said].length<=200?said:'';
}
/**
 * The install's map layers, from the gate's header (JSON in base64url): a street layer always when the header is there,
 * and a satellite one where the install has it; null when the gate named none. @param {string} value
 * @returns {{street:NonNullable<ReturnType<typeof mapLayerOf>>,satellite:ReturnType<typeof mapLayerOf>,search:boolean}|null}
 */
export function mapLayersOf(value) {
 if(!value||value.length>4000) return null;
 let said;
 try { said=JSON.parse(Buffer.from(value,'base64url').toString('utf8')); } catch { return null; }
 const street=mapLayerOf(said?.street);
 return street?{street,satellite:mapLayerOf(said?.satellite),search:said?.search===true}:null;
}

// A board brought in from another product's export (#1398, spec #1365 story 99): its attachments' files are at their
// source, which hands them only to whoever gives a key and a token of an account there. The Company's Administrator gives
// them on the import page, once; the page sends them with each file's request to the gate, in `importHeaders.key` and
// `importHeaders.token`, which the gate alone reads and never passes on, keeps, logs or answers with. For a request to
// `importFilePath`, the gate asks the Add-on (a GET of the same path, as the Administrator) where the file is, checks the
// address (`importSource`), fetches it once with the key, stores it in the Company's folder as it stores an upload, and
// passes the POST on with the file's id, size and type in `fileHeaders`; or, when it could not, with why in
// `importHeaders.failed`. Nothing of the key reaches the Add-on, its database or a log.
/** The path an imported attachment's file is brought in at: the board's id and the attachment's. */
export const importFilePath=new RegExp(`^/api/imports/(${uuid.source.slice(1,-1)})/files/(${uuid.source.slice(1,-1)})$`,'i');
/** The headers of a file brought in: the page's key and token (read by the gate alone), and the gate's why when it could not. */
export const importHeaders=Object.freeze({key:'x-plan-board-import-key',token:'x-plan-board-import-token',failed:'x-gtmworks-import-failed'});
/** Why a file did not come in, as the gate says it. */
export const importFailures=Object.freeze(['notFound','refused','tooLarge','unavailable','notSource']);
/**
 * Whether a host is one a file is fetched from with the key: a name of two words or more, not an address of numbers nor
 * a name kept for a machine's own network. The gate also refuses one that resolves inside it (lib/plan-board-import.mjs).
 * @param {string} host
 */
export const namedHost=host=>/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host)&&!/^[0-9.]+$/.test(host)&&!/\.(local|internal|localhost)$/i.test(host);
/**
 * The hosts an import may send its key and token to, from a comma-separated list (PLAN_BOARD_IMPORT_HOSTS, as the gate
 * passes it on): each an exact name, kept lower case; anything else in the list is left out. None when it is empty.
 * @param {string|undefined} list @returns {string[]}
 */
export const hostsOf=list=>[...new Set(String(list??'').split(',').map(one=>one.trim().toLowerCase()).filter(one=>one&&namedHost(one)))];
/**
 * Whether an import's key and token may go to a host: one the install lists, exactly, whatever its case; a name under a
 * listed one is not that one. @param {string} host @param {readonly string[]} allowed
 */
export const keyHostAllowed=(host,allowed)=>allowed.includes(host.toLowerCase());
/**
 * An imported attachment's source address, when it is one the gate fetches with the key: https, on a named host (no
 * address of numbers, no single word such as localhost), at the path its source keeps a card's uploaded file at
 * (/1/cards/<card>/attachments/<attachment>/download/<name>), with nothing after it; null for anything else. The Add-on
 * keeps only such an address, on the export's own origin (board-import.mjs sourceFile).
 * @param {unknown} value @returns {URL|null}
 */
export function importSource(value) {
 if(typeof value!=='string'||value.length>2048) return null;
 let url;
 try { url=new URL(value); } catch { return null; }
 if(url.protocol!=='https:'||url.username||url.password||url.port||url.search||url.hash||!namedHost(url.hostname)) return null;
 return /^\/1\/cards\/[0-9a-z]{1,64}\/attachments\/[0-9a-z]{1,64}\/download\/[^/]+$/i.test(url.pathname)?url:null;
}

// What an image is (#1373, #1719): read from a file's own bytes by gtmworks's gate as it stores an upload, and by the
// Add-on as it decides what is shown in place.
/**
 * An image's type, read from its own first bytes (#1373): PNG, JPEG, GIF or WebP, whatever its sender called it; null
 * for anything else (an SVG among them, which could carry a script). @param {Buffer} bytes
 */
export function imageType(bytes) {
 if(bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))) return 'image/png';
 if(bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff) return 'image/jpeg';
 if(bytes.length>=6&&['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString('latin1'))) return 'image/gif';
 if(bytes.length>=12&&bytes.subarray(0,4).toString('latin1')==='RIFF'&&bytes.subarray(8,12).toString('latin1')==='WEBP') return 'image/webp';
 return null;
}
/** The types an image is shown in place as, and may be a cover or an uploaded sticker (#1375). SVG is not one: it is a page. */
export const imageTypes=Object.freeze(['image/png','image/jpeg','image/gif','image/webp']);
/** The largest file a page may send: 10 MiB, as the bucket holds (supabase/migrations/20270617013750_plan_board_files.sql). */
export const largestFile=10*1024*1024;
/** The storage bucket the Plan board's files are kept in, each in its Company's folder. */
export const fileBucket='plan-board';
// The address the gate serves the Add-on under: a Company's, /c/<slug>/plan/addon.
const prefixPattern=/^\/c\/[a-z0-9-]+\/plan\/addon$/;

/** An instant as Postgres writes a timestamptz (ISO 8601 with its offset, to the microsecond). @param {string} value */
const isInstant=value=>/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:?\d{2})?)$/.test(value);
/** An address's origin when it is an http or https one, else ''. @param {string} value */
const addressOf=value=>{ try { const url=new URL(value); return (url.protocol==='http:'||url.protocol==='https:')&&!url.username&&!url.password?url.origin+url.pathname.replace(/\/$/,''):''; } catch { return ''; } };
const originOf=value=>{ try { const url=new URL(value); return url.protocol==='http:'||url.protocol==='https:'?url.origin:''; } catch { return ''; } };
/** Whether a gate key is long enough to be the install's secret. @param {string|undefined} key */
export const isGateKey=key=>typeof key==='string'&&/^[0-9a-f]{64}$/.test(key);

/** A domain as the install receives email at: names of letters, digits and hyphens. */
export const mailDomain=/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
/**
 * The path the gate passes a message the install received on at (#1396): from the install's mail service, with the
 * secret it holds, to the Add-on, with the gate key, the receiving domain and the addresses the message was delivered
 * to, and nothing of any person or Company; the Add-on finds which board or card the address is.
 */
export const emailInPath='/email-in';
/**
 * The largest message the install takes, whole, as the gate passes it on and the Add-on reads it (#1834): one file of
 * `largestFile` in base64 with the message around it, about 14.4 MiB.
 */
export const largestMessage=Math.ceil(largestFile*4/3)+1024*1024;
/**
 * Whether a message received came through the gate (`emailInPath`): the receiving domain, the addresses it was
 * delivered to, whether it is the gate's first ask (`gateHeaders.mailAsk`), the files the gate stored of it
 * (`gateHeaders.mailFiles`, each named once by its place; anything else in it is left out) and the one address the ask
 * accepted for it (`gateHeaders.mailAt`), or null.
 * @param {Record<string,string|string[]|undefined>} headers @param {string} key
 * @returns {{domain:string,to:string[],ask:boolean,files:Array<{part:number,id:string,size:number,type:string}>,
 *  at:{token:string}|{card:string,person:string}|null}|null}
 */
export function cameWithMail(headers,key) {
 const read=(/** @type {string} */ name)=>{ const value=headers[name]; return typeof value==='string'?value:''; };
 if(!isGateKey(key)||!sameKey(read(gateHeaders.key),key)) return null;
 // Only the gate's handover of a message (lib/plan-board-email.mjs), which names no Company and no person: a request the
 // gate passes on for someone always names their Company, and never reaches here (#1836).
 if(read(gateHeaders.company)||read(gateHeaders.person)||read(gateHeaders.role)) return null;
 const domain=read(gateHeaders.receiving).toLowerCase();
 if(!mailDomain.test(domain)) return null;
 return {domain,to:read(gateHeaders.mailTo).split(',').map(one=>one.trim().toLowerCase()).filter(Boolean).slice(0,50),
  ask:read(gateHeaders.mailAsk)==='company',files:mailFilesOf(read(gateHeaders.mailFiles)),at:mailAtOf(read(gateHeaders.mailAt))};
}
/** A board address's secret part: 24 letters and digits of base32 (120 bits), lower case. */
const mailToken=/^[a-z2-7]{24}$/;
/** The one address the gate's ask accepted (`gateHeaders.mailAt`), as the Add-on asked with, or null. @param {string} said */
function mailAtOf(said) {
 let named;
 try { named=said?JSON.parse(said):null; } catch { return null; }
 if(!named||typeof named!=='object') return null;
 if(typeof named.token==='string'&&mailToken.test(named.token)) return {token:named.token};
 if(typeof named.card==='string'&&uuid.test(named.card)&&typeof named.person==='string'&&uuid.test(named.person))
  return {card:named.card.toLowerCase(),person:named.person.toLowerCase()};
 return null;
}
/** The files a handover names (`gateHeaders.mailFiles`), each place once. @param {string} said */
function mailFilesOf(said) {
 let listed;
 try { listed=said?JSON.parse(said):[]; } catch { return []; }
 if(!Array.isArray(listed)) return [];
 /** @type {Map<number,{part:number,id:string,size:number,type:string}>} */
 const files=new Map();
 for(const one of listed.slice(0,100)) {
  if(!one||typeof one!=='object') continue;
  const {part,id,size,type}=one;
  if(!Number.isInteger(part)||part<0||typeof id!=='string'||!uuid.test(id)||!Number.isInteger(size)||size<0||size>largestFile
   ||typeof type!=='string'||!type||type.length>191||files.has(part)) continue;
  files.set(part,{part,id:id.toLowerCase(),size,type});
 }
 return [...files.values()];
}

/** @param {string} a @param {string} b */
const sameKey=(a,b)=>timingSafeEqual(createHash('sha256').update(a).digest(),createHash('sha256').update(b).digest());

/**
 * The path the Add-on says which contract it was built with at (#3429): this file's hash (contract-hash.mjs), asked by the
 * gate with its key alone. The gate passes nothing on to an Add-on built with another contract, the Add-on an update left
 * running when the one its files pin did not start, and answers that its Plan board is being updated.
 */
export const contractPath='/contract';

/**
 * The two paths of the browsers a person allowed to show their notifications (#1377, #4439): the service worker that shows
 * them and the route its page turns them on and off with. gtmworks answers both itself (lib/push-devices.mjs), whether or
 * not the Plan board is on for the Company; they stay under the Add-on's path, where browsers have the worker registered.
 */
export const pushWorkerPath='/sw.js', pushDevicesPath='/api/push';
/** Whether a request carries the install's gate key (`contractPath`'s ask, which names nobody). @param {Record<string,string|string[]|undefined>} headers @param {string} key */
export function cameWithKey(headers,key) {
 const said=headers[gateHeaders.key];
 return isGateKey(key)&&typeof said==='string'&&sameKey(said,key);
}

/**
 * The person a request came through the gate for, or null when it did not come through the gate: no key or another
 * key, or any of the gate's values missing or malformed.
 * @param {Record<string,string|string[]|undefined>} headers Node's request headers @param {string} key the install's gate key
 * A visitor (`role` visitor) has the empty person. `onSince` is the turn-on the gate let the request through under, or
 * null when it named none (a visitor, or a gate from before #1628). `photos` is whether the install's photo library is set,
 * `map` the install's map layers or null (#1389), `companyAi` whether the Company's AI is on (#3704: false only when the gate said `off`),
 * and `origin` the install's address or '' when the gate named none (#1382). `receiving` is the domain the install
 * receives email at, or '' while its owner set none (#1396). `agent` and `mention` name an Agent acting for the person in
 * a mention's Run (#1384), or `agent` and `act` the main Agent in an AI act's Run (#1385): the Agent with exactly one of
 * them, or none of the three, and never for a Guest or a visitor, who ask no Agent.
 * @returns {{person:string,company:string,companyName:string,role:typeof roles[number]|typeof visitor|typeof agentRole,prefix:string,onSince:string|null,photos:boolean,makesCompanies:boolean,map:ReturnType<typeof mapLayersOf>,importHosts:string[],origin:string,docs:string,companyAi:boolean,receiving:string,agent:string|null,mention:string|null,act:string|null,session:string|null}|null}
 */
export function cameThroughGate(headers,key) {
 const read=(/** @type {string} */ name)=>{ const value=headers[name]; return typeof value==='string'?value:''; };
 if(!cameWithKey(headers,key)) return null;
 const person=read(gateHeaders.person), company=read(gateHeaders.company), role=read(gateHeaders.role);
 const prefix=read(gateHeaders.prefix), onSince=read(gateHeaders.onSince);
 if(!uuid.test(company)) return null;
 if(onSince&&!isInstant(onSince)) return null;
 const agent=read(gateHeaders.agent), mention=read(gateHeaders.mention), act=read(gateHeaders.act);
 // A member Agent (#3421) is its own person, with no act; the mention only of the Run a rule another Agent made asked of
 // it (#5563), which acts for nobody.
 if(role===agentRole) { if(!uuid.test(agent)||person.toLowerCase()!==agent.toLowerCase()||(mention&&!uuid.test(mention))||act) return null; }
 else if(role===visitor?person!=='':!uuid.test(person)||!roles.includes(/** @type {any} */(role))) return null;
 if(!prefixPattern.test(prefix)) return null;
 if((agent||mention||act)&&role!==agentRole) { if(!uuid.test(agent)||(mention?!uuid.test(mention)||act:!uuid.test(act))||role===guest||role===visitor) return null; }
 const receiving=read(gateHeaders.receiving).toLowerCase();
 return {person:role===agentRole?person.toLowerCase():person,company,companyName:companyNameOf(read(gateHeaders.companyName)),role:/** @type {typeof roles[number]|typeof visitor|typeof agentRole} */(role),prefix,onSince:onSince||null,
  photos:read(gateHeaders.photos)==='on',makesCompanies:read(gateHeaders.makesCompanies)==='on',map:mapLayersOf(read(gateHeaders.map)),importHosts:hostsOf(read(gateHeaders.importHosts)),origin:originOf(read(gateHeaders.origin)),docs:addressOf(read(gateHeaders.docs)),companyAi:read(gateHeaders.companyAi)!=='off',
  receiving:mailDomain.test(receiving)?receiving:'',agent:agent?agent.toLowerCase():null,mention:mention?mention.toLowerCase():null,act:act?act.toLowerCase():null,
  session:role===agentRole&&/^[A-Za-z0-9_.:-]{1,200}$/.test(read(gateHeaders.session))?read(gateHeaders.session):null};
}
/**
 * Who a request that came through the gate is for: what cameThroughGate read, never null, as app.mjs and pages.mjs take it.
 * @typedef {NonNullable<ReturnType<typeof cameThroughGate>>} GateAt
 */
