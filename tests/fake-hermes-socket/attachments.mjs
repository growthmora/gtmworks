import { attachImageMost, hex } from './words.mjs';

// Part of the fake Engine's chat socket (tests/fake-hermes-socket.mjs, #1462), a file per concern since #1753: the
// files and images staged for a session's next turn, and its toolsets (#1494, #1501, the probe's section 18).

/**
 * A file or an image staged for the next turn, an image let go, and a session's toolsets.
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 * @returns {[string[],(call:any)=>any][]} each method this part answers, by its names
 */
export function attachmentCalls(ctx) {
 const {settings,state}=ctx;
 return [
  // A file staged for the next turn: its bytes, given as a data URL, written under the profile's own attachments with a
  // name not taken yet, answering the `@file:` reference the Engine expands (#1501, file.attach). A path is never read.
  [['file.attach'],({params,ok,fail,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   const data=/^data:[^;,]*(?:;[^;,=]+=[^;,]+)*;base64,(.*)$/is.exec(String(params.data_url??''));
   if(!data) return fail(4015,'path or data_url required'),true;
   const name=String(params.name??'').replace(/[\x00-\x1f]+/g,'_').split('/').at(-1)?.trim().replace(/^\.+|\.+$/g,'')||'attachment';
   const root=`/opt/data/profiles/${chat.profile}/attachments`;
   const dot=name.lastIndexOf('.'); const stem=dot>0?name.slice(0,dot):name; const suffix=dot>0?name.slice(dot):'';
   let path=`${root}/${name}`; for(let counter=2;state.staged.has(path);counter++) path=`${root}/${stem}-${counter}${suffix}`;
   const body=Buffer.from(data[1],'base64');
   // Listed and downloaded from the profile's own attachments by the dashboard's file routes, as an image is below (#4534).
   settings.files.set(root,[...(settings.files.get(root)??[]),{name:path.slice(root.length+1),size:body.length,mtime:Date.now()/1000}]); settings.fileBytes.set(path,{body:new Uint8Array(body)});
   state.staged.set(path,body.toString('utf8')); state.attached.push({live:chat.live,kind:'file',name:path.split('/').at(-1)??name,bytes:body.length});
   const ref=/[\s()[\]{}<>"'`]/.test(path)?`\`${path}\``:path;
   return ok({attached:true,name:path.split('/').at(-1),path,ref_path:path,ref_text:`@file:${ref}`,uploaded:true}),true;
  }],
  // An image staged for the session's next turn (image.attach_bytes), as a remote client attaches one.
  [['image.attach_bytes'],({params,ok,fail,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   const bytes=Buffer.from(String(params.content_base64??''),'base64');
   if(!bytes.length) return fail(4015,'content_base64 required'),true;
   if(bytes.length>attachImageMost) return fail(4018,`image too large (${bytes.length} bytes; cap is 25 MB)`),true;
   const filename=String(params.filename??'image.png');
   // Written by mkstemp as `upload_<random>` under the profile's images/ (line 18.18), where the dashboard's file routes
   // read it.
   const ext=bytes[0]===0xff?'jpg':bytes[0]===0x47?'gif':bytes[0]===0x52?'webp':'png';
   const folder=`${chat.profile==='default'?'/opt/data':`/opt/data/profiles/${chat.profile}`}/images`; const stored=`upload_${hex(4)}${++state.imageCount}.${ext}`; const path=`${folder}/${stored}`;
   settings.files.set(folder,[...(settings.files.get(folder)??[]),{name:stored,size:bytes.length,mtime:Date.now()/1000}]); settings.fileBytes.set(path,{body:new Uint8Array(bytes)});
   (chat.images??=[]).push(path); state.attachedImages.push({live:chat.live,filename,bytes:bytes.length,path}); state.attached.push({live:chat.live,kind:'image',name:filename,bytes:bytes.length});
   // `attachLate`: the next image is staged at once and its answer comes this many ms later (an answer late on an open socket).
   // Answered as line 18.1 recorded it.
   const answer=()=>ok({attached:true,path,count:chat.images.length,remainder:'',text:`[User attached image: ${stored}]`,bytes:bytes.length,name:stored,width:1,height:1,token_estimate:85});
   const late=state.attachLate; state.attachLate=0;
   if(late) setTimeout(answer,late); else answer();
   return true;
  }],
  // An image already on the Engine's disk staged again by its path (image.attach), as a client attaches a dropped file.
  [['image.attach'],({params,ok,fail,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   const path=String(params.path??''); if(!path) return fail(4015,'path required'),true;
   if(!state.attachedImages.some(image=>image.path===path)) return fail(4016,`image not found: ${path}`),true;
   (chat.images??=[]).push(path);
   // `onImageAttach`: run once as the image is staged again (a test changes the session between a retry's read and its submit).
   const hook=state.onImageAttach; state.onImageAttach=null; hook?.();
   return ok({attached:true,path,count:chat.images.length,text:`[User attached image: ${path.split('/').at(-1)}]`}),true;
  }],
  // An image let go before the turn it was staged for (image.detach): a path it does not hold is no error, and answers
  // `detached: false` with the count still staged (line 18.20). `detachFails`: the next this many detaches fail, as one
  // of an Engine that errs (#1761).
  [['image.detach'],({params,ok,fail,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   const path=String(params.path??''); if(!path) return fail(4015,'path required'),true;
   if(state.detachFails>0) { state.detachFails--; return fail(5000,'detach failed'),true; }
   const before=(chat.images??=[]).length; chat.images=chat.images.filter(one=>one!==path);
   return ok({detached:chat.images.length!==before,count:chat.images.length}),true;
  }],
  // The toolsets of a session (methods_tools.py _toolset_rows): each with whether the session has it on.
  [['toolsets.list'],({ok,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   return ok({toolsets:state.toolsets.map(row=>({...row}))}),true;
  }],
 ];
}
