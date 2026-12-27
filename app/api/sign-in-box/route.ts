import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { answerSignInBox, readSignInBox, type SignInAt, type SignInRefused, type SignInTyped } from '@/lib/sign-in-box';
import { isUuid } from '@/lib/uuid.mjs';
import { crossSiteWrite } from '@/lib/app-origin.mjs';

// The box an Agent puts in a chat for a sign-in or a one-time code (#5402, ADR 0098): who may answer it, and the press. The page names
// the chat and the Engine's own id of the request, and sends what was typed here alone, never as a message. The site, the kind and
// who may answer are the server's (lib/sign-in-box.ts). Nothing typed is ever logged or answered back.
const file='app/api/sign-in-box/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refusals:Record<SignInRefused['state'],[string,number]>={gone:['signInClosed',409],taken:['signInTaken',409],declined:['signInUnsettled',409],notFound:['signInNotFound',404],
 notAllowed:['signInNotAllowed',403],invalid:['signInInvalid',400],unreachable:['signInNotReached',502],failed:['signInFailed',503]};
const refuse=(state:SignInRefused['state'])=>{ const [error,status]=refusals[state]; return reply({error},status); };

/** Where the box is: a private Conversation's Turn, or an Agent's Team chat, one of the two. */
function atOf(asked:Record<string,unknown>,person:string):SignInAt|null {
 const {company,conversation,run,agent,request}=asked;
 if(!isUuid(company)||typeof request!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(request)) return null;
 if(agent!==undefined) return isUuid(agent)&&conversation===undefined&&run===undefined?{company,person,request,agent}:null;
 return isUuid(conversation)&&typeof run==='string'&&run.length>0&&run.length<=120?{company,person,request,conversation,run}:null;
}
/** What was typed: a name and a password, a code, or "Not now", one of the three. */
function typedOf({name,password,code,skip}:Record<string,unknown>):SignInTyped|null {
 const text=(value:unknown,most:number):value is string=>typeof value==='string'&&value.length>0&&value.length<=most;
 if([password,code,skip].filter(each=>each!==undefined).length!==1||name!==undefined&&password===undefined) return null;
 if(skip!==undefined) return skip===true?{skip}:null;
 if(code!==undefined) return typeof code==='string'&&text(code.trim(),200)?{code:code.trim()}:null;
 return typeof name==='string'&&text(name.trim(),1000)&&text(password,4000)?{name:name.trim(),password}:null;
}

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'signedOut'},401);
  const at=atOf(Object.fromEntries(request.nextUrl.searchParams),user.id);
  if(!at) return refuse('invalid');
  const allowed=await routePermission(db,file,'GET',at.company,user.id);
  if(allowed!=='allowed') return refuse(allowed==='failed'?'failed':'notAllowed');
  const read=await readSignInBox(db,at);
  return read.state==='read'?reply({may:read.may,who:read.who}):refuse(read.state);
 } catch { return refuse('failed'); }
}

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'signedOut'},401);
  if(crossSiteWrite(request.headers)) return refuse('notAllowed');
  const body:unknown=await request.json().catch(()=>null);
  if(!body||typeof body!=='object'||Array.isArray(body)) return refuse('invalid');
  const at=atOf(body as Record<string,unknown>,user.id); const typed=typedOf(body as Record<string,unknown>);
  if(!at||!typed) return refuse('invalid');
  const allowed=await routePermission(db,file,'POST',at.company,user.id);
  if(allowed!=='allowed') return refuse(allowed==='failed'?'failed':'notAllowed');
  const answered=await answerSignInBox(db,at,typed);
  return answered.state==='given'?reply({given:true}):refuse(answered.state);
 } catch { return refuse('failed'); }
}
