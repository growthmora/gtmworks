import { engineSocket, bodyLimit } from './transport.mjs';
import { reachable } from './wire.mjs';

// One short talk with the pinned Engine over the management listener's JSON-RPC socket (/api/ws, tui_gateway/ws.py): the
// Engine's `gateway.ready` event first, then the calls, each answered on its own, and the socket is closed. The session token
// goes as `?token=` (web_server_chat.py); an Authorization header on the upgrade is ignored. A call of one answer is a
// request's own (`call`), which a page process makes too; a held session is the owner's (#3523, lib/web-role.mjs).
/** @typedef {{result:any}|{error:{code:number,message:string}}|null} SocketAnswer */
/** @typedef {(method:string,params:Record<string,unknown>)=>Promise<SocketAnswer>} SocketAsk */
/** One socket, and what is asked over it: `talk` asks as many calls as it needs, of any profile (#4510), and what it answers
 * is the socket's; null when the socket never opened. A call is null when the socket closed or the Engine did not answer it
 * within `timeout`. @template T
 * @param {any} connection @param {number} timeout @param {(ask:SocketAsk)=>Promise<T>} talk @returns {Promise<T|null>} */
export function socketTalk(connection,timeout,talk) {
 if(!reachable(connection)) return Promise.resolve(null);
 return new Promise(resolve=>{
  let socket; let ready=false; let ended=false; let asked=0; /** @type {any} */ let timer;
  /** @type {Map<number,(answer:SocketAnswer)=>void>} */
  const waiting=new Map();
  const end=()=>{
   if(ended) return; ended=true; clearTimeout(timer);
   try { socket?.close(); } catch { /* already closed */ }
   for(const answer of waiting.values()) answer(null); waiting.clear();
   if(!ready) resolve(null);
  };
  const within=()=>{ clearTimeout(timer); timer=setTimeout(end,timeout); };
  /** @type {SocketAsk} */
  const ask=(method,params)=>new Promise(answered=>{
   if(ended) return answered(null);
   const id=++asked; waiting.set(id,answered); within();
   socket.send(JSON.stringify({jsonrpc:'2.0',id,method,params}));
  });
  within();
  try { socket=engineSocket(connection,{path:'/api/ws',search:{token:connection.key},call:true}); } catch { end(); return; }
  socket.addEventListener('error',end);
  socket.addEventListener('close',end);
  socket.addEventListener('message',event=>{
   if(typeof event.data!=='string'||event.data.length>bodyLimit) return end();
   let frame; try { frame=JSON.parse(event.data); } catch { return end(); }
   if(!ready) {
    if(frame?.method!=='event'||frame.params?.type!=='gateway.ready') return;
    ready=true;
    void talk(ask).then(resolve,()=>resolve(null)).finally(end);
    return;
   }
   const answered=waiting.get(frame?.id); if(!answered) return;
   waiting.delete(frame.id);
   answered(frame.error&&typeof frame.error==='object'?{error:{code:Number(frame.error.code),message:String(frame.error.message??'')}}
    :frame.result&&typeof frame.result==='object'?{result:frame.result}:null);
  });
 });
}
