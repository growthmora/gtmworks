import { NextResponse, type NextRequest } from 'next/server';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { cappedBody } from '@/lib/request-body.mjs';
import { deviceActions, formActions } from '@/lib/device-actions';

type Actions=Record<string,(...given:unknown[])=>Promise<unknown>>;
const reply=(body:unknown,status=200,headers={})=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store',...headers}});

// What an action's arguments may take, a Company's own knowledge as it is saved included; no action here takes a file.
const largest=1024*1024;

/** A form's fields as they were sent, a name written twice kept twice; null for what is no list of pairs. */
function formOf(pairs:unknown) {
 if(!Array.isArray(pairs)||!pairs.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(part=>typeof part==='string'))) return null;
 const form=new FormData(); for(const [name,value] of pairs as [string,string][]) form.append(name,value);
 return form;
}

/** A server action as the Device app calls it (#5783): its arguments a JSON array, the answer what the action returns. A name
 * the list does not hold, and any name asked by the files of another build, is answered as Next answers an action its build does not know, so the page says it is of an older one
 * (lib/failure-notice.tsx). An action that throws has logged it itself (lib/diagnostics.mjs withActionLog). */
export async function POST(request:NextRequest,{params}:{params:Promise<{name:string}>}) {
 // Asked here as well as in proxy.ts, as every route that writes asks it: a page of another site runs nothing.
 if(crossSiteWrite(request.headers)) return reply({error:'notAllowed'},403);
 const {name}=await params;
 const drew=request.headers.get('x-deployment-id'), serves=process.env.NEXT_DEPLOYMENT_ID;
 if(!Object.hasOwn(deviceActions,name)||drew&&serves&&drew!==serves) return reply({error:'actionNotFound'},404,{'x-nextjs-action-not-found':'1'});
 const raw=await cappedBody(request,largest); if(!raw) return reply({error:'actionInvalid'},413);
 let given:unknown; try { given=JSON.parse(new TextDecoder().decode(raw)); } catch { given=null; }
 if(!Array.isArray(given)) return reply({error:'actionInvalid'},400);
 if(formActions.has(name)) { const form=formOf(given.pop()); if(!form) return reply({error:'actionInvalid'},400); given.push(form); }
 try {
  const actions=await deviceActions[name as keyof typeof deviceActions]() as unknown as Actions;
  return reply(await actions[name](...given)??null);
 } catch { return reply({error:'actionFailed'},500); }
}
