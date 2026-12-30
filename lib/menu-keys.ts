import type { KeyboardEvent } from 'react';
import { searchFold, startsWords } from './arabic-search.mjs';
import { readings } from '../addons/plan-board/public/meant.mjs';

// The keys of an open menu, for every menu of the app (#5176). The arrows walk its rows round the ends (`across`: the ones
// beside too), Home and End go to the first and the last, and typed letters go to the row they name, as a desktop's menus
// and the browser's own lists do. Escape, Tab and the press itself stay the menu's.
const steps:Record<string,(index:number,count:number)=>number>={ArrowDown:(i,n)=>(i+1)%n,ArrowUp:(i,n)=>(i-1+n)%n,Home:()=>0,End:(_,n)=>n-1};
const sideSteps:typeof steps={ArrowRight:steps.ArrowDown,ArrowLeft:steps.ArrowUp};
// Letters typed closer together than this are one word.
const pause=700;
let typed:{menu:EventTarget|null,words:string,at:number}={menu:null,words:'',at:0};
/** One letter, as any keyboard writes it (an Arabic one's lam-alef key writes two), and no key that has a name of its own. */
const letter=(key:string)=>[...key].length===1||!/[\x00-\x7f]/.test(key);
const named=(row:HTMLElement)=>(row.querySelector('.menu__t')??row).textContent??'';

/** Moves in the menu that holds `event`, its rows those `rows` selects. */
export function walkMenu(event:KeyboardEvent<HTMLElement>,rows:string,across=false) {
 const list=[...event.currentTarget.querySelectorAll<HTMLElement>(rows)], here=list.indexOf(event.target as HTMLElement);
 const step=steps[event.key]??(across?sideSteps[event.key]:undefined);
 if(step) { event.preventDefault(); list[step(here,list.length)]?.focus(); return; }
 // A letter in a field of the menu's own is the field's.
 if(here<0||!letter(event.key)||event.ctrlKey||event.metaKey||event.altKey||event.nativeEvent.isComposing) return;
 const going=typed.menu===event.currentTarget&&event.timeStamp-typed.at<pause?typed.words:'';
 if(event.key===' '&&!going) return; // Space presses the row.
 event.preventDefault();
 const words=going+event.key; typed={menu:event.currentTarget,words,at:event.timeStamp};
 // A word that goes on may name the row it is on; a first letter, or the same one again, goes to the next.
 const by=(wanted:string,from:number)=>{ const order=[...list.slice(from),...list.slice(0,from)];
  return order.find(row=>searchFold(named(row)).startsWith(searchFold(wanted)))??order.find(row=>startsWords(named(row),wanted)); };
 // Letters that name no row are read on the other keyboard, Arabic or Latin (#5334).
 const found=(wanted:string,from:number)=>{ for(const words of [wanted,...readings(wanted)]) { const row=by(words,from); if(row) return row; } };
 const again=going&&[...words].every(one=>one===event.key);
 ((going?found(words,here):undefined)??(!going||again?found(event.key,here+1):undefined))?.focus();
}
