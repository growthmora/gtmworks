import { UnrecognizedActionError } from './next-navigation';
import { build } from './reads';

// A server action, called by its name at POST /api/actions/<name> (app/api/actions/[name]/route.ts, #5783). The build puts a call
// of `serverAction` in the place of each function of a 'use server' file, so a component calls the action as it always does.

/** An argument as JSON carries it: a form is its pairs. */
const sent=(given:unknown)=>given instanceof FormData?[...given]:given;
// One at a time, in the order they were called, as Next sends them.
let last:Promise<unknown>=Promise.resolve();

export const serverAction=(name:string)=>(...given:unknown[])=>{
 const answer=last.then(()=>call(name,given));
 last=answer.catch(()=>undefined);
 return answer;
};

async function call(name:string,given:unknown[]) {
 // An argument left out at the end is no argument; `next-action` is Next's own mark of an action, which the failure notice
 // (lib/failure-notice.tsx) and the hand-over between two web processes (lib/holding-door.mjs) know one by.
 while(given.length&&given.at(-1)===undefined) given=given.slice(0,-1);
 const answer=await fetch(`/api/actions/${name}`,{method:'POST',headers:{'content-type':'application/json','next-action':name,...build},body:JSON.stringify(given.map(sent))});
 if(answer.headers.has('x-nextjs-action-not-found')) throw new UnrecognizedActionError(name);
 if(!answer.ok) throw new Error(`The action ${name} was answered with status ${answer.status}`);
 return await answer.json() as unknown;
}
