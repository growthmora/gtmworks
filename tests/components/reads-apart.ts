type Answer=(url:string,init?:RequestInit)=>Response|Promise<Response>;

/** A stubbed `fetch` that gets every read by its own address, as app/api/reads asks each route (#4510): a request of several
 * reads is answered a line for each as it lands, a chat's options one after another. */
export const readsApart=(answer:Answer):typeof fetch=>async(input,init)=>{
 const address=String(input);
 if(!address.startsWith('/api/reads?')) return answer(address,init);
 const reads=new URL(address,'http://gtm.test').searchParams.getAll('read');
 return new Response(new ReadableStream<Uint8Array>({
  async start(controller) {
   let turn:Promise<unknown>=Promise.resolve();
   await Promise.all(reads.map((read,which)=>{
    const one=async()=>{ const response=await answer(read,init); controller.enqueue(new TextEncoder().encode(`${which} ${response.status} ${await response.text()}\n`)); };
    return read.startsWith('/api/conversation-options?')?turn=turn.then(one):one();
   }));
   controller.close();
  },
 }));
};
