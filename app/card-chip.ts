'use client';
import { useCallback, useState } from 'react';

// Whether the title of a chip of the Card window runs past one line (#5772): the chip is then a rounded rectangle, as a pill's
// ends cut into the lines. It is measured, since the same title wraps in the details' column and not on a wider one.
export function useLong():[(title:HTMLElement)=>()=>void,true|undefined] {
 const [long,setLong]=useState(false);
 const title=useCallback((element:HTMLElement)=>{
  const measure=()=>{ const {lineHeight,paddingTop,paddingBottom}=getComputedStyle(element); setLong(element.clientHeight-parseFloat(paddingTop)-parseFloat(paddingBottom)>parseFloat(lineHeight)*1.5); };
  measure();
  const watch=new ResizeObserver(measure); watch.observe(element);
  return ()=>watch.disconnect();
 },[]);
 return [title,long||undefined];
}
