import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { commentLimit } from '@/lib/card-comment-limit.mjs';
import { readCompanyBoard } from '@/lib/company-board.mjs';
import { boardSlugOf } from '@/lib/board-slug.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { memberRole } from '@/lib/shared-reads.mjs';

// The one guard in front of the board's routes (spec #831, #905). A write takes a JSON body from this site, from a
// signed-in person, naming a Company (`writing`); a read of what a write needs names the Company in its address
// (`reading`). Each route hands in its own Role entry's answer (lib/route-permissions.mjs routePermission, called in the
// route with its own file): a Member below the Role is refused before anything reaches the Engine, and a person who is
// no Member finds no such board, as the page answers them (`notAllowed`). A write's answer carries the board as it now
// reads (`withBoard`).
export const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
type Db=Awaited<ReturnType<typeof supabase>>;
type Caller={db:Db,person:string,company:string,board:string};
type Writer=Caller&{sent:Record<string,unknown>};
/** A write's request-size refusal: the most raw body it takes and what it answers, before the body is parsed. */
type WriteLimit={raw:number,error:string};
/** The route's Role entry for the caller: routePermission's answer. */
type May=(who:Caller)=>Promise<string>;

/** The board a request names (#2162), `default` when it names none; null for a slug the Engine would not read. */
function chosen(request:NextRequest) {
 const raw=request.nextUrl.searchParams.get('board');
 return raw===null||raw===''?'default':boardSlugOf(raw);
}

/** The signed-in person, their session and the Company the request names, allowed by the route; or the answer to give. */
async function caller(company:unknown,board:string|null,may:May):Promise<Caller|{answer:NextResponse}> {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return {answer:reply({error:'boardNotAllowed'},401)};
 if(!isUuid(company)) return {answer:reply({error:'boardInvalid'},400)};
 if(board===null) return {answer:reply({error:'boardInvalid'},400)};
 const who={db,person:user.id,company,board};
 const refused=await notAllowed(who,await may(who));
 return refused?{answer:refused}:who;
}

/** A read: the signed-in person and the Company of the address's `company`, allowed by the route; or the answer to give. */
export async function reading(request:NextRequest,may:May):Promise<Caller|{answer:NextResponse}> {
 return caller(request.nextUrl.searchParams.get('company'),chosen(request),may);
}

/** A write: the signed-in person, their session, the Company and what they sent, allowed by the route; or the answer. */
export async function writing(request:NextRequest,may:May,limit:WriteLimit={raw:64000,error:'cardInvalid'}):Promise<Writer|{answer:NextResponse}> {
 if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return {answer:reply({error:'boardNotAllowed'},403)};
 const raw=await request.text();
 if(raw.length>limit.raw) return {answer:reply({error:limit.error},400)};
 let sent:Record<string,unknown>={};
 try { const parsed=JSON.parse(raw); if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed)) sent=parsed; } catch { /* an empty body, refused below */ }
 const who=await caller(sent.company,chosen(request),may);
 return 'answer' in who?who:{...who,sent};
}

// A Card text's room in a JSON body at worst: JSON escapes a JavaScript string unit as `\uXXXX` (six characters), so a
// body within this never meets the envelope refusal before the text check, even at exactly commentLimit (#1745). The
// extra 4,096 is for the Company, the Card and the action beside the text. Past it these two routes still say
// `cardTooLong`, never `cardInvalid`: their one long field is the text, and the cap itself stays.
export const cardTextWrite:WriteLimit={raw:commentLimit*6+4096,error:'cardTooLong'};

// What a refusal says, about the board or about one Card (the Card files route's own front, app/api/board/card/files).
const refusalWords={
 board:{unreachable:'boardUnreachable',notAllowed:'boardNotAllowed',notFound:'boardNotFound'},
 card:{unreachable:'cardUnreachable',notAllowed:'cardNotAllowed',notFound:'cardNotFound'},
} as const;

/** The answer for a person the route's Role entry does not allow, or null when it does: a Member below the Role is
 * refused, anyone else finds nothing. */
export async function notAllowed({db,person,company}:Caller,allowed:string,about:keyof typeof refusalWords='board') {
 const words=refusalWords[about];
 if(allowed==='allowed') return null;
 if(allowed==='failed') return reply({error:words.unreachable},503);
 const {data:member}=await memberRole(db,company,person);
 return member?reply({error:words.notAllowed},403):reply({error:words.notFound},404);
}

/** A write's answer with the board as it now reads for the person who wrote, so the Task is drawn where the Engine put it. */
export async function withBoard({db,company,person,board}:Caller,done:object) {
 // When this read began, as the board's own read says (app/api/board/route.ts): of two writes whose answers cross on their way,
 // the page keeps the one read later (app/board-read.ts, #4455).
 const at=Date.now();
 const read=await readCompanyBoard(db,{company,me:person,board});
 return reply(read.state==='found'?{...done,cards:read.cards,main:read.main,orchestrator:read.orchestrator??null,lines:read.lines,columns:read.columns,manual:read.manual,at}:done);
}

// What each refusal of a Card's write answers.
export const refusals:Record<string,[string,number]>={invalid:['cardInvalid',400],tooLong:['cardTooLong',400],missing:['cardNotFound',404],notAsking:['cardNotAsking',409],
 idle:['cardNotRunning',409],notStopped:['cardNotStopped',409],noEngine:['boardNoEngine',503],unreachable:['boardUnreachable',503],failed:['boardUnreachable',503]};
