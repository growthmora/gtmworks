import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newLive } from '../app/conversation/live-store.ts';

// #1511: a send made before the transcript arrived is counted, and keeps the name of the Turn it started, so the
// transcript follows that Turn by its name once drawn; a send that named none leaves no name behind.
test('an early send is counted with the Turn it started, and the last one names it', () => {
 const store=newLive(); let told=0;
 store.subscribe(()=>{ told++; });
 assert.deepEqual([store.early(),store.earlyTurn()],[0,null]);
 store.earlier('t-first');
 assert.deepEqual([store.early(),store.earlyTurn()],[1,'t-first']);
 store.earlier('t-second');
 assert.deepEqual([store.early(),store.earlyTurn()],[2,'t-second']);
 store.earlier();
 assert.deepEqual([store.early(),store.earlyTurn()],[3,null]);
 assert.equal(told,3);
});

// #1940: "Send again" sends the files the tab still holds; a send made before the transcript arrived must keep them,
// or the transcript's draw of it holds the names alone and the press goes without the file.
test('an early send keeps what it carried, so Send again still holds its file', () => {
 const store=newLive();
 const file=new File(['The brief.'],'brief.txt',{type:'text/plain'});
 const carried={files:[file],links:[],chats:[]};
 store.sendEarly('k','Plan the lost launch',[{name:'brief.txt'}],carried);
 let drawn;
 store.drawEarly((key,body,files,seen)=>{ drawn={key,body,files,carried:seen}; return ()=>false; });
 assert.equal(drawn?.key,'k');
 assert.deepEqual(drawn?.files,[{name:'brief.txt'}]);
 assert.equal(drawn?.carried?.files[0]?.name,'brief.txt','the File the tab chose goes with the drawn send');
});
