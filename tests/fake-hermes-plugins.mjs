// The fake Engine's plugins of Hermes's own catalogue (#4564), as docs/engine-probes/agent-plugins.md recorded gtmworks's plugin
// answering for them on the pinned Engine (gtmworks-plugin/agent_plugins.py): the acts on the management listener, and the one act
// of the gateway, which loads its plugins by itself. `settings.pluginCatalogue` is the catalogue, `settings.agentPlugins` what each
// profile has and `settings.pluginKeys` the keys each was given. A catalogue plugin's `breaks` is what the Engine says of one that
// does not run; its `silent` makes the Engine stop answering while the plugin is on. One switched on is `trying` until it is kept, which
// comes too late for one that `lapses`.
/** @typedef {{title:string,description:string,maintainer?:string,tier?:string,sha?:string,tools?:string[],skills?:string[],servers?:string[],scan?:{status:string,summary:string},keys?:{name:string,says?:string,url?:string}[],kept?:string,said?:string,breaks?:string,silent?:boolean,lapses?:boolean}} CataloguePlugin */

/** The commit the catalogue pins of a plugin that names none. */
export const pinned='a'.repeat(40);
/** @param {any} settings @param {string} profile @returns {Map<string,{on:boolean,why?:string,trying?:boolean}>} */
export const pluginsOf=(settings,profile)=>{ const held=settings.agentPlugins.get(profile)??new Map(); settings.agentPlugins.set(profile,held); return held; };
/** Why each plugin that is on does not run. @param {any} settings @param {string} profile */
const runs=(settings,profile)=>Object.fromEntries([...pluginsOf(settings,profile)].filter(([,one])=>one.on).map(([name])=>[name,settings.pluginCatalogue.get(name)?.breaks??'']));
/** What the box and the Agent's settings are told of one before it is installed. @param {any} settings @param {string} profile @param {string} name */
export function lookAt(settings,profile,name) {
 const one=/** @type {CataloguePlugin} */(settings.pluginCatalogue.get(name)); const given=settings.pluginKeys.get(profile)??{};
 return {name,title:one.title,description:one.description,maintainer:one.maintainer??'someone',tier:one.tier??'community',sha:one.sha??pinned,version:'1.0.0',
  tools:one.tools??[],skills:one.skills??[],servers:one.servers??[],scan:one.scan??{status:'passed',summary:''},keys:(one.keys??[]).map(key=>({says:'',url:'',...key,set:key.name in given}))};
}

/** One call for an Agent's plugins, on either listener; false when it is none.
 * @param {any} settings @param {{path:string,profile:string,method:string|undefined,body:any,send:(status:number,body:any)=>void}} call */
export function answerPlugins(settings,{path,profile,method,body,send}) {
 const gateway=path==='/gtmworks/agent-plugins';
 if(!gateway&&path!=='/api/plugins/gtmworks/agent-plugins') return false;
 const of=gateway?String(body?.profile??''):profile;
 if(!/^(co|ag)-[0-9a-f]{32}$/.test(of)) { send(422,{detail:'profile'}); return true; }
 const held=pluginsOf(settings,of); const act=method==='GET'?'list':body?.act; const name=String(body?.name??'');
 settings.pluginActs.push({profile:of,act,where:gateway?'gateway':'management',...(name?{name}:{})});
 const kept=(/** @type {string} */ why,said='')=>{ send(409,{detail:{why,said}}); return true; };
 if(act==='settle'||act==='standing') {
  if([...held].some(([one,{on}])=>on&&settings.pluginCatalogue.get(one)?.silent)) { send(500,{detail:'stopped'}); return true; }
  send(200,{runs:runs(settings,of)}); return true;
 }
 if(gateway) { send(422,{detail:'act'}); return true; }
 if(act==='list') {
  const why=runs(settings,of); const given=settings.pluginKeys.get(of)??{};
  send(200,{plugins:[...held].map(([one,{on,why:since,trying}])=>{ const {sha,version,title,description,maintainer,tier,keys}=lookAt(settings,of,one);
   return {name:one,key:one,title,description,version,tier,maintainer,sha,on,why:on?why[one]:since??'',trying:!!trying,missing:keys.filter(key=>!(key.name in given)).map(key=>key.name)}; })});
  return true;
 }
 const one=/** @type {CataloguePlugin|undefined} */(settings.pluginCatalogue.get(name));
 if(act==='install') {
  if(!one) return kept('unknown');
  if(one.kept) return kept(one.kept,one.said);
  if(one.scan?.status==='failed') return kept('dangerous');
  if(body.sha!==(one.sha??pinned)) return kept('moved');
  if(Object.keys(body.keys??{}).some(key=>!one.keys?.some(each=>each.name===key))) return kept('keys');
  held.set(name,{on:true,trying:true}); settings.pluginKeys.set(of,{...settings.pluginKeys.get(of),...body.keys});
  send(200,{name,key:name}); return true;
 }
 if(!held.has(name)) return kept('unknown');
 if(act==='switch') { held.set(name,{on:body.on===true,trying:body.on===true}); send(200,{name,key:name}); return true; }
 if(act==='keep') { const one=held.get(name); const kept=!!one?.trying&&!settings.pluginCatalogue.get(name)?.lapses; if(!kept) held.set(name,{on:false}); else held.set(name,{on:true}); send(200,{name,kept}); return true; }
 if(act==='remove') { held.delete(name); send(200,{name,key:name}); return true; }
 send(422,{detail:'act'}); return true;
}
