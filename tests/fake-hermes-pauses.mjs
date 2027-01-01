import { randomUUID } from 'node:crypto';

// The fake Engine's Pauses (#5938), as gtmworks's plugin keeps them on the main Agent's profile (gtmworks-plugin/pause.py): what stands
// and each press and lift, by the same rules. `settings.pauses` holds them by that profile; nothing here ends a Run or holds one.
const kept=(/** @type {any} */ settings,/** @type {string} */ main)=>{ let of=settings.pauses.get(main); if(!of) settings.pauses.set(main,of={standing:[],said:[]}); return of; };

/** One press or lift; whether it changed anything. @param {any} settings @param {string} main
 * @param {{act:'pause'|'lift',scope:string,person?:string|null,reason?:string}} pressed */
export function pressPause(settings,main,{act,scope,person=null,reason=''}) {
 const of=kept(settings,main), stands=of.standing.find((/** @type {any} */ one)=>one.scope===scope), at=Date.now()/1000;
 if(act==='lift'?!stands:stands&&(stands.person||!person)) return false;
 const pause=act==='lift'?stands.id:randomUUID().replaceAll('-','');
 of.standing=of.standing.filter((/** @type {any} */ one)=>one.scope!==scope);
 if(act==='pause') of.standing.push({id:pause,scope,by:person?'person':'agent',person,reason,at});
 of.said.push({seq:of.said.length+1,id:randomUUID().replaceAll('-',''),act,scope,pause,by:person?'person':'agent',person,reason,at});
 return true;
}
const answer=(/** @type {any} */ settings,/** @type {string} */ main,/** @type {number} */ after)=>{
 const of=kept(settings,main);
 return {now:Date.now()/1000,standing:of.standing,said:of.said.filter((/** @type {any} */ one)=>one.seq>after),last:of.said.length};
};

/** The plugin's route, answered; false when it is another. @param {any} settings @param {{url:URL,method:string|undefined,body:any,loaded:(name:string)=>boolean,send:(status:number,body:any)=>void}} call */
export function answerPauses(settings,{url,method,body,loaded,send}) {
 if(url.pathname!=='/api/plugins/gtmworks/pause') return false;
 const main=url.searchParams.get('profile')||'', after=Number(url.searchParams.get('after')||0);
 if(!loaded(main)) send(404,{detail:'Plugin not found'});
 else if(!/^co-[0-9a-f]{32}$/.test(main)||!settings.profiles.has(main)) send(404,{detail:'not_found'});
 else if(method==='GET') send(200,answer(settings,main,after));
 else if(body?.scope!=='team'&&!settings.profiles.has(body?.scope)) send(404,{detail:'not_found'});
 else { const changed=pressPause(settings,main,body); send(200,{changed,...answer(settings,main,after)}); }
 return true;
}
