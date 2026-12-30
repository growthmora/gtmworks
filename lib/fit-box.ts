'use client';
import { useEffect, useLayoutEffect, type RefObject } from 'react';

// A box that grows with its words. The stylesheets ask for it with `field-sizing: content`, which an iPhone knows from
// iOS 26.2, while gtmworks runs from Safari 17.5 (package.json, browserslist): before 26.2 the chat's box stayed one line
// high, and a person wrote a long message through that one line. Safari that knows it counts the words but not the
// placeholder, so a hint of two lines showed one and a half. The height is measured on a copy laid over the box: made
// shorter to be measured, the box itself would move the conversation above it at each letter.
function fitBox(box:HTMLTextAreaElement) {
 if(box.value&&getComputedStyle(box).getPropertyValue('field-sizing')==='content') { box.style.height=''; return; }
 const copy=box.cloneNode() as HTMLTextAreaElement; copy.removeAttribute('id'); copy.value=box.value; copy.inert=true;
 copy.style.cssText=`position:absolute;visibility:hidden;box-sizing:border-box;height:0;min-height:0;width:${box.offsetWidth}px`;
 box.after(copy); const height=copy.scrollHeight; copy.remove();
 box.style.height=`${height}px`;
}

/** Keeps `field` as tall as `words`, or as its placeholder while it is empty, between its stylesheet's own limits. */
export function useFitBox(field:RefObject<HTMLTextAreaElement|null>,words:string,placeholder='') {
 useLayoutEffect(()=>{ if(field.current) fitBox(field.current); },[field,words,placeholder]);
 // The same words take other lines when the box is another width: a phone turned, the panel opened, a recording over.
 useEffect(()=>{
  const box=field.current; if(!box) return;
  let width=box.offsetWidth; let frame=0;
  // In the next frame: a height set while the browser tells of a size is a size it has yet to tell, which it calls an error.
  const watch=new ResizeObserver(()=>{ if(box.offsetWidth===width) return; width=box.offsetWidth; cancelAnimationFrame(frame); frame=requestAnimationFrame(()=>fitBox(box)); }); watch.observe(box);
  return ()=>{ watch.disconnect(); cancelAnimationFrame(frame); };
 },[field]);
}
